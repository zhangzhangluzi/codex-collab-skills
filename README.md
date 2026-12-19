# Codex 三方协作

## R80 MCP 0.9.1
[下载独立 MCP 安装包](https://github.com/zhangzhangluzi/codex-collab-skills/releases/download/mcp-v0.9.1/r80-collab-0.9.1-release.zip) · [安装与使用](r80-collab/MCP.md) · [发布说明及校验文件](https://github.com/zhangzhangluzi/codex-collab-skills/releases/tag/mcp-v0.9.1)
在 Codex 前台聊天中说明任务和可分享的范围，再输入 **三方协作**。已有绑定时复用原会话。未绑定时可根据明确授权新建并绑定三站会话。只查询、没有任务或禁止外发时不会发送。登录和验证码由本人处理。
Gemini、AWS Quick 和 Muse 可以独立返回结果。某站忙碌或额度用完时，先交付其他站的结果。每次发送单独防重，断线后沿用原编号核实，不自动重发。
新安装使用 `python3 -B install.py`。已有标准安装可运行 `python3 -B install.py --upgrade`。安装前核对 [SHA256SUMS](https://github.com/zhangzhangluzi/codex-collab-skills/releases/download/mcp-v0.9.1/SHA256SUMS)，重载桌面端后用 assess 确认版本。
适用于 macOS 上的 Codex 桌面端。MCP 管理计划、编号和回执，Codex 使用内置浏览器操作网页。无需安装下方 Skill。已有 Skill 可保留，避免两套工具同时操作同一会话。
## Codex 协作技能 v1.2.2

用 Codex 内置浏览器与 Gemini、AWS Quick 或 Muse 协作，按原编号找回同一轮答复并核验结果。可以单独调用一项服务，也可以从「三方协作」入口发起联审。

[下载四合一 ZIP](https://github.com/zhangzhangluzi/codex-collab-skills/releases/download/v1.2.2/codex-collab-skills.zip)

| 技能 | 用途 | 下载 |
| --- | --- | --- |
| [gemini-collab](gemini-collab/SKILL.md) | 优先使用 Gemini 网页任务模式。额度用尽时按原轮状态转 Notebook。 | [ZIP](https://github.com/zhangzhangluzi/codex-collab-skills/releases/download/v1.0.0/gemini-collab.zip) |
| [quick-collab](quick-collab/SKILL.md) | 使用 AWS Quick 的已核验会话，按 `conversationId` 和请求编号恢复。 | [ZIP](https://github.com/zhangzhangluzi/codex-collab-skills/releases/download/v1.2.1/quick-collab.zip) |
| [muse-collab](muse-collab/SKILL.md) | 在同一 Muse 旁聊发起协作，也可委托 Muse 直接修改代码、运行测试和操作已授权服务器。旧旁聊失效时可核验后改绑并保留历史。 | [ZIP](https://github.com/zhangzhangluzi/codex-collab-skills/releases/download/v1.2.2/muse-collab.zip) |
| [三方协作](三方协作/SKILL.md) | 一次调用三个原技能，分别提交、按原编号读回，用中文汇总。 | [ZIP](https://github.com/zhangzhangluzi/codex-collab-skills/releases/download/v1.2.0/sanfang-collab.zip) |

## 安装

解压四合一 ZIP，把里面的四个技能目录放到 `~/.codex/skills/`。也可以从上表单独下载安装。更新已有技能时，可以先备份现有目录，再替换为发行包里的完整目录。 [GitHub Releases](https://github.com/zhangzhangluzi/codex-collab-skills/releases)

在 Codex 中用 `$gemini-collab`、`$quick-collab` 或 `$muse-collab` 调用对应技能。三个技能都使用 Codex 桌面内置浏览器中的登录会话，网页定位以简体中文界面验证。Gemini Notebook 另需 Python 3.10 或更新版本，以及内置浏览器中支持 `node:sqlite` 的 `cua_repl`。Muse 用 Python 3 保存本机的旁聊绑定。

要发起三方协作，登录三个服务，再用 `$三方协作` 加上任务和允许共享的材料。一次输入会让 Codex 在同一轮调用三个原技能。

## 会话设置

- Gemini Notebook 首次使用时提供自己的笔记本链接，也可以用本地环境变量 `GEMINI_COLLAB_NOTEBOOK_URL` 指定预设地址。原编号读回使用本机状态库。 [Notebook 操作](gemini-collab/references/固定笔记本操作.md)
- Quick 使用你指定或项目已核验的链接。未绑定时从登录账号的空白对话开始。 [Quick 会话操作](quick-collab/references/项目会话.md)
- Muse 按 Codex 聊天绑定旁聊，后续任务复用同一会话。直接施工时使用 Muse 已授权且实际可达的工作区或服务器连接，并从实际入口核验结果。 [旁聊与审核](muse-collab/references/Muse网页操作.md) · [代码与服务器操作](muse-collab/references/代码与服务器操作.md)
