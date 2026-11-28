---
name: careful
description: "查看或切换危险命令守卫（careful-guard）。守卫默认开启，会拦截删除根目录、格式化磁盘、强推、git reset --hard 等破坏性命令。只有用户明确要求时才能关闭。"
---

# Careful 守卫开关

守卫由 `~/.agents/harness/pre-shell.js` 在每次执行 shell 命令前运行，所有接入的 AI 工具共用同一个开关。

## 用法

```bash
sh ~/.agents/skills/careful/toggle.sh status   # 查看状态
sh ~/.agents/skills/careful/toggle.sh on       # 开启（默认）
sh ~/.agents/skills/careful/toggle.sh off      # 临时关闭
```

## 规则

- **只有用户本人明确要求时才能执行 `off`。** 命令被拦截时，AI 不得自行关闭守卫来绕过，应该把命令交给用户决定。
- 用户要求关闭时，完成那项操作后提醒用户重新开启。
- 守卫是防误操作的安全网，不是安全边界；凭据保护靠各工具的权限配置和沙箱。

## 会被拦截的命令（节选）

- 无条件拦截：删除根目录或家目录、fork 炸弹、格式化文件系统、写裸设备
- 按上下文判断：`rm -rf`（只删构建产物放行）、`git reset --hard` / `git clean -f`（工作区干净时放行）、`git push --force`、`DROP TABLE`、`chmod 777` 等
