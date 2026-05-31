# 八宝 AI 智能体平台

企业级 AI 智能体平台，包含主站、管理后台、智能对话系统，以及配套课程模型。

## 项目结构

```
├── website/              # 主站 (babaoopc.cn)
│   ├── index.html        # 主站页面（暗色青紫渐变 / 亮色蓝紫渐变双主题）
│   ├── avatar.jpg        # 头像
│   ├── qrcode.png       # 二维码
│   └── teaching*.jpg    # 教学图片
│
├── admin/
│   ├── frontend/         # 管理后台前端
│   │   ├── admin.html           # 智能体卡片页（V12版本）
│   │   ├── chat.html            # 对话界面（SSE流式对话）
│   │   ├── login.html           # 登录页
│   │   └── admin-console.html   # 后台管理（用户/会员管理）
│   ├── backend/         # 后端服务（Node.js + Express + SQLite）
│   │   ├── app.js               # 主服务（Coze API集成、会员系统、对话历史）
│   │   └── package.json
│   └── icons/           # 智能体图标（100×100 PNG）
│       └── icon{1-9}.png
│
├── database/
│   └── schema.sql       # 数据库结构（SQLite）
│
└── docs/                # 文档
    └── agent-visibility-scheme.md  # 智能体分组可见性方案
```

## 智能体列表（9个）

| # | 名称 | 分类 |
|---|------|------|
| 1 | 商业定位分析师 | 📱 个人IP定位 |
| 2 | 个人语料分析师 | 📱 个人IP定位 |
| 3 | 价值锚点定位师 | 📱 个人IP定位 |
| 4 | 公众号写作师 | 🌐 公域运营 |
| 5 | 小红书小绿书 | 🌐 公域运营 |
| 6 | 视频号口播文案师 | 🌐 公域运营 |
| 7 | 朋友圈排班策划官 | 💬 私域运营 |
| 8 | 朋友圈灵魂写手 | 💬 私域运营 |
| 9 | 文案风格调整师 | 💬 私域运营 |

## 技术栈

- **前端**：HTML + Tailwind CSS（纯静态，无框架）
- **后端**：Node.js + Express + SQLite
- **AI对话**：Coze API（SSE流式响应）
- **部署**：Nginx + Systemd

## 核心功能

- ✅ 9个行业智能体，支持 SSE 流式对话
- ✅ 会员等级体系（月度/年度/终身）
- ✅ Token 用量计费（按模型统计）
- ✅ 对话历史持久化（SQLite）
- ✅ 智能体分组可见性（多对多架构）
- ✅ 后台管理（用户/会员/智能体管理）
- ✅ 响应式双主题（暗色/亮色）

## 部署说明

```bash
# 后端服务
cd admin/backend
npm install
node app.js &
# 或使用 systemd: sudo systemctl start babao-admin

# 静态文件（Nginx）
# 主站 → /var/www/babaoopc/
# 后台 → /var/www/babao-admin/
```

## 课程模型

详见 `docs/agent-visibility-scheme.md` — 智能体分组可见性多对多架构方案。

---

© 2026 冯硕 · 粤ICP备2026030086号
