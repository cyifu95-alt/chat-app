# CLAUDE.md

This file provides guidance to Claude Code when working with code in this repository.

## 项目性质

这是一个**多人实时聊天网站**，支持创建密码保护的私密聊天室和公共聊天室。

## 技术栈

- 后端: Node.js + Express + Socket.IO
- 前端: 纯 HTML/CSS/JS（轻量单页应用）
- 文件上传: multer（头像）
- 存储: 纯内存存储（无数据库），每周日凌晨3点自动清理

## 项目结构

```
chat-app/
├── server.js          # 主服务端（Express + Socket.IO + 核心逻辑）
├── package.json       # 依赖配置
├── CLAUDE.md          # 项目说明
├── public/
│   ├── index.html     # 前端页面
│   ├── style.css      # 样式表
│   ├── script.js      # 前端逻辑 + Socket.IO 客户端
│   └── uploads/       # 用户头像存储
```

## 如何运行

```bash
npm install
npm start
# 或
node server.js
```

服务器运行在 http://localhost:3000

## 核心功能

- 用户输入聊天ID进入，无需注册登录
- 创建聊天室：设置房间名称和6位数字密码
- 加入聊天室：输入房间ID和密码
- 公共聊天室：固定房间 "public"，无需密码
- 消息2分钟内可撤回
- 头像上传（jpg/png/gif/webp，限制2MB）
- 每条消息显示：头像、用户ID、发送时间
- 在线用户列表
- 数据每周日凌晨3:00自动清空，房间创建超1周自动过期
