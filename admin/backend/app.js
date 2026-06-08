const express = require('express')
const cors = require('cors')
const bodyParser = require('body-parser')
const jwt = require('jsonwebtoken')
const bcrypt = require('bcrypt')
const sqlite3 = require('sqlite3').verbose()
const path = require('path')
const { CozeAPI, ChatEventType, RoleType, COZE_CN_BASE_URL } = require('@coze/api')

const app = express()
const PORT = 3000
const JWT_SECRET='baba0-...prod'
const COZE_PAT = process.env.COZE_PAT || 'pat_gt2YV4D56mc6el4fmxIOsaT8aST08tigv060j7KcNDjXMqaFD6ghqioHInCYh1O1'
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || 'sk-5d451f28ab2747cea4d124ceecb64404'
const DEEPSEEK_BASE_URL = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com'

// 初始化 Coze 客户端
const coze = new CozeAPI({
  token: COZE_PAT,
  baseURL: COZE_CN_BASE_URL,
})

app.use(cors())
app.use(bodyParser.json())

// 数据库
const db = new sqlite3.Database('./babao.db')

// ============ 数据库初始化 ============
db.serialize(() => {
  // 用户表（手机号登录 + 会员制）
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phone TEXT UNIQUE,
    password TEXT,
    role TEXT DEFAULT 'user',
    membership_type TEXT DEFAULT NULL,
    membership_expires DATETIME DEFAULT NULL,
    membership_active INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`, (err) => {
    if (err) console.error('用户表创建失败:', err)
    // 迁移旧表：如果表已存在但没有新字段，则添加
    db.run(`ALTER TABLE users ADD COLUMN phone TEXT UNIQUE`, () => {})
    db.run(`ALTER TABLE users ADD COLUMN membership_type TEXT DEFAULT NULL`, () => {})
    db.run(`ALTER TABLE users ADD COLUMN membership_expires DATETIME DEFAULT NULL`, () => {})
    db.run(`ALTER TABLE users ADD COLUMN membership_active INTEGER DEFAULT 0`, () => {})
    // 移除旧 username 字段容错
    db.run(`ALTER TABLE users ADD COLUMN username TEXT DEFAULT NULL`, () => {})
  })
  
  // 迁移旧 admin 账号数据（从 username 迁移到 phone）
  db.get("SELECT id FROM users WHERE phone = '13800000000'", (err, row) => {
    if (!err && !row) {
      const hash = bcrypt.hashSync('Babaoc@2026', 10)
      db.run(`INSERT OR IGNORE INTO users (phone, password, role, membership_type, membership_expires, membership_active) VALUES (?, ?, ?, ?, ?, ?)`,
        ['13800000000', hash, 'admin', 'yearly', '2099-12-31 23:59:59', 1])
    }
  })

  // 智能体表
  db.run(`CREATE TABLE IF NOT EXISTS agents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    icon TEXT DEFAULT '🤖',
    description TEXT DEFAULT '',
    bot_id TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`, () => {
    db.get('SELECT COUNT(*) as cnt FROM agents', (err, row) => {
      if (err) return
      if (row.cnt === 0) {
        const stmt = db.prepare('INSERT INTO agents (name, icon, description, bot_id) VALUES (?, ?, ?, ?)')
        const agents = [
          ['朋友圈文案智能体', '💬', '生成朋友圈文案，打造私域信任感', ''],
          ['公众号文案智能体', '📝', '输出深度公众号文章，半公域引流', ''],
          ['小视频口播稿智能体', '🎬', '短视频脚本创作，公域获客', ''],
          ['商业定位智能体', '🎯', '个人IP定位、差异化卖点梳理', '7474159095176757259'],
          ['个人语料分析智能体', '📊', '分析你的内容，提炼专属风格', ''],
          ['No1 价值锚点定位师', '⚓', 'IP价值锚点定位，提炼差异化竞争策略', '7641193879181639723']
        ]
        agents.forEach(a => stmt.run(a[0], a[1], a[2], a[3]))
        stmt.finalize()
        console.log('✅ 6个智能体已预置')
      }
    })
  })

  // 用量记录表（仅记录不收费）
  db.run(`CREATE TABLE IF NOT EXISTS usage_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    agent_id INTEGER,
    conversation_id TEXT,
    prompt_tokens INTEGER DEFAULT 0,
    completion_tokens INTEGER DEFAULT 0,
    total_tokens INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (agent_id) REFERENCES agents(id)
  )`)
})

// Token 验证中间件
const auth = (req, res, next) => {
  const token = req.headers['authorization']?.split(' ')[1]
  if (!token) return res.status(401).json({ error: '未登录' })
  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) return res.status(401).json({ error: 'Token无效' })
    req.user = decoded
    next()
  })
}

// 管理员权限中间件
const adminAuth = (req, res, next) => {
  if (req.user.role !== 'admin') return res.status(403).json({ success: false, error: '无权限' })
  next()
}

// ============ API ============

// 登录（手机号登录）
app.post('/api/login', (req, res) => {
  const { phone, password } = req.body
  if (!phone || !password) return res.json({ success: false, message: '手机号和密码不能为空' })
  
  db.get('SELECT * FROM users WHERE phone = ?', [phone], (err, user) => {
    if (err || !user) return res.json({ success: false, message: '手机号或密码错误' })
    if (bcrypt.compareSync(password, user.password)) {
      const token = jwt.sign({ userId: user.id, phone: user.phone, role: user.role }, JWT_SECRET, { expiresIn: '7d' })
      // 检查会员状态
      const now = new Date()
      const expires = user.membership_expires ? new Date(user.membership_expires) : null
      const isActive = user.membership_active && expires && expires > now
      
      res.json({ 
        success: true, 
        token, 
        phone: user.phone, 
        role: user.role,
        membership_type: user.membership_type,
        membership_expires: user.membership_expires,
        membership_active: isActive ? 1 : 0
      })
    } else {
      res.json({ success: false, message: '手机号或密码错误' })
    }
  })
})

// 获取智能体列表（按用户可见系列过滤）
app.get('/api/agents', auth, (req, res) => {
  // 先查用户的 visible_series
  db.get('SELECT visible_series FROM users WHERE id = ?', [req.user.userId], (err, user) => {
    if (err) return res.status(500).json({ error: err.message })
    
    let series = (user && user.visible_series) || '1'
    // 解析可见系列，如 "1,2" → [100, 199, 200, 299]
    const ranges = []
    const parts = series.split(',').map(s => s.trim()).filter(Boolean)
    parts.forEach(p => {
      const n = parseInt(p)
      if (n === 1) ranges.push([100, 199])
      else if (n === 2) ranges.push([200, 299])
      else if (n === 3) ranges.push([300, 399])
    })
    
    // 如果管理员没设 visible_series，看全部
    if (ranges.length === 0 && user && user.role === 'admin') {
      db.all('SELECT id, name, icon, description, bot_id, prompt FROM agents ORDER BY id', [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message })
        res.json({ success: true, agents: rows })
      })
      return
    }
    
    if (ranges.length === 0) {
      // 默认只显示1xx
      db.all('SELECT id, name, icon, description, bot_id, prompt FROM agents WHERE id >= 100 AND id < 200 ORDER BY id', [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message })
        res.json({ success: true, agents: rows })
      })
      return
    }
    
    // 构建 WHERE 子句
    const conditions = ranges.map(r => '(id >= ? AND id < ?)').join(' OR ')
    const params = ranges.flat()
    const sql = `SELECT id, name, icon, description, bot_id, prompt FROM agents WHERE ${conditions} ORDER BY id`
    
    db.all(sql, params, (err, rows) => {
      if (err) return res.status(500).json({ error: err.message })
      res.json({ success: true, agents: rows })
    })
  })
})

// 用户资料（含会员状态）
app.get('/api/profile', auth, (req, res) => {
  db.get('SELECT id, phone, role, membership_type, membership_expires, membership_active, created_at FROM users WHERE id = ?',
    [req.user.userId], (err, user) => {
      if (err || !user) return res.status(404).json({ success: false, error: '用户不存在' })
      
      // 计算剩余天数
      let daysLeft = 0
      if (user.membership_expires) {
        const now = new Date()
        const expires = new Date(user.membership_expires)
        daysLeft = Math.ceil((expires - now) / (1000 * 60 * 60 * 24))
      }
      
      res.json({
        success: true,
        user: {
          id: user.id,
          phone: user.phone,
          role: user.role,
          membership_type: user.membership_type,
          membership_expires: user.membership_expires,
          membership_active: user.membership_active,
          days_left: daysLeft > 0 ? daysLeft : 0,
          created_at: user.created_at
        }
      })
    })
})

// ============ 管理员接口 ============

// 获取所有用户列表
app.get('/api/admin/users', auth, adminAuth, (req, res) => {
  db.all(`SELECT id, username, phone, role, membership_type, membership_expires, membership_active, visible_series, created_at
          FROM users ORDER BY created_at DESC`, [], (err, rows) => {
    if (err) return res.status(500).json({ success: false, error: err.message })
    
    const now = new Date()
    const users = rows.map(u => {
      let daysLeft = 0
      if (u.membership_expires) {
        const expires = new Date(u.membership_expires)
        daysLeft = Math.ceil((expires - now) / (1000 * 60 * 60 * 24))
      }
      return {
        ...u,
        days_left: daysLeft > 0 ? daysLeft : 0,
        is_expired: u.membership_expires ? new Date(u.membership_expires) <= now : false
      }
    })
    
    res.json({ success: true, users })
  })
})

// 添加用户
app.post('/api/admin/users', auth, adminAuth, (req, res) => {
  const { phone, password, username, membership_type, membership_expires } = req.body
  if (!phone || !password) return res.status(400).json({ success: false, error: '手机号和密码不能为空' })
  
  const hash = bcrypt.hashSync(password, 10)
  const active = membership_expires && new Date(membership_expires) > new Date() ? 1 : 0
  
  db.run(`INSERT INTO users (phone, password, username, role, membership_type, membership_expires, membership_active) 
          VALUES (?, ?, ?, 'user', ?, ?, ?)`,
    [phone, hash, username || null, membership_type || null, membership_expires || null, active], function(err) {
      if (err) return res.status(500).json({ success: false, error: err.message.includes('UNIQUE') ? '手机号已存在' : err.message })
      res.json({ success: true, userId: this.lastID })
    })
})

// 更新用户会员
app.put('/api/admin/users/:id/membership', auth, adminAuth, (req, res) => {
  const { membership_type, membership_expires } = req.body
  const active = membership_expires && new Date(membership_expires) > new Date() ? 1 : 0
  
  db.run(`UPDATE users SET membership_type = ?, membership_expires = ?, membership_active = ? WHERE id = ?`,
    [membership_type, membership_expires, active, req.params.id], function(err) {
      if (err) return res.status(500).json({ success: false, error: err.message })
      res.json({ success: true, changes: this.changes })
    })
})

// 重置用户密码
app.put('/api/admin/users/:id/password', auth, adminAuth, (req, res) => {
  const { password } = req.body
  if (!password) return res.status(400).json({ success: false, error: '密码不能为空' })
  
  const hash = bcrypt.hashSync(password, 10)
  db.run('UPDATE users SET password = ? WHERE id = ?', [hash, req.params.id], function(err) {
    if (err) return res.status(500).json({ success: false, error: err.message })
    res.json({ success: true, changes: this.changes })
  })
})

// 更新用户可见智能体系列
app.put('/api/admin/users/:id/visible-series', auth, adminAuth, (req, res) => {
  const { visible_series } = req.body
  // 校验：只能是 "1", "2", "3" 的逗号组合
  if (!visible_series) return res.status(400).json({ success: false, error: 'visible_series 不能为空' })
  const parts = visible_series.split(',').map(s => s.trim()).filter(Boolean)
  for (const p of parts) {
    if (!['1', '2', '3'].includes(p)) {
      return res.status(400).json({ success: false, error: '仅允许系列值: 1, 2, 3' })
    }
  }
  
  db.run('UPDATE users SET visible_series = ? WHERE id = ?', [parts.join(','), req.params.id], function(err) {
    if (err) return res.status(500).json({ success: false, error: err.message })
    res.json({ success: true, changes: this.changes })
  })
})

// 删除用户
app.delete('/api/admin/users/:id', auth, adminAuth, (req, res) => {
  if (req.params.id === req.user.userId.toString()) return res.status(400).json({ success: false, error: '不能删除自己' })
  
  db.run('DELETE FROM users WHERE id = ? AND role != "admin"', [req.params.id], function(err) {
    if (err) return res.status(500).json({ success: false, error: err.message })
    res.json({ success: true, changes: this.changes })
  })
})

// ============ 文件上传到 Coze ============
const multer = require('multer')
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB
})

app.post('/api/upload', auth, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '未上传文件' })

  try {
    const fileBuffer = req.file.buffer
    const fileName = req.file.originalname
    const mimeType = req.file.mimetype || 'application/octet-stream'

    // 用 Node.js 22 内置 FormData + File
    const FormData = require('form-data')
    const form = new FormData()
    form.append('file', fileBuffer, {
      filename: fileName,
      contentType: mimeType,
      knownLength: req.file.size
    })

    // 手动调用 Coze REST API（因 SDK 的 File 对象在 Node.js 下兼容问题）
    const axios = require('axios')
    const uploadRes = await axios.post('https://api.coze.cn/v1/files/upload', form, {
      headers: {
        ...form.getHeaders(),
        'Authorization': 'Bearer ' + COZE_PAT
      }
    })

    const result = uploadRes.data
    const fileId = result.id || (result.data && result.data.id)

    if (!fileId) {
      console.error('Coze upload result:', JSON.stringify(result))
      return res.status(500).json({ error: '上传成功但未获取到文件ID' })
    }

    res.json({
      success: true,
      file_id: fileId,
      file_name: fileName,
      file_size: req.file.size,
      mime_type: mimeType
    })
  } catch (err) {
    console.error('File upload error:', err.message || err)
    res.status(500).json({ error: '文件上传失败: ' + (err.response?.data?.msg || err.message || err) })
  }
})

// ============ 对话历史 API ============

// 获取对话历史
app.get('/api/history', auth, (req, res) => {
  const { bot_id } = req.query
  if (!bot_id) return res.status(400).json({ success: false, error: '缺少 bot_id 参数' })
  
  db.all(
    'SELECT id, msg_id, role, content, feedback, created_at FROM chat_history WHERE user_id = ? AND bot_id = ? ORDER BY created_at ASC',
    [req.user.userId, bot_id],
    (err, rows) => {
      if (err) return res.status(500).json({ success: false, error: err.message })
      res.json({ success: true, history: rows })
    }
  )
})

// 保存对话消息
app.post('/api/history', auth, (req, res) => {
  const { bot_id, role, content } = req.body
  if (!bot_id || !role || !content) return res.status(400).json({ success: false, error: '缺少必要参数' })
  if (!['user', 'assistant'].includes(role)) return res.status(400).json({ success: false, error: '无效的角色' })
  
  db.run(
    'INSERT INTO chat_history (user_id, bot_id, role, content) VALUES (?, ?, ?, ?)',
    [req.user.userId, bot_id, role, content],
    function(err) {
      if (err) return res.status(500).json({ success: false, error: err.message })
      res.json({ success: true, id: this.lastID })
    }
  )
})

// 清空对话历史
app.delete('/api/history', auth, (req, res) => {
  const { bot_id } = req.query
  if (!bot_id) return res.status(400).json({ success: false, error: '缺少 bot_id 参数' })

  db.run(
    'DELETE FROM chat_history WHERE user_id = ? AND bot_id = ?',
    [req.user.userId, bot_id],
    function(err) {
      if (err) return res.status(500).json({ success: false, error: err.message })
      res.json({ success: true, deleted: this.changes })
    }
  )
})

  // 提交对话反馈
  app.post('/api/history/feedback', auth, (req, res) => {
    const { msg_id, feedback } = req.body
    if (!msg_id || feedback === undefined) return res.status(400).json({ success: false, error: '缺少 msg_id 或 feedback' })
    const val = parseInt(feedback)
    if (![1, 0, -1].includes(val)) return res.status(400).json({ success: false, error: 'feedback 值无效' })

    // 同时支持 msg_id 和 id（数字）两种格式
    const col = isNaN(msg_id) ? 'msg_id' : 'id'
    db.run(
      'UPDATE chat_history SET feedback = ? WHERE ' + col + ' = ? AND user_id = ?',
      [val, msg_id, req.user.userId],
      function(err) {
        if (err) return res.status(500).json({ success: false, error: '更新失败' })
        if (this.changes === 0) return res.status(404).json({ success: false, error: '消息不存在' })
        res.json({ success: true })
      }
    )
  })
// ============ 流式对话（使用官方 Coze SDK chat.stream） ============
app.post('/api/chat/:agentId', auth, async (req, res) => {
  const { agentId } = req.params
  const { message, conversation_id, file_id, regenerated_from } = req.body

  if (!message && !file_id) return res.status(400).json({ error: '消息或文件不能为空' })

  db.get('SELECT * FROM users WHERE id = ?', [req.user.userId], (err, user) => {
    if (err || !user) return res.status(401).json({ error: '用户不存在' })
    
    // 检查会员状态（管理员不限制）
    if (user.role !== 'admin') {
      const now = new Date()
      const expires = user.membership_expires ? new Date(user.membership_expires) : null
      if (!user.membership_active || !expires || expires <= now) {
        return res.status(403).json({ error: '会员已过期，请续费', code: 'MEMBERSHIP_EXPIRED' })
      }
    }

    db.get('SELECT * FROM agents WHERE id = ?', [agentId], async (err, agent) => {
      if (err) return res.status(500).json({ error: '数据库错误' })
      if (!agent) return res.status(404).json({ error: '智能体不存在' })
      if (!agent.bot_id) return res.status(400).json({ error: '该智能体尚未配置Bot ID' })

      // 设置 SSE 响应头
      res.setHeader('Content-Type', 'text/event-stream')
      res.setHeader('Cache-Control', 'no-cache')
      res.setHeader('Connection', 'keep-alive')
      res.setHeader('X-Accel-Buffering', 'no')

      try {
        // 构建 additional_messages，支持文本和文件
        const additional_messages = []
        
        if (file_id) {
          const contentArray = [{
            type: 'file',
            file_id: file_id
          }]
          if (message) {
            contentArray.push({
              type: 'text',
              text: message
            })
          }
          
          additional_messages.push({
            role: RoleType.User,
            content: JSON.stringify(contentArray),
            content_type: 'object_string'
          })
        } else {
          additional_messages.push({
            role: RoleType.User,
            content: message,
            content_type: 'text'
          })
        }

        // 使用官方 SDK chat.stream()
        // 重新生成时：不传 conversation_id，让 Coze 新建对话（避免旧回复干扰）
        const stream = await coze.chat.stream({
          bot_id: agent.bot_id,
          user_id: `user_${user.id}`,
          additional_messages,
          ...(conversation_id && !regenerated_from ? { conversation_id } : {})
        })

        let fullContent = ''
        let convId = conversation_id || ''
        let promptTokens = 0
        let completionTokens = 0
        let totalTokens = 0

        for await (const part of stream) {
          if (part.event === ChatEventType.CONVERSATION_CHAT_CREATED) {
            if (part.data?.conversation_id) {
              convId = part.data.conversation_id
            }
            res.write(`data: ${JSON.stringify({ type: 'start', conversation_id: convId })}\n\n`)
          }
          else if (part.event === ChatEventType.CONVERSATION_MESSAGE_DELTA) {
            const msg = part.data
            if (msg.content && msg.type === 'answer') {
              fullContent += msg.content
              res.write(`data: ${JSON.stringify({ type: 'delta', content: msg.content, conversation_id: convId })}\n\n`)
            }
          }
          else if (part.event === ChatEventType.CONVERSATION_MESSAGE_COMPLETED) {
            const msg = part.data
            if (msg.content && msg.type === 'answer') {
              if (fullContent.length < (msg.content || '').length) {
                const remaining = (msg.content || '').slice(fullContent.length)
                if (remaining) {
                  fullContent = msg.content
                  res.write(`data: ${JSON.stringify({ type: 'delta', content: remaining, conversation_id: convId })}\n\n`)
                }
              }
            }
          }
          else if (part.event === ChatEventType.CONVERSATION_CHAT_COMPLETED) {
            const chatData = part.data
            if (chatData?.usage) {
              promptTokens = chatData.usage.input_count || 0
              completionTokens = chatData.usage.output_count || 0
              totalTokens = chatData.usage.token_count || 0
            }
          }
          else if (part.event === ChatEventType.ERROR) {
            console.error('Coze SDK error:', part.data)
            res.write(`data: ${JSON.stringify({ type: 'error', content: part.data?.msg || '对话出错' })}\n\n`)
          }
        }

        // 记录用量（会员制不扣费，仅记录）
        if (totalTokens > 0) {
          db.run(
            'INSERT INTO usage_logs (user_id, agent_id, conversation_id, prompt_tokens, completion_tokens, total_tokens) VALUES (?, ?, ?, ?, ?, ?)',
            [user.id, agent.id, convId, promptTokens, completionTokens, totalTokens],
            function(err) {
              if (err) console.error('Usage log error:', err)
            }
          )
        }

        // 保存 AI 回复到 chat_history，生成 msg_id 返回给前端
        const aiMsgId = 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)
        db.run(
          'INSERT INTO chat_history (user_id, bot_id, role, content, regenerated_from, msg_id) VALUES (?, ?, ?, ?, ?, ?)',
          [user.id, agent.bot_id, 'assistant', fullContent, regenerated_from || null, aiMsgId],
          function(err) { if (err) console.error('Save AI msg error:', err) }
        )

        res.write(`data: ${JSON.stringify({ type: 'done', conversation_id: convId, full_content: fullContent, msg_id: aiMsgId })}\n\n`)
        res.end()

      } catch (err) {
        console.error('Chat stream error:', err)
        res.write(`data: ${JSON.stringify({ type: 'error', content: '对话服务出错: ' + (err.message || err) })}\n\n`)
        res.end()
      }
    })
  })
})

// ========== 管理员：数据统计 ==========

// 总览统计
app.get('/api/admin/stats/overview', auth, adminAuth, (req, res) => {
  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0]
  
  db.serialize(() => {
    const result = {}
    const queries = [
      // 总用户数
      `SELECT COUNT(*) as total FROM users WHERE role != 'admin'`,
      // 本月活跃用户（有对话）
      `SELECT COUNT(DISTINCT user_id) as active FROM chat_history WHERE created_at >= '${monthStart}'`,
      // 总对话次数
      `SELECT COUNT(*) as total_msgs FROM chat_history WHERE role = 'user'`,
      // 本月对话次数
      `SELECT COUNT(*) as month_msgs FROM chat_history WHERE role = 'user' AND created_at >= '${monthStart}'`,
      // 总Token消耗
      `SELECT COALESCE(SUM(total_tokens), 0) as total_tokens, COALESCE(SUM(prompt_tokens), 0) as prompt_tokens, COALESCE(SUM(completion_tokens), 0) as completion_tokens FROM usage_logs`,
      // 本月Token消耗
      `SELECT COALESCE(SUM(total_tokens), 0) as month_tokens FROM usage_logs WHERE created_at >= '${monthStart}'`
    ]
    
    let done = 0
    const total = queries.length
    
    // 总用户数
    db.get(queries[0], (err, row) => {
      result.total_users = row ? row.total : 0
      if (++done === total) sendResult()
    })
    // 本月活跃用户
    db.get(queries[1], (err, row) => {
      result.monthly_active_users = row ? row.active : 0
      if (++done === total) sendResult()
    })
    // 总对话次数
    db.get(queries[2], (err, row) => {
      result.total_messages = row ? row.total_msgs : 0
      if (++done === total) sendResult()
    })
    // 本月对话次数
    db.get(queries[3], (err, row) => {
      result.monthly_messages = row ? row.month_msgs : 0
      if (++done === total) sendResult()
    })
    // 总Token
    db.get(queries[4], (err, row) => {
      result.total_tokens = row ? row.total_tokens : 0
      result.total_prompt_tokens = row ? row.prompt_tokens : 0
      result.total_completion_tokens = row ? row.completion_tokens : 0
      if (++done === total) sendResult()
    })
    // 本月Token
    db.get(queries[5], (err, row) => {
      result.monthly_tokens = row ? row.month_tokens : 0
      if (++done === total) sendResult()
    })
    
    function sendResult() {
      res.json({ success: true, data: result })
    }
  })
})

// 用户Token用量排行
app.get('/api/admin/stats/user-usage', auth, adminAuth, (req, res) => {
  const limit = parseInt(req.query.limit) || 20
  db.all(`
    SELECT u.id, u.username, u.phone,
           COALESCE(SUM(ul.total_tokens), 0) as total_tokens,
           COALESCE(SUM(ul.prompt_tokens), 0) as prompt_tokens,
           COALESCE(SUM(ul.completion_tokens), 0) as completion_tokens,
           COUNT(DISTINCT ul.conversation_id) as conversations,
           COUNT(ul.id) as api_calls,
           MAX(ul.created_at) as last_used
    FROM users u
    LEFT JOIN usage_logs ul ON u.id = ul.user_id
    WHERE u.role != 'admin'
    GROUP BY u.id
    ORDER BY total_tokens DESC
    LIMIT ?
  `, [limit], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message })
    res.json({ success: true, data: rows })
  })
})

// 智能体使用排行
app.get('/api/admin/stats/agent-usage', auth, adminAuth, (req, res) => {
  db.all(`
    SELECT a.id, a.name,
           COUNT(DISTINCT ch.user_id) as unique_users,
           COUNT(ch.id) as message_count,
           COALESCE(SUM(ul.total_tokens), 0) as total_tokens
    FROM agents a
    LEFT JOIN chat_history ch ON ch.bot_id = a.bot_id
    LEFT JOIN usage_logs ul ON ul.agent_id = a.id
    GROUP BY a.id
    ORDER BY message_count DESC
  `, [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message })
    res.json({ success: true, data: rows })
  })
})

// 最近用户对话内容（选题）
app.get('/api/admin/stats/recent-messages', auth, adminAuth, (req, res) => {
  const limit = parseInt(req.query.limit) || 30
  const agentId = req.query.agent_id
  
  let sql = `
    SELECT ch.id, ch.user_id, u.username, u.phone, ch.bot_id, a.name as agent_name, ch.content, ch.created_at
    FROM chat_history ch
    LEFT JOIN users u ON ch.user_id = u.id
    LEFT JOIN agents a ON ch.bot_id = a.id
    WHERE ch.role = 'user'
  `
  let params = []
  
  if (agentId) {
    sql += ` AND a.id = ?`
    params.push(agentId)
  }
  
  sql += ` ORDER BY ch.created_at DESC LIMIT ?`
  params.push(limit)
  
  db.all(sql, params, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message })
    res.json({ success: true, data: rows })
  })
})

// 获取用量记录
app.get('/api/usage', auth, (req, res) => {
  db.all(`
    SELECT u.id, u.agent_id, a.name as agent_name, u.conversation_id, u.prompt_tokens, u.completion_tokens, u.total_tokens, u.created_at
    FROM usage_logs u
    LEFT JOIN agents a ON u.agent_id = a.id
    WHERE u.user_id = ?
    ORDER BY u.created_at DESC
    LIMIT 100
  `, [req.user.userId], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message })
    res.json({ success: true, usage: rows })
  })
})

// Prompt 评分接口（调用 OpenAI，API Key 安全保存在后端）
app.post('/api/prompt-score', async (req, res) => {
  const { prompt } = req.body
  if (!prompt || !prompt.trim()) {
    return res.status(400).json({ error: '请输入提示词' })
  }

  try {
    const systemPrompt = `你是一位专业的 Prompt 工程师。请对用户输入的提示词进行评分（满分100分），并从以下5个维度给出分数和理由：
1. 清晰度（clarity）：表达是否清晰明确
2. 具体性（specificity）：是否包含具体要求和约束
3. 结构性（structure）：是否有良好的逻辑结构
4. 上下文（context）：是否提供了足够的背景信息
5. 可执行性（actionability）：是否能直接用于生成高质量结果

请以 JSON 格式返回，格式如下：
{
  "score": {
    "total": 总分(0-100),
    "clarity": 分数(0-100),
    "specificity": 分数(0-100),
    "structure": 分数(0-100),
    "context": 分数(0-100),
    "actionability": 分数(0-100)
  },
  "reasoning": "总体评分理由（100字以内）",
  "suggestions": ["改进建议1", "改进建议2", "改进建议3"],
  "improvedPrompt": "优化后的提示词（保留原意，补充缺失要素）"
}`

    const response = await fetch(`${DEEPSEEK_BASE_URL}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${DEEPSEEK_API_KEY}`
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: prompt }
        ],
        temperature: 0.3,
        max_tokens: 1000
      })
    })

    if (!response.ok) {
      const errText = await response.text()
      console.error('OpenAI API 错误:', errText)
      return res.status(500).json({ error: 'OpenAI API 调用失败', detail: errText })
    }

    const data = await response.json()
    const content = data.choices?.[0]?.message?.content || ''

    // 尝试解析 JSON
    let result
    try {
      // 提取 JSON（可能包含在 ```json 代码块中）
      const jsonMatch = content.match(/\{[\s\S]*\}/)
      result = JSON.parse(jsonMatch ? jsonMatch[0] : content)
    } catch (e) {
      console.error('解析 OpenAI 返回失败:', e, content)
      return res.status(500).json({ error: '评分结果解析失败', raw: content })
    }

    res.json({ success: true, ...result })
  } catch (err) {
    console.error('Prompt 评分接口错误:', err)
    res.status(500).json({ error: '服务器内部错误', detail: err.message })
  }
})

// 健康检查
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() })
})

app.listen(PORT, () => {
  console.log('🚀 云策智能AI平台 运行在端口 ' + PORT)
  console.log('✅ Coze SDK 已加载')
})
