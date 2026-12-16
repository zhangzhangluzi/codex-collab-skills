const r80Series = (()=>{
 const pick=(v,i)=>Array.isArray(v)?v[i]:v
 const P=r80Policy,D=r80Driver,active=new Map(),snap=t=>t.playwright.domSnapshot(),box=t=>t.playwright.getByRole('textbox'),button=(t,name)=>t.playwright.getByRole('button',{name,exact:true}),wait=(l,timeout=16000)=>l.waitFor({state:'visible',timeout}).catch(()=>{})
 const value=async t=>(await box(t).evaluate(e=>/^(INPUT|TEXTAREA)$/.test(e.tagName)?e.value:e.innerText)).trim().replace(/\n+/g,'\n')
 async function valid(j,s){let {r,i,id,t}=j;return r.on&&!D.used.has(id)&&Date.now()<r.expires*1000&&await t.url()===r.urls[i]&&(i===2||s.includes(r.accounts[i]))&&(i!==0||s.includes('当前模式为“Neon”'))&&!await t.getJsDialog()&&!P.blocked(s)&&P.locate(s,i,r.anchors[i]).length>=(i===2?2:1)}
 async function send(j){const {r,i,t,id,d,h,f}=j,p=t.playwright,s=await snap(t)
  if(!await valid(j,s)||s.includes(id)||await value(t)!=='')return 'hold'
  await box(t).fill(d,{timeout:4000});const b=button(t,i===1?'发送消息':'发送');await wait(b.and(p.locator('button:enabled')),4500)
  const draft=await snap(t),lines=draft.split('\n').filter(l=>l.includes(h));if(!await valid(j,draft)||await value(t)!==d||lines.length!==(i===2?2:1)||!lines.every(x=>/textbox|button "【Muse 协作|paragraph: 【Gemini 网页协作/.test(x))||!await b.isEnabled()||!r.on||D.used.has(id)||Date.now()>=r.expires*1000)return 'hold'
  D.used.add(id);await b.click({timeout:3000})
  if(i===2)await wait(p.locator('[role="log"] > div:has(p:has-text("'+id+'")) + div p').filter({hasText:/^\d+(?:[,，] ?[是否])?/}).first(),20000)
  else if(i===1)await wait(p.getByText(f,{exact:true}).first(),20000)
  else {await wait(p.getByText(new RegExp('^\\d+(?:[,，] ?[是否])?.*'+id)).first(),26000);await button(t,'停止回答').waitFor({state:'hidden',timeout:11000}).catch(()=>{})}
  return D.read(j)
 }
 async function advance(r){if(!r||r.busy||!r.on)return 'hold';r.busy=true
  try{while(r.n<r.steps.length){const [ids,bodies,expects]=r.steps[r.n]
   if(!r.jobs){r.jobs=ids.map((id,i)=>{let body=pick(bodies,i),expect=pick(expects,i),h=P.header(i,id),f=P.footer(i,id);return {r,i,t:r.ts[i],id,h,f,body,expect,d:h+'\n'+body+'\n答复末行另起一行写'+f}});const visit=async j=>{j.v=await send(j).catch(()=>D.used.has(j.id)?'unknown':'hold')};await visit(r.jobs[2]);await Promise.all(r.jobs.slice(0,2).map(visit))}
   await Promise.all(r.jobs.map(async j=>{if(['pending','stable','unknown'].includes(j.v))j.v=await D.read(j).catch(()=>'pending')}))
   if(!r.jobs.every(j=>Array.isArray(j.v)))return {round:r.n+1,states:r.jobs.map(j=>[j.id,j.v,D.used.has(j.id)])}
   for(const j of r.jobs){r.proof[j.id]=j.v;r.anchors[j.i]=[j.id,...r.anchors[j.i]].slice(0,6)}
   r.jobs=null;r.n++
  }return r.proof}finally{r.busy=false}
 }
 async function run(plan,accounts,tabs){const {run,urls,anchors,expires,steps}=plan
  if(!/^[A-Za-z0-9_-]+$/.test(run)||active.has(run)||!Number.isSafeInteger(expires)||expires*1000<=Date.now()||!accounts[0]||!accounts[1]||!steps.length||steps.length>6||steps.some(([ids,b,e],n)=>ids.length!==3||[b,e].some(v=>Array.isArray(v)&&v.length!==3)||[0,1,2].some(i=>typeof pick(b,i)!=='string'||pick(b,i).includes('\n')||!/^\d+(?:,[是否])?$/.test(pick(e,i)))||ids.some((id,i)=>id!==P.prefix[i]+'-'+run+'-'+(n+1)||D.used.has(id))))return 'hold'
  const r={run,urls,anchors:anchors.map(a=>[...a]),steps,expires,accounts,n:0,proof:{},on:true};active.set(run,r)
  r.ts=tabs||await Promise.all(urls.map(async(u,i)=>{const t=await cua.createBrowserTab('iab','about:blank',{visible:false});await t.goto(u);if(i===1){await wait(button(t,accounts[1]));await D.restore(t,u,accounts[1],true,false)}await wait(t.playwright.getByText(new RegExp('协作 ('+anchors[i].join('|')+')】')).first());return t}))
  return advance(r)
 }
 return {run,resume:k=>advance(active.get(k)),stop:k=>{active.get(k).on=false},tabs:k=>active.get(k).ts}
})()
