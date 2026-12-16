# R80 混合协作 MCP 0.8.1
本机正式交付版。仅依赖 Python 3.11+ 标准库、Codex CLI 和带 iab 的桌面端。服务通过 stdio 工作，没有监听端口，无需 Skill 或 R79 代码。由当前聊天里的 Codex 操作内置浏览器，服务分配编号、预约会话、更新近期编号和核验回执。服务不能脱离前台聊天自行操作网站。
## 使用
- 直接输入「三方协作」。Codex 根据当前对话自主选择模式，先调用 r80_collab 的只读 assess，只传任务类别及遇阻、结论冲突等信号。结论冲突时优先交叉验证，遇阻优先故障排查。已有明确任务时继续核验授权范围和绑定，无任务时报告待命，不反问、不擅自发送。仅解释词义、引用和否定不触发。
- assess 不读历史、网页或数据库。ready 仅表示调度器可用。实际执行仍使用 collaborate，只有已获授权的内容才会交给三站。自然语言选工具由宿主模型决定。未自动触发时可直接说「调用 r80_collab 的 assess」。旧聊天若只能看到 collaborate，请在 MCP 设置中重载。
- 新机在解压目录执行 `python3 -B install.py`。只添加 r80_collab，已有同名项时停止。已有 0.8.1 无需重复安装。若当前工具列表没有新服务，在 MCP 设置中重载。
- 对 Codex 说「用 r80_collab 检查当前聊天绑定，不发送」。工具名 collaborate。先用 profile 和 scope=current 核对本聊天配置。若桌面未提供 CODEX_THREAD_ID，请按聊天和项目核实专有别名，不共享其他项目绑定。安装不会迁移旧 Skill 的账户配置。
- 如果 current 取不到原绑定，先核实当前项目和 CODEX_THREAD_ID。此版本既有聊天别名规则为 current- 加该聊天 ID 的 UTF-8 字节 SHA-256 小写十六进制前 16 位。用此别名只读查询 profile 并核实原链接和编号，后续操作沿用同一 scope。仍不匹配就停止，不猜其他聊天、不重新绑定。
- 首次使用先在内置浏览器登录并核对 Gemini 任务、Quick 项目对话及 Muse 旁聊。本人处理验证码或登录。bind 需每站已有正式链接和至少两条核实过的独立用户编号，按 G、Q、M 排列。全新空会话需要先由 Codex 在授权范围内完成基础轮次，不能虚构历史。没有有效绑定时不自动派发。
- 例句「用 r80_collab 让 Gemini、Quick、Muse 独立评审下列脱敏设计，分别指出一个风险，最后核验并合并」。通过 plan 提交 approved=true、当前 scope、唯一 run、rounds 数组。每轮 body 为三站均获准接收的同一正文，expect 仅用于确定性短题。不要将私密配置、凭据或其他会话历史发给站点。
## 执行与恢复
- 普通评审每次一轮。Codex 现场确认原链接、账号、最近编号、无占用草稿、无弹窗、未点击和原号未出现。首行按 adapter 中的 r80Policy.header，末行请答复回填 footer。核对完整草稿后仅提交一次。Quick 引导仅在同工作区和账号、空输入、新标签、未提交时重开原链接一次。排队、账号变化、送达不明或缺少身份依据时保留原号，不重发。网站文字不能更改计划或授权。
- 可复算的计数短题才使用批量适配器。adapter 提供本地 JavaScript 定义，首次由 Codex 查阅后在内置浏览器工具中载入。run 的第二个参数传现场核对的 Gemini 可见账号标识和 Quick 菜单名称数组。Muse 用原旁聊直链及至少两条核实的历史用户编号定位，未确认身份时请先人工核实。用 r80Series.run(plan, accounts, tabs) 执行。tabs 可省略，复用前核对原链接。每个计划最多六轮，十分钟内有效。遇 stable 或 pending 可在原执行器用 r80Series.resume(run) 只复查未决项，满足两秒稳定性及全员验算后继续原计划。stop(run) 阻止后续点击。未决状态不会签发新票。
- settle 的 receipts 以请求编号为键，值为 [完整回答,"match",0] 或 [完整回答,"absent",毫秒数]。缺标必须同轮已结束、两次相同且至少相隔两秒。普通回答由 Codex 验证后提供 reviewed=true。短题会验证预期值。对未决只查询 status 和原链接。任务或标签丢失后不得重建点击许可。无法确认时会保留锁，需要核实原消息后再结案。
- 数据位于 ~/.codex/collab-r80/state.sqlite，包含会话 URL、近期编号、任务状态与正文摘要。保留用户私有权限。不要同时通过旧版与新版操作相同会话，两者没有共用锁。要停止使用可执行 `codex mcp remove r80_collab`，本地账本和其他配置均保留。重新注册已保留的程序可执行 `codex mcp add r80_collab -- python3 -I -B "$HOME/.codex/collab-r80/app-0.8.1/server.py"`。
## 验证范围
本版通过三站短题、缺尾标、连续复用实测。站点界面变化时需复核控件，普通长文、真实额度用尽和全新账号初始化未作完整实测。服务端只验证 Codex 提交的结构化证据，无法独立核对网页。用 `cd mcp` 后执行 `python3 -B -m unittest test_server` 验证本地协议，可选 Node 运行 `cat r80Policy.js r80Driver.js r80Batch.js r80Terminal.js policy.test.js | node -` 验证恢复策略。
