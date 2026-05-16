// ===== 全局状态 =====
let socket = null;
let currentRoom = null;
let currentUser = { id: '', avatar: null };
let uploadedAvatarFile = null;

// ===== 头像颜色生成 =====
const avatarColors = [
  '#4f46e5', '#7c3aed', '#db2777', '#ea580c', '#0891b2',
  '#059669', '#2563eb', '#c026d3', '#e11d48', '#65a30d'
];

function getAvatarColor(name) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return avatarColors[Math.abs(hash) % avatarColors.length];
}

function getInitial(name) {
  return name ? name.charAt(0).toUpperCase() : '?';
}

// ===== DOM 元素 =====
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const loginPage = $('#login-page');
const chatPage = $('#chat-page');
const messagesEl = $('#messages');
const messageInput = $('#message-input');
const userListEl = $('#user-list');
const userCountEl = $('#user-count');
const toastEl = $('#toast');
const contextMenu = $('#context-menu');

// ===== Toast =====
let toastTimer;
function showToast(msg, type = '') {
  toastEl.textContent = msg;
  toastEl.className = 'toast ' + type + ' show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.className = 'toast'; }, 2500);
}

// ===== 头像上传处理 =====
$('#avatar-input').addEventListener('change', async function() {
  const file = this.files[0];
  if (!file) return;

  if (file.size > 2 * 1024 * 1024) {
    showToast('头像文件不能超过 2MB', 'error');
    return;
  }

  const formData = new FormData();
  formData.append('avatar', file);

  try {
    const res = await fetch('/upload-avatar', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.filename) {
      uploadedAvatarFile = data.filename;
      $('#avatar-img').src = '/uploads/' + data.filename;
      $('#avatar-img').style.display = 'block';
      $('#avatar-text').style.display = 'none';
    }
  } catch (e) {
    showToast('上传失败，请重试', 'error');
  }
});

// 点击头像预览也触发上传
$('#avatar-preview').addEventListener('click', () => {
  $('#avatar-input').click();
});

// ===== 页面切换 =====
function showPage(page) {
  loginPage.classList.remove('active');
  chatPage.classList.remove('active');
  page.classList.add('active');
}

// ===== 初始化 Socket =====
function initSocket() {
  socket = io();

  socket.on('new-message', (msg) => {
    addMessage(msg, msg.socketId === socket.id);
    scrollToBottom();
  });

  socket.on('system-message', (data) => {
    addSystemMessage(data.content);
    scrollToBottom();
  });

  socket.on('user-list', (users) => {
    renderUserList(users);
  });

  socket.on('message-withdrawn', (data) => {
    const el = document.getElementById('msg-' + data.messageId);
    if (el) {
      const contentEl = el.querySelector('.msg-content');
      contentEl.textContent = '此消息已被撤回';
      contentEl.classList.add('withdrawn');
      const btnEl = el.querySelector('.msg-withdraw-btn');
      if (btnEl) btnEl.remove();
    }
  });

  socket.on('connect', () => {
    console.log('已连接');
  });

  socket.on('disconnect', () => {
    showToast('连接断开，正在重连...', 'error');
  });
}

// ===== 加入房间 =====
function joinRoom(roomId, userId, avatar, password) {
  socket.emit('join-room', { roomId, userId, avatar, password }, (res) => {
    if (res.error) {
      showToast(res.error, 'error');
      return;
    }
    currentRoom = roomId;
    currentUser = { id: userId, avatar: avatar };

    $('#current-room-name').textContent = res.roomName;
    $('#current-room-id').textContent = roomId;
    $('#chat-room-name').textContent = res.roomName;

    messagesEl.innerHTML = '';
    res.messages.forEach(msg => {
      addMessage({
        id: msg.id,
        userId: msg.userId,
        content: msg.content,
        time: msg.timestamp,
        socketId: msg.socketId,
        avatar: msg.avatar
      }, msg.socketId === socket.id);
    });

    renderUserList(res.users);
    showPage(chatPage);
    scrollToBottom();
    showToast('已加入 ' + res.roomName, 'success');
  });
}

// ===== 添加消息 =====
function addMessage(msg, isSelf) {
  const div = document.createElement('div');
  div.className = 'message ' + (isSelf ? 'self' : 'other');
  div.id = 'msg-' + msg.id;

  const avatarColor = getAvatarColor(msg.userId);
  const initial = getInitial(msg.userId);
  const avatarHtml = msg.avatar
    ? `<img src="/uploads/${msg.avatar}" alt="">`
    : initial;

  const time = new Date(msg.time);
  const timeStr = time.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });

  // 撤回按钮（仅自己的消息，2分钟内）
  const elapsed = Date.now() - time.getTime();
  const canWithdraw = isSelf && elapsed < 2 * 60 * 1000;

  div.innerHTML = `
    <div class="msg-avatar" style="background:${avatarColor}">${avatarHtml}</div>
    <div class="msg-body">
      <div class="msg-meta">
        <span class="msg-user">${escapeHtml(msg.userId)}</span>
        <span class="msg-time">${timeStr}</span>
      </div>
      <div class="msg-content">${escapeHtml(msg.content)}</div>
      ${canWithdraw ? '<span class="msg-withdraw-btn">撤回</span>' : ''}
    </div>
  `;

  // 撤回按钮事件
  const withdrawBtn = div.querySelector('.msg-withdraw-btn');
  if (withdrawBtn) {
    withdrawBtn.addEventListener('click', () => withdrawMessage(msg.id));
  }

  // 右键菜单
  div.addEventListener('contextmenu', (e) => {
    if (isSelf && canWithdraw) {
      e.preventDefault();
      showContextMenu(e.clientX, e.clientY, msg.id);
    }
  });

  messagesEl.appendChild(div);
}

// ===== 系统消息 =====
function addSystemMessage(content) {
  const div = document.createElement('div');
  div.className = 'system-msg';
  div.textContent = content;
  messagesEl.appendChild(div);
}

// ===== 撤回消息 =====
function withdrawMessage(messageId) {
  socket.emit('withdraw-message', { messageId }, (res) => {
    if (res.error) {
      showToast(res.error, 'error');
    }
  });
}

// ===== 右键菜单 =====
let contextMessageId = null;
function showContextMenu(x, y, messageId) {
  contextMessageId = messageId;
  contextMenu.classList.remove('hidden');
  contextMenu.style.left = x + 'px';
  contextMenu.style.top = y + 'px';
}

document.addEventListener('click', () => {
  contextMenu.classList.add('hidden');
});

$('#context-withdraw').addEventListener('click', () => {
  if (contextMessageId) {
    withdrawMessage(contextMessageId);
    contextMessageId = null;
  }
});

// ===== 用户列表渲染 =====
function renderUserList(users) {
  userListEl.innerHTML = '';
  userCountEl.textContent = users.length;

  users.forEach(user => {
    const li = document.createElement('li');
    const color = getAvatarColor(user.id);
    const initial = getInitial(user.id);
    const avatarHtml = user.avatar
      ? `<img src="/uploads/${user.avatar}" alt="">`
      : initial;

    li.innerHTML = `
      <div class="user-avatar-small" style="background:${color}">${avatarHtml}</div>
      <span class="user-name-small">${escapeHtml(user.id)}</span>
    `;
    userListEl.appendChild(li);
  });
}

// ===== 发送消息 =====
function sendMessage() {
  const content = messageInput.value.trim();
  if (!content || !currentRoom) return;

  socket.emit('send-message', { content }, (res) => {
    if (res.error) {
      showToast(res.error, 'error');
    }
  });

  messageInput.value = '';
  messageInput.style.height = 'auto';
}

// ===== 工具函数 =====
function scrollToBottom() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ===== 事件绑定 =====

// 进入公共聊天室
$('#btn-join-public').addEventListener('click', () => {
  const userId = $('#user-id').value.trim();
  if (!userId) return showToast('请输入聊天ID', 'error');
  if (!socket) initSocket();
  joinRoom('public', userId, uploadedAvatarFile, '');
});

// 显示创建房间表单
$('#btn-show-create').addEventListener('click', () => {
  $('#create-room-form').classList.remove('hidden');
  $('#join-room-form').classList.add('hidden');
});

$('#btn-cancel-create').addEventListener('click', () => {
  $('#create-room-form').classList.add('hidden');
});

// 显示加入房间表单
$('#btn-show-join').addEventListener('click', () => {
  $('#join-room-form').classList.remove('hidden');
  $('#create-room-form').classList.add('hidden');
});

$('#btn-cancel-join').addEventListener('click', () => {
  $('#join-room-form').classList.add('hidden');
});

// 创建房间
$('#btn-create-room').addEventListener('click', () => {
  const userId = $('#user-id').value.trim();
  const roomName = $('#create-room-name').value.trim();
  const password = $('#create-room-password').value.trim();

  if (!userId) return showToast('请输入聊天ID', 'error');
  if (!roomName) return showToast('请输入房间名称', 'error');
  if (!/^\d{6}$/.test(password)) return showToast('密码必须是6位数字', 'error');

  if (!socket) initSocket();

  socket.emit('create-room', { roomName, password }, (res) => {
    if (res.error) return showToast(res.error, 'error');
    joinRoom(res.roomId, userId, uploadedAvatarFile, password);
    showToast('房间已创建，ID: ' + res.roomId + ' (可分享给他人)', 'success');
    $('#create-room-form').classList.add('hidden');
  });
});

// 加入房间
$('#btn-join-room').addEventListener('click', () => {
  const userId = $('#user-id').value.trim();
  const roomId = $('#join-room-id').value.trim();
  const password = $('#join-room-password').value.trim();

  if (!userId) return showToast('请输入聊天ID', 'error');
  if (!roomId) return showToast('请输入房间ID', 'error');
  if (!password) return showToast('请输入房间密码', 'error');

  if (!socket) initSocket();
  joinRoom(roomId, userId, uploadedAvatarFile, password);
  $('#join-room-form').classList.add('hidden');
});

// 发送按钮
$('#btn-send').addEventListener('click', sendMessage);

// Enter 发送，Shift+Enter 换行
messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

// 自动调整输入框高度
messageInput.addEventListener('input', () => {
  messageInput.style.height = 'auto';
  messageInput.style.height = Math.min(messageInput.scrollHeight, 120) + 'px';
});

// 离开房间
$('#btn-leave').addEventListener('click', () => {
  socket.emit('leave-room');
  currentRoom = null;
  showPage(loginPage);
  showToast('已离开房间');
});

// 复制房间ID
$('#btn-copy-room-id').addEventListener('click', () => {
  const roomId = $('#current-room-id').textContent;
  navigator.clipboard.writeText(roomId).then(() => {
    showToast('房间ID已复制', 'success');
  }).catch(() => {
    showToast('复制失败，请手动复制', 'error');
  });
});

// 侧边栏切换（移动端）
$('#btn-toggle-sidebar').addEventListener('click', () => {
  $('#sidebar').classList.toggle('open');
});

// 点击聊天区域关闭侧边栏（移动端）
$('#messages').addEventListener('click', () => {
  $('#sidebar').classList.remove('open');
});
