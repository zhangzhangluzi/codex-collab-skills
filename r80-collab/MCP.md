# R80 协作 MCP 0.9.1
在 Codex 中说「三方协作」触发 assess。没有具体任务时只自检。仅由 Codex 在内置 iab 发送明确授权的内容。MCP 管理本地记录，不能控制网页或撤回点击。账号信息只在页面核验。
## 登记与发送
1. lookup 传 project 为工作区根目录绝对路径，thread 为当前 CODEX_THREAD_ID。collaborate 同传两项和 scope=current。open_runs 仅作提示。recover 可查当前项目未结任务。换聊天接手要先核实来源，带 handoff=true、verified=true。仅用户明确要求共享本人绑定时用 share。
2. 已绑定时检查直链、账号、近期两条本人编号。仅一条时核实唯一编号和账号。Gemini Neon，Quick 用户菜单，Muse 原旁聊。未绑定且已有授权时允许必要的新建。不同任务用独立标签。fresh=true 新开一轮并单独归档，不改变项目共享链接。单站需新会话时用 temporary=true 和该站新地址，不碰原草稿。
3. plan 传 approved=true、verified=true、run、authorization 和 rounds。授权号从首次登记开始固定，恢复必须沿用原号。跨项目同名时使用返回的内部 run。编号接受 1 到 64 位字母、数字、连字符和下划线。相同正文仅提示 similar_runs。普通和首次一轮，已绑定短题最多六轮。每轮传 body 和可选 expect 或按 Gemini、Quick、Muse 顺序传 tasks。独立轮传 depends=[]，依赖轮引用更早轮号，默认顺序。可在单个任务中用 requires=["G-1","M-1"] 仅等待首轮 Gemini 和 Muse 的已复核回执，或传 requires=[] 独立执行。依赖按回执是否已复核判断，决策前还须检查 mismatches。
4. adapter 返回本地 JS。普通和首次任务由 Codex 现场预检、按 r80Policy.header/footer 填写并核对草稿。每种模式都在发送前后用 r80Policy.notice(页面快照) 识别平台提示。不得覆盖他人草稿。仅原执行器可复用自己填入且逐字相同的草稿。
5. prepare 和 commit 同传 run、session、ids、bodies、targets、approved=true、verified=true。session 为执行器标识，两个映射按原编号对应正文和目标页面 URL。commit 另传 prepare 返回的 generations。准备阶段不得点击，有效期 120 秒。计划十分钟后核实原授权再 renew，旧准备失效。只对 commit 新返回的 ids 立即核验后点一次，跳过 skipped。最终许可 30 秒有效，提交成功后不再签发。旧 claim 停用。
6. 看到原消息后 observe，传原 id、issue=seen 和 verified=true。核实终态后逐站 settle。receipts 按编号映射至含 text、footer、interval_ms 的对象。有完整末行用 match 和 0。缺标须来源唯一、无截断、间隔至少 2000 毫秒的两次相同读数，用 absent 和实测间隔。兼容旧三元组。普通与已复核的错误答案加 reviewed=true。received 为已收，passed 不含 mismatches。逐项检查 errors。首轮收齐后 bind 原 run、urls、anchors（各站仅该编号）、verified=true。
## 额度与恢复
- quota_exhausted 表示额度用完，rate_limited 表示请求过频，service_unavailable 表示服务故障。仅识别系统提示，正文讨论、正常用量不算。未知页面布局需要现场核实。
- 逐站 observe 传 run、id、issue、verified=true 和可核实的 reset_hint、retry_at（秒时间戳）。不记录整页或账号。到期后下次操作只读检查，确认恢复后 observe clear。无后台定时任务，不自动重发。未知恢复时间如实标明。已提交的编号始终只读。先交付其他站结果并标明缺席和影响。
- 取消先 r80Series.stop(run)，再 cancel 并传 approved=true。取消先提交时不得点击，最终许可先提交时检查 possibly_sent，保留原号只读核查。取消后可补存迟到证据。数据库写入失败时先停止本地操作，不能声称其他执行器已停。无法可靠记账时不点击。
## 已绑定短题
- r80Series.run(plan,accounts,tabs) 预检，accounts 依次为 Gemini 可见账号标识、Quick 菜单名、仅一条历史时必填的 Muse 可见账号标识。tabs 可省或传三站已核实标签。导航预算 15 秒，单操作 5 秒，点击 3 秒。首次有进度后最多合并 60 毫秒的结果，checking 列出尚在执行的编号。用 r80Series.status(run) 随时查看，先交付已核实的结果。到达时限后不得发起新的填入或点击。已经提交给浏览器的操作仍可能完成。
- r80Series.draft(run,ready) 只填写并核验就绪站点。仅按本次 request 中已逐站核对的编号调 prepare 和 commit，将 commit 结果交给 r80Series.dispatch。r80Series.resume(run,ids) 只读，observations 逐站传 observe。核对后 settle，用 r80Series.next(run,回执结果) 更新依赖，结束后 stop 释放引用。禁止保存或重造许可。单站断开后，核实新标签的地址和账号，用 r80Series.reconnect(run,id,tab) 只读复查。新标签不会继承旧草稿的所有权。
## 安装与回退
需要 macOS、Python 3.11+、Codex CLI、默认的 ~/.codex 目录和带内置浏览器的桌面端。运行离线回归另需 Node.js。
1. 将四个附件放在同一目录。运行 `shasum -a 256 -c SHA256SUMS`，三项均为 OK 后解压 ZIP。
2. 在解压目录中，新安装用 `python3 -B install.py`。已有标准安装用 `python3 -B install.py --upgrade`。升级保留旧版本目录，在私有目录备份现有账本，只改原入口中的程序路径。自定义入口或恢复模式需先人工核对，安装程序不会覆盖。升级前先结束使用旧协议的网页执行，已发或未确认的编号保留原号核查。
3. 完全退出并重新打开桌面端，用 assess 确认 0.9.1 和 sent=false。仅有注册路径无法验证已打开的聊天。旧适配器不得接手未决发送。
4. 如有异常，在当前注册命令的 server.py 后追加 `--recovery` 并重载，仅查账、取消和存回执。恢复正常后移除该参数并重载。不得用旧数据库覆盖防重记录，不退回不认识新协议的旧发送程序。
