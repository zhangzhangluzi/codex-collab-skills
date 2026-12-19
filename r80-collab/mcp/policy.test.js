// Unresolved promises alone do not keep Node alive. Fail closed on a hung suite.
let suites=0
const watchdog=setTimeout(()=>{console.error('incomplete browser regression suite');process.exit(1)},20000)
function finished(){if(++suites===3)clearTimeout(watchdog)}
const originalRead=r80Driver.read
const assert=require('node:assert/strict')
const {quick,header,locate}=r80Policy
const q={expected:'https://quick.aws.com/sn/account/123/start/chat?conversationId=abc',actual:'https://quick.aws.com/sn/account/123/start/chat?state=sample',account:true,newTab:true,attempted:false,recovered:false,empty:true,dialog:false,s:'连接您的信息和电子邮箱 button "跳过" button "连接"'}
assert(quick(q))
for(const k of ['account','newTab','attempted','recovered','empty','dialog'])assert(!quick({...q,[k]:!q[k]}))
for(const actual of [q.actual.replace('123','124'),q.expected,q.actual+'&conversationId=other',q.actual.replace('.com','.com.example')])assert(!quick({...q,actual}))
for(const s of ['','- status: 已排队\n'+q.s])assert(!quick({...q,s}))
const h=header(1,'Q-current')
assert.deepEqual(locate('- text: '+h,1,['Q-old','Q-current']),['Q-current'])
assert.deepEqual(locate('- text: '+h+'\n- text: '+h,1,['Q-current']),[])
console.log('redirect and recent ID policy passed')

const firstMuse='- paragraph: '+header(2,'M-first-1')
assert(!r80Policy.identified(firstMuse,2,['M-first-1'],[]))
assert(r80Policy.identified(firstMuse+' accountA',2,['M-first-1'],['','','accountA']))
assert(!r80Policy.identified(firstMuse+' accountB',2,['M-first-1'],['','','accountA']))
assert(!r80Policy.identified(firstMuse,2,['M-first-1','M-other-1'],[]))

assert(!r80Policy.blocked('- paragraph: 当前正在处理已排队的数据，停止回答是什么意思？'))
for(const label of ['- button "停止回答"','- status: 正在处理','- dialog "确认"','- alertdialog'])
 assert(r80Policy.blocked(label))

// Read the actual parser, including a newer request in the same transcript.
;(async()=>{
 const id='Q-read-1',h=header(1,id),f=r80Policy.footer(1,id)
 const history=['a','b'].map(n=>'- paragraph: '+header(1,'Q-'+n)).join('\n')
 let answer='7 '+f
 const t={url:async()=>'1',getJsDialog:async()=>null,playwright:{
  domSnapshot:async()=>history+'\nacct\n- paragraph: '+h+' sum 答复末行另起一行写'+f+
   '\n- paragraph: '+answer+'\n- button "复制对话详情"\n- paragraph: '+header(1,'Q-next-1')+'\n- paragraph: 21'}}
 const j={t,id,h,f,body:'sum',expect:'7',i:1,r:{urls:['0','1'],accounts:['','acct'],anchors:[[],['Q-a','Q-b']]}}
 const read=originalRead
 assert.equal(await read(j),'pending')
 r80Driver.used.add(id)
 assert.deepEqual(await read(j),['7','match',0])
 answer='9 '+f
 assert.deepEqual(await read(j),['9','match',0])
 assert.equal(j.mismatch,true)
 answer='7'
 assert.equal(await read(j),'stable')
 j.time-=610000
 assert.equal((await read(j))[1],'absent')
 console.log('Read-only recovery, status controls and receipt boundaries passed')
})().then(finished).catch(e=>{console.error(e);process.exitCode=1})

const A=r80Series,P=r80Policy
const pause=()=>{let release;const wait=new Promise(r=>release=r);return {wait,release}}
let seq=0
function sample(){
 const run='r'+(++seq),controls=[{},{},{}],click=[0,0,0],fills=[0,0,0]
 const ids=[...'GQM'].map(c=>c+'-'+run+'-1')
 const plan={version:'0.9.1',dependencies:{},run,urls:['0','1','2'],
  anchors:[...'GQM'].map(c=>[c+'-a',c+'-b']),steps:[[ids,['sum','min','max'],['7','8','9']]]}
 const tabs=controls.map((c,i)=>{
  const history=plan.anchors[i].map(n=>'- paragraph: '+P.header(i,n)).join('\n')
  const box={evaluate:async()=>c.draft||'',fill:async d=>{
   fills[i]++;if(c.fill)await c.fill.wait;c.draft=d
  }}
  const b={isEnabled:async()=>!c.disabled,click:async()=>{
   click[i]++;if(c.click)await c.click.wait;c.draft=''
   if(c.lost)throw Error('unknown')
  }}
  return {id:i,url:async()=>String(i),getJsDialog:async()=>null,
   goto:async()=>{if(c.nav)await c.nav.wait},
   playwright:{domSnapshot:async()=>{
    if(c.snapshot)await c.snapshot.wait
    return history+'\n当前模式为“Neon” acct\n'+(c.notice||'')+'\n'+(c.draft?'- textbox '+c.draft.split('\n')[0]+(i===2?'\n- button "'+c.draft.split('\n')[0]:''):'')
   },getByRole:r=>r==='textbox'?box:b}}
 })
 return {run,ids,plan,tabs,controls,click,fills,
  open:(auto=false)=>A.run(plan,['acct','acct'],auto?undefined:tabs,{budget:45,nav:45}),
  ticket:(state,allowed=state.drafted)=>({version:'0.9.1',op:'commit',ids:allowed,session:state.session,run,
   generations:Object.fromEntries(allowed.map(i=>[i,'gen'])),expires:Math.floor(Date.now()/1000)+30})}
}
let cua
;(async()=>{
 for(const line of ['- alert: 今日额度已用尽，明天恢复','- status: Usage limit reached',
  '- dialog "额度不足"','- dialog\n  - paragraph: You have reached your daily limit',
  '- alert: quota exceeded','- banner: 已达到消息上限'])
  assert.equal(P.notice(line)?.issue,'quota_exhausted',line)
 for(const line of ['- paragraph: 我的额度不足怎么办？','- textbox "quota exceeded"','- status: 未达到使用上限',
  '- text: Usage limit reached','- button "开始发送"'])assert.equal(P.notice(line),null)
 assert.equal(P.notice('- alert: Too many requests. Try again in 5 minutes',100000).retry_at,400)
 assert.equal(P.notice('- status: 429').issue,'rate_limited')
 assert.equal(P.notice('- alert: 服务暂时不可用').issue,'service_unavailable')
 assert.equal(P.notice('- alert: Usage limit reached. Resets tomorrow at 10:30').reset_hint,'tomorrow at 10:30')
 for(let i=0;i<3;i++){
  const x=sample(),bad=x.ids[i],c=x.controls[i]
  c.notice='- alert: 今日额度已用尽，明天恢复'
  const pre=await x.open()
  assert.equal(pre.sites[bad].state,'quota_exhausted')
  assert.equal(pre.ready.length,2)
  const draft=await A.draft(x.run,pre.ready)
  const ok=x.ticket(draft)
  assert.equal(await A.dispatch({...ok,op:'prepare'}),'invalid_commit')
  assert.equal(await A.dispatch({...ok,session:'other'}),'invalid_commit')
  assert.equal(await A.dispatch({...ok,expires:1}),'invalid_commit')
  await Promise.all([A.dispatch(ok),A.dispatch(ok)])
  assert.deepEqual(x.click,[0,1,2].map(k=>k===i?0:1))
  await A.dispatch(ok)
  c.notice=''
  const again=await A.resume(x.run,[bad])
  assert.deepEqual(again.ready,[bad])
  assert.equal(again.observations[0].issue,'clear')
  const own=await A.draft(x.run,[bad])
  await A.dispatch(x.ticket(own))
  c.notice='- status: Usage limit reached'
  const post=await A.resume(x.run,[bad])
  assert.equal(post.sites[bad].state,'quota_exhausted')
  assert(post.sites[bad].possibly_sent)
  await A.dispatch(x.ticket(own))
  assert.deepEqual(x.click,[1,1,1])
  A.stop(x.run)
 }
 console.log('Quota, cooldown, service errors, post-click uncertainty and no replay passed')
 for(const line of ['- status: 429 insufficient_quota','- alert: 429 Weekly limit reached',
  '- button "限额已用尽"','- status: You have used up your daily quota. Quota exceeded'])
  assert.equal(P.notice(line)?.issue,'quota_exhausted',line)
 const missing=sample()
 const isolated=await A.run(missing.plan,['acct',''],missing.tabs)
 assert.equal(isolated.sites[missing.ids[1]].state,'verify_identity')
 assert.deepEqual(isolated.ready,[missing.ids[0],missing.ids[2]])
 A.stop(missing.run)
 const identity=sample()
 const changed=await A.run(identity.plan,['acct','acct','wrong-account'],identity.tabs)
 assert.equal(changed.sites[identity.ids[2]].state,'verify_identity')
 assert.deepEqual(changed.ready,identity.ids.slice(0,2))
 A.stop(identity.run)
 const altered=sample()
 await altered.open()
 const authorized=altered.ticket(await A.draft(altered.run,altered.ids))
 altered.controls[0].draft+=' '
 altered.controls[1].notice='- paragraph: '+P.header(1,altered.ids[1])
 await A.dispatch(authorized)
 assert.deepEqual(altered.click,[0,0,1])
 A.stop(altered.run)
 const linger=sample()
 linger.controls[1].snapshot={wait:new Promise(()=>{})}
 const fast=await A.run(linger.plan,['acct','acct'],linger.tabs,{nav:600})
 assert.deepEqual(fast.checking,[linger.ids[1]])
 assert.equal(fast.ready.length,2)
 const healthy=await A.draft(linger.run,fast.ready)
 assert.deepEqual(healthy.request.ids,fast.ready)
 const focused=await A.draft(linger.run,[linger.ids[0]])
 assert.deepEqual(focused.request.ids,[linger.ids[0]])
 assert.deepEqual(Object.keys(focused.request.targets),focused.request.ids)
 assert.deepEqual(Object.keys(focused.request.bodies),focused.request.ids)
 const pending=sample(),stalled=pause()
 pending.controls[1].fill=stalled
 await A.run(pending.plan,['acct','acct'],pending.tabs,{budget:500})
 const firstDraft=A.draft(pending.run,[pending.ids[1]])
 const otherDraft=await A.draft(pending.run,pending.ids)
 assert.equal(otherDraft.skipped[pending.ids[1]],'draft_in_progress')
 assert.deepEqual(otherDraft.request.ids,[pending.ids[0],pending.ids[2]])
 stalled.release();await firstDraft
 assert.deepEqual(pending.fills,[1,1,1])
 A.stop(pending.run)
 const swap=sample(),lost=pause()
 let n=0
 cua={createBrowserTab:async()=>{const i=n++;if(i===1)await lost.wait;return swap.tabs[i]}}
 await swap.open(true)
 const id=swap.ids[1]
 assert.equal(A.status(swap.run).sites[id].state,'page_timeout')
 assert.equal((await A.reconnect(swap.run,id,swap.tabs[0])).sites[id].state,'wrong_url')
 assert.equal((await A.reconnect(swap.run,id,swap.tabs[1])).sites[id].state,'ready')
 lost.release()
 assert.deepEqual(swap.fills,[0,0,0])
 assert.deepEqual(swap.click,[0,0,0])
 A.stop(swap.run)
 const race=sample()
 await race.open()
 const commit=race.ticket(await A.draft(race.run,[race.ids[0]]))
 const delayed=pause()
 race.controls[0].snapshot=delayed
 const busy=A.resume(race.run,[race.ids[0]])
 const seen=await A.dispatch(commit)
 assert(seen.sites[race.ids[0]].possibly_sent)
 delayed.release();await busy
 assert.deepEqual((await A.dispatch(commit)).drafted,[])
 assert.deepEqual(race.click,[0,0,0])
 A.stop(race.run)
 const slow=sample(),frozen=pause()
 slow.controls[0].fill=frozen
 await slow.open()
 await A.draft(slow.run,[slow.ids[0]])
 await A.draft(slow.run,[slow.ids[0]])
 assert.equal(slow.fills[0],1)
 frozen.release()
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal((await A.resume(slow.run,[slow.ids[0]])).sites[slow.ids[0]].state,'existing_draft')
 A.stop(slow.run)
 const old=r80Driver.read
 r80Driver.read=async j=>[j.expect,'match',0]
 for(const point of ['create','nav','snapshot','fill','sendcheck','click','read']){
  for(let i=0;i<3;i++){
   const x=sample(),bad=x.ids[i],c=x.controls[i],hang=pause()
   if(point==='create'||point==='nav'){
    let idx=0
    cua={createBrowserTab:async()=>{const n=idx++;if(n===i&&point==='create')await hang.wait;return x.tabs[n]}}
    if(point==='nav')c.nav=hang
   }
   if(point==='snapshot')c.snapshot=hang
   const pre=await x.open(point==='create'||point==='nav')
   if(point==='fill')c.fill=hang
   const draft=await A.draft(x.run,pre.ready)
   if(point==='sendcheck')c.snapshot=hang
   if(point==='click')c.click=hang
   const send=await A.dispatch(x.ticket(draft))
   if(point==='read')r80Driver.read=async j=>{if(j.i===i)await hang.wait;return [j.expect,'match',0]}
   const done=await A.resume(x.run,x.ids.filter(id=>send.sites[id].clicked&&(point!=='click'||id!==bad)))
   assert.equal(Object.keys(done.receipts).length,2,point)
   assert.equal(done.sites[bad].state,'page_timeout',point)
   const before=x.click.slice()
   hang.release()
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(x.click,before)
   assert.equal(x.click[i],['click','read'].includes(point)?1:0)
   A.stop(x.run)
   r80Driver.read=async j=>[j.expect,'match',0]
  }
 }
 console.log('Bounded create/navigation/snapshot/fill/preclick/click/read in all three positions passed')
 const x=sample(),q=x.ids[1],c=x.controls[1],hang=pause()
 c.snapshot=hang
 const first=x.open()
 await new Promise(r=>setImmediate(r))
 assert.equal(A.status(x.run).ready.length,2)
 const ready=A.status(x.run).ready
 const partial=await A.draft(x.run,ready)
 await A.dispatch(x.ticket(partial))
 assert.equal(Object.keys((await A.resume(x.run,ready)).receipts).length,2)
 A.stop(x.run)
 hang.release()
 await first
 assert.deepEqual(x.click,[1,0,1])
 const d=sample()
 d.controls[1].disabled=true
 d.controls[2].draft='other user draft'
 const pre=await d.open()
 const a=await A.draft(d.run,pre.ready)
 assert.equal(a.sites[d.ids[1]].state,'button_disabled')
 assert.equal(pre.sites[d.ids[2]].state,'existing_draft')
 d.controls[1].disabled=false
 const restored=await A.resume(d.run)
 assert.equal(restored.drafted.length,2)
 d.controls[0].lost=true
 await A.dispatch(d.ticket(restored))
 await A.dispatch(d.ticket(restored))
 assert.deepEqual(d.click,[1,1,0])
 assert.deepEqual(d.fills,[1,1,0])
 const stop=sample()
 await stop.open()
 const ticket=stop.ticket(await A.draft(stop.run,stop.ids))
 const block=pause()
 stop.controls.forEach(c=>c.snapshot=block)
 const sending=A.dispatch(ticket)
 A.stop(stop.run);block.release()
 await sending
 assert.deepEqual(stop.click,[0,0,0])
 const partialRead=sample(),hold=pause()
 await A.run(partialRead.plan,['acct','acct'],partialRead.tabs,{budget:450})
 await A.dispatch(partialRead.ticket(await A.draft(partialRead.run,partialRead.ids)))
 r80Driver.read=async j=>{if(j.i===1)await hold.wait;return [j.expect,'match',0]}
 const result=await A.resume(partialRead.run)
 assert.deepEqual(result.checking,[partialRead.ids[1]])
 assert.equal(Object.keys(result.receipts).length,2)
 A.stop(partialRead.run);hold.release()
 assert.deepEqual(partialRead.click,[1,1,1])
 assert.deepEqual(A.status(linger.run).checking,[])
 assert.equal(A.status(linger.run).sites[linger.ids[1]].state,'page_timeout')
 A.stop(linger.run)
 r80Driver.read=old
 console.log('First progress, no leaked IDs, stalled fill, reconnect, and commit race passed')
 console.log('Progress, owned draft recovery, stop, late wakeup and duplicate suppression passed')
})().then(finished).catch(e=>{console.error(e);process.exitCode=1})

// Anonymous terminal controls observed on live first-use pages.
;(async()=>{
 for(const i of [0,2]){
  const id='GQM'[i]+'-terminal-1',h=header(i,id),f=P.footer(i,id),body='sum'
  const prior=header(i,'prior')
  const prompt='- paragraph: '+h+' sum 答复末行另起一行写'+f
  const answer=i===0?'- heading "Gemini 说" [level=6]\n- paragraph: 43 '+f+'\n- button "答得好":\n- button "重做":\n- button "复制":':
   '- button "更多选项":\n- button "复制回复":\n- paragraph: "71"\n- button "留下心情":\n- button "回复":\n- button "更多选项":'
  const transcript=['acct 当前模式为“Neon”','- paragraph: '+prior,'- heading "你说 '+h+' sum 答复末行另起一行写'+f+'"',prompt,answer,'- textbox'].join('\n')
  const t={url:async()=>'test',getJsDialog:async()=>null,playwright:{domSnapshot:async()=>transcript}}
  const j={id,h,f,i,body,t,expect:i===0?'43':'71',r:{urls:Array(3).fill('test'),accounts:Array(3).fill('acct'),anchors:Array(3).fill(['prior'])}}
  r80Driver.used.add(id)
  if(i===0)assert.deepEqual(await originalRead(j),['43','match',0])
  else{
   assert.equal(await originalRead(j),'stable')
   j.time-=3000
   assert.deepEqual((await originalRead(j)).slice(0,2),['71','absent'])
  }
 }
 for(const s of ['- button "【Muse 协作 x】 Usage limit reached"','- paragraph: 额度不足','- generic: 周限额重置时间：12月23日','- status: 已使用 7%'])assert.equal(P.notice(s),null)
 console.log('Current Gemini and Muse terminal layouts and quota false positives passed')
})().then(finished).catch(e=>{console.error(e);process.exitCode=1})
