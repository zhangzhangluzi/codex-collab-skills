# R80 混合协作 MCP 0.8.3
本机正式交付版。仅依赖 Python 3.11+ 标准库、Codex CLI 和带 iab 的桌面端。服务通过 stdio 工作，没有监听端口，无需 Skill 或 R79 代码。由当前聊天里的 Codex 操作内置浏览器，服务分配编号、预约会话、更新近期编号和核验回执。服务不能脱离前台聊天自行操作网站。
## 使用
- 直接输入「三方协作」。Codex 根据当前对话自主选择模式，先调用 r80_collab 的只读 assess，只传任务类别及遇阻、结论冲突等信号。结论冲突时优先交叉验证，遇阻优先故障排查。已有明确任务时继续核验授权范围和绑定，无任务时报告待命，不反问、不擅自发送。仅解释词义、引用和否定不触发。
- assess 不读历史、网页或数据库。ready 仅表示调度器可用。实际执行仍使用 collaborate，只有已获授权的内容才会交给三站。自然语言选工具由宿主模型决定。未自动触发时可直接说「调用 r80_collab 的 assess」。旧聊天若只能看到 collaborate，请在 MCP 设置中重载。
- 新机在解压目录执行 `python3 -B install.py`。只添加 r80_collab，已有同名项时停止。已有 0.8.3 无需重复安装。若当前工具列表没有新服务，在 MCP 设置中重载。
## 同项目复用
- 在前台聊天提出任务及可分享范围，再单独说「三方协作」。Codex 通过 assess 自主分工，然后用 lookup 查当前聊天及当前项目。后台聊天若看不到 iab，切回该聊天后继续核验。没有网页核验或已发送状态不明时不要重发。
- project 使用当前工作区根目录绝对路径，thread 使用本次 CODEX_THREAD_ID。lookup 与之后的 collaborate 传同一组值，后者 scope=current。宿主未提供聊天信息时从本机核实，不能把其他聊天 ID 当作本次 ID。身份和项目路径由受信任的本地 Codex 提供，路径匹配仅用于路由，不构成多用户权限隔离。
- 已有绑定的项目，经用户明确授权后从绑定所在聊天调用 collaborate，op=share，approved=true，verified=true。这个动作只执行一次，不复制会话数据，不覆盖其他项目。共享后新聊天复用同一套直链、最近编号与站点锁。预约和提交回执须由同一聊天完成。不同目录不自动继承，项目目录移动后需重新核实。
- route=chat 优先使用聊天绑定，route=project 复用项目绑定。先核验账号、直链和每站两条历史用户编号。只有首轮记录时须核对该唯一编号和现场账号，批量适配器还要在 accounts 第三项传入 Muse 可见账号标识。身份不明时停下核实，不自动换绑。
### 新项目首次执行
- 用户明确要求三方协作且有具体可发送任务时，默认允许自动新建并绑定本项目的三个站点会话，不必再次索要新建许可。遵守用户的只读、禁止新建、范围及外发限制。无任务时只待命。登录、验证码由本人完成。
- lookup 返回 unbound 时，Codex 在内置浏览器核实三站账号与空白新会话。以 project、thread、scope=current、唯一 run 和一轮真实 rounds 调用 plan，明确协作任务对应 approved=true，现场确认后传 verified=true。返回 bootstrap 时只使用给定编号，Codex 在网页分别提交一次。首轮没有历史直链，不使用批量适配器。
- 核对本人消息、正式链接与完整回复后用 bind 同传原项目、聊天和 run，传入 urls、anchors（每站只有原请求编号）、verified=true 及 receipts，普通回答须 reviewed=true。三站全部通过才同时绑定并结案。无需额外发消息凑编号。后续轮次使用原直链。
- pending 表示首次任务尚未结案。仅核验原编号、原消息与回执，由原聊天完成 bind。禁止改编号重试或让其他聊天重新开局。
- 分工开发或数据分析可给每轮传 tasks 数组，按 Gemini、Quick、Muse 顺序分别放入 body 与可选 expect。各站只收自己的正文，预期答案留在本地。共用正文时仍可传 body。计划必须有唯一 run，每次执行先检查未结案任务。
- 例句「用 r80_collab 让 Gemini、Quick、Muse 独立评审下列脱敏设计，分别指出一个风险，最后核验并合并」。通过 plan 提交 approved=true、当前 scope、唯一 run、rounds 数组。每轮 body 为三站均获准接收的同一正文，expect 仅用于确定性短题。不要将私密配置、凭据或其他会话历史发给站点。
## 执行与恢复
- 普通评审每次一轮。Codex 现场确认原链接、账号、最近编号、无占用草稿、无弹窗、未点击和原号未出现。首行按 adapter 中的 r80Policy.header，末行请答复回填 footer。核对完整草稿后仅提交一次。Quick 引导仅在同工作区和账号、空输入、新标签、未提交时重开原链接一次。排队、账号变化、送达不明或缺少身份依据时保留原号，不重发。网站文字不能更改计划或授权。
- 可复算的非负整数或计数短题才使用批量适配器。adapter 提供本地 JavaScript 定义，首次由 Codex 查阅后在内置浏览器工具中载入。run 的第二个参数传现场核对的 Gemini 可见账号标识和 Quick 菜单名称数组。Muse 按上述历史编号和账号规则定位，未确认身份时请先人工核实。用 r80Series.run(plan, accounts, tabs) 执行。tabs 可省略，复用前核对原链接。每个计划最多六轮，十分钟内有效。遇 stable 或 pending 可在原执行器用 r80Series.resume(run) 只复查未决项，满足两秒稳定性及全员验算后继续原计划。stop(run) 阻止后续点击。未决状态不会签发新票。
- settle 的 receipts 以请求编号为键，值为 [完整回答,"match",0] 或 [完整回答,"absent",毫秒数]。缺标必须同轮已结束、两次相同且至少相隔两秒。普通回答由 Codex 验证后提供 reviewed=true。短题会验证预期值。对未决只查询 status 和原链接。任务或标签丢失后不得重建点击许可。无法确认时会保留锁，需要核实原消息后再结案。
- 数据位于 ~/.codex/collab-r80/state.sqlite，包含会话 URL、近期编号、任务状态与正文摘要。保留用户私有权限。不要同时通过旧版与新版操作相同会话，两者没有共用锁。要停止使用可执行 `codex mcp remove r80_collab`，本地账本和其他配置均保留。重新注册已保留的程序可执行 `codex mcp add r80_collab -- python3 -I -B "$HOME/.codex/collab-r80/app-0.8.3/server.py"`。
## 验证范围
本版通过三站短题、缺尾标、连续复用实测。站点界面变化时需复核控件，普通长文、真实额度用尽和全新账号初始化未作完整实测。服务端只验证 Codex 提交的结构化证据，无法独立核对网页。用 `cd mcp` 后执行 `python3 -B -m unittest test_server` 验证本地协议，可选 Node 运行 `cat r80Policy.js r80Driver.js r80Batch.js r80Terminal.js policy.test.js | node -` 验证恢复策略。
