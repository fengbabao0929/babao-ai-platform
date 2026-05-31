# 智能体分组可见性方案（多对多架构）

## 背景

不同用户应当看到不同的智能体集合。例如：
- 普通会员看到 9 个智能体
- VIP 用户看到额外付费智能体
- 企业用户看到定制智能体群

## 架构设计

采用多对多关系架构，支持灵活的组合授权。

### 数据库表设计

```sql
-- 1. 分组表
CREATE TABLE `groups` (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,           -- 分组名称，如"个人IP运营"、"企业培训"
  sort_order INTEGER DEFAULT 0,  -- 排序
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 2. 智能体-分组 多对多关联
CREATE TABLE agent_group (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id INTEGER NOT NULL,
  group_id INTEGER NOT NULL,
  FOREIGN KEY (agent_id) REFERENCES agents(id),
  FOREIGN KEY (group_id) REFERENCES `groups`(id),
  UNIQUE(agent_id, group_id)
);

-- 3. 用户-分组 关联（用户属于哪些分组）
CREATE TABLE user_group (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  group_id INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (group_id) REFERENCES `groups`(id),
  UNIQUE(user_id, group_id)
);

-- 4. 用户额外智能体关联（独立于分组的单独授权）
CREATE TABLE user_agent_additional (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  agent_id INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (agent_id) REFERENCES agents(id),
  UNIQUE(user_id, agent_id)
);
```

### 可见性计算逻辑

```
用户可见智能体 = (所属分组下所有智能体) ∪ (额外单独授权的智能体)
```

后端 API：`GET /api/agents?user_id=X` 按此逻辑返回带分组结构的智能体列表。

### 前端展示

按分组标题分块展示，如：
```
📱 个人IP运营
  ├── 1、商业定位分析师
  ├── 2、个人语料分析师
  └── 3、价值锚点定位师

🌐 公域运营
  ├── 4、公众号写作师
  ├── 5、小红书小绿书
  └── 6、视频号口播文案师

💬 私域运营
  ├── 7、朋友圈排班策划官
  ├── 8、朋友圈灵魂写手
  └── 9、文案风格调整师
```

### 后台管理界面

- 分组管理：创建/编辑/删除分组，设置排序
- 智能体编组：勾选方式将智能体分配到分组
- 用户编辑：设置用户所属分组 + 额外可见智能体（多选器）

## 分阶段实施

| 阶段 | 内容 | 说明 |
|------|------|------|
| Phase 1 | 加 group 字段 + 后端过滤 | 快速可用，简单字段关联 |
| Phase 2 | 多对多 + 后台界面 | 完整灵活的分组管理 |
| Phase 3 | 按会员等级自动匹配 | 根据会员类型自动分配到对应分组 |
