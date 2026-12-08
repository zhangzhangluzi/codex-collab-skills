# Codex 协作技能

`gemini-collab` 和 `quick-collab` 让 Codex 通过内置浏览器发出协作请求，按原编号读回同一轮答复，并核验结果。可以单独安装任意一个技能。

| 技能 | 用途 |
| --- | --- |
| [gemini-collab](gemini-collab/SKILL.md) | 优先使用 Gemini 网页任务模式。额度用尽时按原轮状态转 Notebook。 |
| [quick-collab](quick-collab/SKILL.md) | 使用 AWS Quick 的已核验会话，按 `conversationId` 和请求编号恢复。 |

## 安装

从 GitHub Releases 下载需要的 ZIP。将其中的 `gemini-collab/` 或 `quick-collab/` 整个目录放到 `~/.codex/skills/`。已有同名技能时可先备份旧目录，再用发行包里的完整目录更新。 [GitHub Releases](https://github.com/zhangzhangluzi/codex-collab-skills/releases)

安装后在 Codex 中按名称调用 `$gemini-collab` 或 `$quick-collab`。两个技能使用 Codex 桌面内置浏览器里的登录会话。Notebook 流程还使用 Python 3.10 或更新版本，以及内置浏览器中支持 `node:sqlite` 的 `cua_repl`。页面定位以简体中文界面验证。

## 会话设置

- Gemini Notebook 首次使用时提供自己的笔记本链接，也可以用本地环境变量 `GEMINI_COLLAB_NOTEBOOK_URL` 指定预设地址。原编号读回使用本机状态库。 [Notebook 操作](gemini-collab/references/固定笔记本操作.md)
- Quick 使用你指定或项目已核验的链接。未绑定时从登录账号的空白对话开始。 [Quick 会话操作](quick-collab/references/项目会话.md)
