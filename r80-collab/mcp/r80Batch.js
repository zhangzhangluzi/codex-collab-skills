const r80Series=(()=>{
 const P=r80Policy,D=r80Driver,active=new Map(),fills=new WeakSet()
 const pick=(v,i)=>Array.isArray(v)?v[i]:v
 const box=t=>t.playwright.getByRole('textbox')
 const button=(t,i)=>t.playwright.getByRole('button',{name:i===1?'发送消息':'发送',exact:true})
 const value=async t=>(await box(t).evaluate(e=>/^(INPUT|TEXTAREA)$/.test(e.tagName)?e.value:e.innerText)).replace(/\r\n/g,'\n')
 const createSession=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
 const action=(r,id)=>r.jobs.find(j=>j.id===id)
 const due=j=>!j.notice?.retry_at||j.notice.retry_at*1000<=Date.now()
 function makeJob(r,n,i){
  const [ids,b,e]=r.plan.steps[n],id=ids[i],h=P.header(i,id),f=P.footer(i,id),body=pick(b,i)
  return {r,i,n,id,h,f,body,expect:pick(e,i),d:h+'\n'+body+'\n答复末行另起一行写'+f,
   t:r.ts[i],state:'unexamined',deps:r.plan.dependencies[id]||[]}
 }
 async function inspect(j,guard){
  const {r,i,t,h,f}=j
  if(!t)return 'no_tab'
  if(await t.url()!==r.urls[i])return 'wrong_url'
  const snap=await t.playwright.domSnapshot()
  const notice=P.notice(snap)
  if(notice)return notice
  if(await t.getJsDialog()||P.blocked(snap))return 'page_busy'
  if(i===0&&!snap.includes('当前模式为“Neon”'))return 'wrong_mode'
  if(!P.identified(snap,i,r.anchors[i],r.accounts))return 'verify_identity'
  const text=await value(t)
  guard()
  if(!text)return snap.includes(h)||snap.includes(f)?'check_existing_message':'ready'
  if(!j.owned||text!==j.d)return 'existing_draft'
  const lines=snap.split('\n').filter(x=>x.includes(h))
  if(lines.length!==(i===2?2:1)||!lines.every(x=>/textbox|button "【Muse 协作|paragraph: 【Gemini 网页协作/.test(x)))return 'verify_draft'
  return await button(t,i).isEnabled()?'draft_ready':'button_disabled'
 }
 async function draftOne(j,guard){
  const status=await inspect(j,guard)
  if(status!=='ready')return status
  guard()
  if(D.used.has(j.id)||j.final)return 'read_only'
  // A timed-out host fill may still land. Only the affected tab is unsafe to refill.
  const tab=j.t
  if(fills.has(tab))return 'draft_in_progress'
  fills.add(tab)
  try{await box(tab).fill(j.d,{timeout:3500})}finally{fills.delete(tab)}
  guard()
  j.owned=true
  return inspect(j,guard)
 }
 async function send(j,ticket,guard){
  const status=await inspect(j,guard)
  if(status!=='draft_ready')return status
  const b=button(j.t,j.i)
  guard()
  if(ticket.expires*1000<=Date.now()||D.used.has(j.id))return 'unknown_delivery'
  D.used.add(j.id)
  await b.click({timeout:3000})
  guard()
  return 'pending'
 }
 function snapshot(r,selection){
  const ready=[],drafted=[],sites={},observations=[],receipts={},review=[]
  for(const j of r.jobs){
   const state=j.busy?'checking':j.state
   sites[j.id]={state,clicked:D.used.has(j.id),possibly_sent:!!j.final}
   if(j.notice)observations.push({id:j.id,...j.notice})
   else if(j.clear)observations.push({id:j.id,issue:'clear'})
   if(j.proof){
    const [text,footer,interval_ms]=j.proof
    receipts[j.id]={text,footer,interval_ms}
    if(j.mismatch)review.push(j.id)
   }
   if(!j.final&&!j.proof&&r.on){
    if(state==='ready')ready.push(j.id)
    if(state==='draft_ready')drafted.push(j.id)
   }
  }
  const ids=selection?drafted.filter(id=>selection.includes(id)):drafted
  const checking=r.jobs.filter(j=>r.on&&j.busy).map(j=>j.id)
  const map=fn=>Object.fromEntries(ids.map(id=>[id,fn(action(r,id))]))
  return {run:r.run,session:r.session,ready,drafted,checking,sites,observations,receipts,review,
   request:{run:r.run,session:r.session,ids,bodies:map(j=>j.body),targets:map(j=>r.urls[j.i])}}
 }
 async function execute(j,kind,ticket){
  const r=j.r
  if(!r.on||j.proof)return
  if(kind==='send'){
   if(j.final||!ticket.generations[j.id])return
   // Consume the commit even if the page changed during the MCP round trip.
   j.final=true
   if(j.busy||j.state!=='draft_ready'||!due(j)){
    if(!j.busy)j.state='unknown_delivery'
    return
   }
  }
  if(j.busy||!due(j))return
  if(j.deps.some(id=>!r.accepted.has(id))){j.state='waiting_for_dependency';return}
  const result=await r80Terminal.bounded(j,kind==='open'?r.nav:r.budget,async guard=>{
   if(kind==='open'&&!j.t){
    const t=await cua.createBrowserTab('iab','about:blank',{visible:false})
    guard()
    r.ts[j.i]=j.t=t
    await t.goto(r.urls[j.i])
    guard()
    if(j.i===1&&r.accounts[1]?.trim()&&await t.url()!==r.urls[j.i]){
     guard()
     await D.restore(t,r.urls[j.i],r.accounts[1],true,false,guard)
    }
    guard()
   }
   if(D.used.has(j.id)){
    const copy={...j},v=await D.read(copy)
    guard()
    j.last=copy.last;j.time=copy.time
    return v
   }
   if(kind==='send')return send(j,ticket,guard)
   if(j.final)return 'unknown_delivery'
   if(kind==='draft')return draftOne(j,guard)
   return inspect(j,guard)
  })
  if(!r.on)return
  if(result?.issue){
   j.notice=result;j.state=result.issue;j.clear=false
  }else{
   if(j.notice&&(['ready','draft_ready'].includes(result)||Array.isArray(result))){
    j.clear=true;j.notice=null
   }
   if(Array.isArray(result)){
    j.proof=result;j.state='received';j.mismatch=result[0]!==j.expect
   }else j.state=j.final&&['ready','draft_ready','button_disabled'].includes(result)?'unknown_delivery':result
  }
 }
 async function visit(r,kind,ids,ticket){
  if(!r)return 'unknown_run'
  if(!r.on)return 'stopped'
  if(!Array.isArray(ids))return 'invalid_ids'
  const chosen=r.jobs.filter(j=>ids.includes(j.id))
  const skipped={}
  function launch(j){
   if(kind!=='draft')return execute(j,kind,ticket)
   if(j.busy||r.jobs.some(other=>other.i===j.i&&other.writing)){
    skipped[j.id]='draft_in_progress'
    return Promise.resolve()
   }
   if(chosen.some(other=>other!==j&&other.i===j.i)){
    skipped[j.id]='one_draft_per_tab'
    return Promise.resolve()
   }
   j.writing=true
   return execute(j,kind,ticket).finally(()=>{j.writing=false})
  }
  // Return the first progress snapshot. Each remaining operation keeps its own
  // deadline and stop guard. No callback schedules another draft or dispatch.
  if(chosen.length)await new Promise(resolve=>{
   let remaining=chosen.length,timer
   function settled(){
    if(!--remaining){clearTimeout(timer);resolve()}
    else if(!timer)timer=setTimeout(resolve,60)
   }
   for(const j of chosen)launch(j).catch(()=>{j.state='check_page'}).then(settled)
  })
  return {...snapshot(r,ids),skipped}
 }
 async function reconnect(k,id,tab){
  const r=active.get(k),j=r&&action(r,id)
  if(!j||!tab||j.proof)return 'invalid_target'
  const same=r.jobs.filter(other=>other.i===j.i)
  if(same.some(other=>other.busy||other.writing))return 'checking'
  if(tab!==j.t){
   r.ts[j.i]=tab
   for(const other of same){
    other.t=tab
    other.owned=false
    other.last=other.time=undefined
    if(!other.proof)other.state='unexamined'
   }
  }
  return visit(r,'read',[id])
 }
 async function run(plan,accounts,tabs,options={}){
  const {run,urls,anchors,steps}=plan
  if(active.has(run))return 'already_loaded'
  if(plan.version!=='0.9.1'||!plan.dependencies||urls.length!==3||!Array.isArray(accounts)||
   !steps.length||steps.length>6||steps.some(([ids,b,e],n)=>ids.length!==3||[0,1,2].some(i=>
    typeof pick(b,i)!=='string'||pick(b,i).includes('\n')||!/^\d+(?:,[是否])?$/.test(pick(e,i)))||
    ids.some((id,i)=>id!==P.prefix[i]+'-'+run+'-'+(n+1)||D.used.has(id))))return 'invalid_plan'
  const r={plan,run,accounts,urls,session:createSession(),anchors:anchors.map(x=>[...x]),
    accepted:new Set(),on:true,ts:tabs?[...tabs]:[],budget:Math.min(5000,options.budget||5000),
    nav:Math.min(15000,options.nav||15000)}
  r.jobs=steps.flatMap((_,n)=>[0,1,2].map(i=>makeJob(r,n,i)))
  active.set(run,r)
  return visit(r,'open',steps[0][0])
 }
 function next(k,ack){
  const r=active.get(k)
  if(!r||ack?.run!==k||!ack.sites)return 'invalid_ack'
  if(['cancelled','closed'].includes(ack.state)){
   stop(k)
   return snapshot(r,[])
  }
  for(const j of r.jobs){
   const state=ack.sites[j.id]?.state
   if(['received','seen','possibly_sent'].includes(state))j.final=true
   if(state==='received'&&!r.accepted.has(j.id)){
    r.accepted.add(j.id)
    r.anchors[j.i]=[j.id,...r.anchors[j.i]].slice(0,6)
   }
   j.t=r.ts[j.i]
  }
  return visit(r,'read',r.jobs.filter(j=>!j.proof).map(j=>j.id))
 }
 function dispatch(ticket){
  const r=active.get(ticket?.run)
  if(!r||!r.on)return 'stopped'
  if(ticket.version!=='0.9.1'||ticket.op!=='commit'||ticket.session!==r.session||
    !Array.isArray(ticket.ids)||!ticket.generations||!Number.isSafeInteger(ticket.expires)||
    Date.now()>=ticket.expires*1000)return 'invalid_commit'
  return visit(r,'send',ticket.ids,ticket)
 }
 function stop(k){
  const r=active.get(k)
  if(!r)return
  r.on=false
  for(const j of r.jobs)j.interrupt?.()
  active.delete(k)
 }
 return {run,dispatch,stop,next,reconnect,tabs:k=>active.get(k)?.ts,
  status:k=>active.has(k)?snapshot(active.get(k)):'inactive',
  draft:(k,ids)=>visit(active.get(k),'draft',ids),
  resume:(k,ids)=>visit(active.get(k),'read',ids||active.get(k)?.jobs.map(j=>j.id)||[])}
})()
