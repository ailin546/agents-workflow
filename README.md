# agents-workflow

**English** — One workflow shared by every AI coding agent you use (Claude Code, Codex, Hermes with DeepSeek / Grok / Kimi, and whatever comes next). It keeps only three model-agnostic pieces, all built on open conventions:

- **`AGENTS.md`** — working rules (plan before multi-file changes, root cause first, evidence before "done", credential boundaries). Tools that read `AGENTS.md` load it directly; others get a one-line pointer.
- **`skills/`** — reusable procedures in the open `SKILL.md` format (verification gate, code-review gate, scope clarification, second opinion from another model, …).
- **`harness/pre-shell.js`** — a shell-command guard speaking the common hook protocol (JSON on stdin, exit 2 to block). It blocks destructive commands and credential reads, with a user-only `secret-grant` command for temporary access.

Clone it to `~/.agents`, then wire up each tool as described below. The only dependency is Node.js. The docs and skills are written in Chinese.

The original Claude-only Triple-System framework is preserved on the [`legacy-triple-system`](https://github.com/ailin546/agents-workflow/tree/legacy-triple-system) branch.

---

**中文**

一份工作思路、一套 harness、一组 skill，接到每个 AI 编码工具上（Claude Code、Codex、Hermes 承载的 DeepSeek / Grok / Kimi 等，以及以后的新工具）。只维护这一个目录，约定放在 `~/.agents`。

```bash
git clone https://github.com/ailin546/agents-workflow.git ~/.agents
ln -s ~/.agents/bin/secret-grant ~/.local/bin/secret-grant   # 放进 PATH 里任一目录即可
```

然后按下面「已接入的工具」和「接入新工具的清单」把你用的工具接上。依赖只有 Node.js（hook 脚本用）。

```
AGENTS.md              工作思路（所有模型通用，不写工具专属用法）
docs/                  按需读取的长文
skills/<名字>/SKILL.md  共享 skill（开放的 SKILL.md 格式）
harness/pre-shell.js   shell 命令守卫（危险命令拦截 + 凭据读取拦截 + fix 提交根因提醒）
bin/secret-grant       用户授权 AI 临时读取某个凭据文件（只能你自己在终端运行）
harness/hooks/         守卫规则与单元测试
state/                 守卫开关状态
```

来源：精简自本仓库早期的 Triple-System + Level 8 框架（只支持 Claude Code），原版保留在 [`legacy-triple-system`](https://github.com/ailin546/agents-workflow/tree/legacy-triple-system) 分支。

## 已接入的工具

下面是已验证过的接法。表中的链接都指向 `~/.agents` 里的文件；hook 命令里的 `node` 如果在工具的 hook 环境里找不到，改成 `command -v node` 给出的绝对路径。

| 工具 | 工作思路 | skill | harness |
|---|---|---|---|
| Claude Code | `~/.claude/CLAUDE.md` 第一行 `@~/.agents/AGENTS.md` | `~/.claude/skills/<名字>` → 链接到这里 | `~/.claude/settings.json` 的 PreToolUse(Bash)，立即生效 |
| Codex | `~/.codex/AGENTS.md` → 链接到 `AGENTS.md` | 原生读取 `~/.agents/skills`，无需配置 | `~/.codex/hooks.json` 的 PreToolUse（不设 matcher，由脚本自己识别 shell 工具）。**需要在 Codex 交互界面输入 `/hooks` 信任一次**，否则不会运行 |
| Hermes（DeepSeek / Grok / Kimi 等） | `~/.hermes/SOUL.md` 末尾的 Shared Workflow 段，指向 `AGENTS.md` 并说明编码任务以它为准 | `~/.hermes/config.yaml` 的 `skills.external_dirs` | `~/.hermes/config.yaml` 的 `hooks.pre_tool_call`（matcher: terminal，fail_closed）。**需要同意一次**（`--accept-hooks` 或启动时确认），用 `hermes hooks doctor` 检查 |

## 接入新工具的清单

1. **工作思路**：工具能读全局指令文件的，把那个文件链接到 `~/.agents/AGENTS.md`，或在其中写一行导入。只有人设或系统提示入口的，加一行：「开始任何任务前，先读取 `~/.agents/AGENTS.md` 并遵守其中的规则。」
2. **skill**：工具支持 SKILL.md 的，把它的 skill 目录指向 `~/.agents/skills`（支持配置外部目录就配置，不支持就逐个建链接）。不支持的工具靠 AGENTS.md 末尾的 skill 表兜底，模型会自己去读。
3. **harness**：工具支持「执行 shell 前调用外部命令」的 hook，配置为：

   ```
   node ~/.agents/harness/pre-shell.js
   ```

   协议：stdin 传 JSON，命令取自 `tool_input.command` 或 `tool_input.cmd`（字符串或参数数组），也兼容字符串 `tool_input` 或顶层 `command`；工具名不限，文件编辑类工具（apply_patch、write、edit 等）自动跳过。拦截时 exit 2，stdout 输出 `{"decision":"block","reason":…}`。支持的话设为 fail-closed。
4. 接好后让该工具执行 `chmod 777 ./not-here.txt`（文件不存在，命令无害），确认被拦截且信息以 `[careful-guard]` 开头。不要用 `rm -rf` 测试：有些工具（比如 Codex）自己就会拦它，分不清是谁拦的。

**Gemini CLI**（尚未验证）：`~/.gemini/GEMINI.md` 链接到 `AGENTS.md`；skill 和 hook 按所装版本的文档接入。

## 凭据读取授权

AI 通过 shell 命令读取凭据文件（`.env`、`~/.ssh` 私钥、`~/.config/gh`、`~/.codex/auth.json`、`*.pem` 等）默认会被拦截，不受 careful 开关影响。需要让 AI 读取时，**在你自己的终端**运行：

```bash
secret-grant ./.env            # 授权 30 分钟
secret-grant ~/.ssh 10         # 授权整个目录 10 分钟
secret-grant ./.env forever    # 永久授权，直到撤销
secret-grant list              # 查看当前授权
secret-grant revoke all        # 全部撤销
```

授权记录在 `~/.agents/state/secret-grants.json`。AI 运行 `secret-grant`（`list` 除外）或改写这个文件都会被拦截。

几点限制：
- 这是防误读的护栏，不是安全边界：不写出路径的读取方式（例如递归搜索整个目录）拦不住。
- Claude 的 Read 工具另有 `permissions.deny` 规则，授权后也读不了，AI 会改用 shell 命令读取。
- Hermes 的 `read_file` 等文件工具由 Hermes 自带的保护拦截，`secret-grant` 对它们不起作用。
- 请在独立的终端窗口里授权。在 AI 工具的对话框里运行（比如 Claude Code 的 `!` 命令）可能会被守卫当成 AI 的命令拦下。

## 版本管理

`~/.agents` 是一个 git 仓库（分支 `main`）。`state/`（授权记录、守卫开关）只在本机有效，已被 `.gitignore` 排除，不要提交或同步。

```bash
cd ~/.agents && git status          # 看改了什么
cd ~/.agents && git log --oneline   # 看历史
```

- 改完先跑下面的测试，再提交。改坏了用 `git diff` 查看、`git restore <文件>` 还原。
- 改了 `harness/` 下的脚本后，Hermes 需要重新批准：`hermes hooks revoke "<命令>"`，再启动一次 `hermes` 选同意。
- 同步到其他电脑：同样 clone 到 `~/.agents`，再按上面「已接入的工具」重新做链接和配置。那些配置文件在各工具自己的目录里，不在这个仓库中，其中的绝对路径要按新电脑改。
- 记忆：`AGENTS.md` 约定跨项目经验写在 `~/.memory/long-term.md`。这个目录不在本仓库里，没有就忽略，想用就自己建（可以单独做成一个私有仓库）。

## 改动后的检查

```bash
cd ~/.agents/harness/hooks/__tests__ && for f in *.test.js; do node "$f" | tail -1; done
```
