const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// ===== 内存存储 =====
const rooms = new Map();

// "public" 房间始终存在
rooms.set('public', {
  name: '公共聊天室',
  password: null,
  createdAt: new Date(),
  users: new Map(),
  messages: []
});

// ===== 文件上传配置 =====
const storage = multer.diskStorage({
  destination: path.join(__dirname, 'public', 'uploads'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, uuidv4() + ext);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, allowed.includes(ext));
  }
});

// ===== 中间件 =====
app.use(express.static(path.join(__dirname, 'public')));

// 头像上传接口
app.post('/upload-avatar', upload.single('avatar'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: '上传失败' });
  res.json({ filename: req.file.filename });
});

// ===== 清理机制 =====
function cleanupData() {
  const now = Date.now();
  const weekMs = 7 * 24 * 60 * 60 * 1000;

  for (const [roomId, room] of rooms) {
    // 跳过公共聊天室
    if (roomId === 'public') {
      room.messages = [];
      continue;
    }
    // 过期房间删除（连同其消息一起）
    if (now - room.createdAt.getTime() > weekMs) {
      rooms.delete(roomId);
    } else {
      room.messages = [];
    }
  }
  console.log('[' + new Date().toISOString() + '] 数据已清理');
}

// 每周日凌晨 3:00 清理（低峰期）
function scheduleWeeklyCleanup() {
  const now = new Date();
  // 计算到下一个周日的毫秒数
  const daysUntilSunday = 7 - now.getDay();
  let nextSunday = new Date(now);
  nextSunday.setDate(now.getDate() + (daysUntilSunday === 7 ? 0 : daysUntilSunday));
  nextSunday.setHours(3, 0, 0, 0);
  if (nextSunday <= now) nextSunday.setDate(nextSunday.getDate() + 7);

  const msUntilCleanup = nextSunday.getTime() - now.getTime();
  setTimeout(() => {
    cleanupData();
    // 之后每7天执行一次
    setInterval(cleanupData, 7 * 24 * 60 * 60 * 1000);
  }, msUntilCleanup);

  console.log('下次清理时间: ' + nextSunday.toLocaleString());
}
scheduleWeeklyCleanup();

// ===== Socket.IO =====
io.on('connection', (socket) => {
  console.log('连接: ' + socket.id);

  let currentRoom = null;
  let currentUser = { id: '', avatar: null };

  // 创建房间
  socket.on('create-room', (data, callback) => {
    const { roomName, password } = data;

    if (!password || !/^\d{6}$/.test(password)) {
      return callback({ error: '密码必须是6位数字' });
    }
    if (!roomName || roomName.trim().length === 0) {
      return callback({ error: '房间名称不能为空' });
    }

    const roomId = uuidv4().substring(0, 8);
    rooms.set(roomId, {
      name: roomName.trim(),
      password,
      createdAt: new Date(),
      users: new Map(),
      messages: []
    });

    callback({ roomId });
  });

  // 加入房间
  socket.on('join-room', (data, callback) => {
    const { roomId, userId, avatar, password } = data;

    const room = rooms.get(roomId);
    if (!room) {
      return callback({ error: '房间不存在或已过期' });
    }

    // 检查房间是否过期（public除外）
    if (roomId !== 'public') {
      const weekMs = 7 * 24 * 60 * 60 * 1000;
      if (Date.now() - room.createdAt.getTime() > weekMs) {
        rooms.delete(roomId);
        return callback({ error: '房间已过期' });
      }
    }

    // 密码验证
    if (room.password !== null && room.password !== password) {
      return callback({ error: '密码错误' });
    }

    // 离开之前的房间
    if (currentRoom && rooms.has(currentRoom)) {
      const prevRoom = rooms.get(currentRoom);
      prevRoom.users.delete(socket.id);
      socket.leave(currentRoom);
      io.to(currentRoom).emit('user-list', getUserList(currentRoom));
    }

    // 加入新房间
    currentRoom = roomId;
    currentUser = { id: userId, avatar: avatar || null };

    room.users.set(socket.id, currentUser);
    socket.join(roomId);

    const history = room.messages.slice(-100).map(m => ({
      id: m.id,
      userId: m.userId,
      content: m.content,
      time: m.timestamp,
      socketId: m.socketId,
      avatar: m.avatar || null
    }));

    callback({
      success: true,
      roomName: room.name,
      messages: history,
      users: getUserList(roomId)
    });

    io.to(roomId).emit('user-list', getUserList(roomId));
    io.to(roomId).emit('system-message', {
      content: `${userId} 加入了聊天`,
      time: new Date().toISOString()
    });
  });

  // 发送消息
  socket.on('send-message', (data, callback) => {
    if (!currentRoom || !rooms.has(currentRoom)) {
      return callback({ error: '未加入房间' });
    }

    const room = rooms.get(currentRoom);
    const msg = {
      id: uuidv4(),
      userId: currentUser.id,
      content: data.content,
      avatar: currentUser.avatar,
      timestamp: new Date(),
      socketId: socket.id
    };

    room.messages.push(msg);
    // 保留最近500条
    if (room.messages.length > 500) {
      room.messages = room.messages.slice(-500);
    }

    const payload = {
      id: msg.id,
      userId: msg.userId,
      content: msg.content,
      time: msg.timestamp.toISOString(),
      socketId: socket.id,
      avatar: currentUser.avatar
    };

    io.to(currentRoom).emit('new-message', payload);
    callback({ messageId: msg.id });
  });

  // 撤回消息（2分钟内）
  socket.on('withdraw-message', (data, callback) => {
    if (!currentRoom || !rooms.has(currentRoom)) {
      return callback({ error: '未加入房间' });
    }

    const room = rooms.get(currentRoom);
    const msgIndex = room.messages.findIndex(m => m.id === data.messageId);

    if (msgIndex === -1) {
      return callback({ error: '消息不存在' });
    }

    const msg = room.messages[msgIndex];
    if (msg.socketId !== socket.id) {
      return callback({ error: '只能撤回自己的消息' });
    }

    const elapsed = Date.now() - msg.timestamp.getTime();
    if (elapsed > 2 * 60 * 1000) {
      return callback({ error: '超过2分钟，无法撤回' });
    }

    room.messages.splice(msgIndex, 1);
    io.to(currentRoom).emit('message-withdrawn', { messageId: data.messageId });
    callback({ success: true });
  });

  // 离开房间
  socket.on('leave-room', () => {
    leaveCurrentRoom();
  });

  // 断开连接
  socket.on('disconnect', () => {
    console.log('断开: ' + socket.id);
    leaveCurrentRoom();
  });

  function leaveCurrentRoom() {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (room) {
      room.users.delete(socket.id);
      io.to(currentRoom).emit('user-list', getUserList(currentRoom));
      if (currentUser.id) {
        io.to(currentRoom).emit('system-message', {
          content: `${currentUser.id} 离开了聊天`,
          time: new Date().toISOString()
        });
      }
      // 如果没有用户且不是public，删除空房间（可选：保留一段时间再删）
    }
    socket.leave(currentRoom);
    currentRoom = null;
  }

  function getUserList(roomId) {
    const room = rooms.get(roomId);
    if (!room) return [];
    return Array.from(room.users.values());
  }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log('服务器运行在 http://localhost:' + PORT);
});
