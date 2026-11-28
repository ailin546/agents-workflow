---
name: "handoff-memory"
description: "用于需要持久交接或记忆沉淀时：记录当前目标、已完成内容、关键决策、未决风险和下一步恢复点，方便跨会话继续工作。"
---

# Handoff Memory

这个技能负责交接和记忆沉淀。

## 适用场景

- 长任务暂停
- 跨会话恢复
- 需要把上下文交给后续 agent
- 任务结束后要保留 lessons / decisions / risks

## 交接模板

优先记录以下字段：

- `Task`
- `Done`
- `Files`
- `Decisions`
- `Open Issues`
- `Next Step`
- `Risks`

## Lesson 模板

高价值经验用下面格式：

- `问题或误区 -> 正确做法`

例子：

- `只修调用侧导致同类 bug 反复出现 -> 应回到公共转换层修根因`

## 记录原则

- 只记录对未来有用的信息
- 不写流水账
- 不重复已有稳定规则
- 优先记录“为什么这样做”

## 推荐落点

全局层（跨项目的经验教训）：

- `~/.memory/long-term.md`，写入时打上来源标签，例如 `[Claude]`、`[Codex]`、`[DeepSeek]`

项目层（当前任务的交接）：

- `PROJECT/.memory/handoff.md`

所有 AI 工具读写这些相同路径。需要跨工具共享的信息不要只存进某个工具自带的私有记忆。
如果相关文件不存在，可以按需创建最小结构。
