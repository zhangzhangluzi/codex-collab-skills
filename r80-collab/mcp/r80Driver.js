const r80Driver = (()=>{
 const P=r80Policy, used=new Set(), recovered=new Set()
 const snap=t=>t.playwright.domSnapshot(), box=t=>t.playwright.getByRole('textbox'), val=async t=>(await box(t).evaluate(e=>/^(INPUT|TEXTAREA)$/.test(e.tagName)?e.value:e.innerText)).trim().replace(/\n+/g,'\n')
 async function restore(t,url,account,newTab,attempted,guard=()=>{}){
  const s=await snap(t),actual=await t.url();if(actual===url)return false
  if(!P.quick({actual,expected:url,account:s.includes(account),newTab,attempted,recovered:recovered.has(t.id),dialog:!!await t.getJsDialog(),empty:await box(t).count()===1&&await val(t)==='',s}))return false
  guard();recovered.add(t.id);await t.goto(url);return true
 }
 async function check(j,s){const {r,i,t}=j
  return await t.url()===r.urls[i]&&(i!==0||s.includes('当前模式为“Neon”'))&&!await t.getJsDialog()&&!P.blocked(s)&&P.identified(s,i,r.anchors[i],r.accounts)
 }
 async function read(j){const {t,id,h,f,i,body}=j,s=await snap(t)
  if(!used.has(id))return 'pending'
  if(await t.url()!==j.r.urls[i])return 'wrong_url'
  const issue=P.notice(s)
  if(issue)return issue
  if(!await check(j,s)||P.hits(s,h)!==1)return 'pending'
  const lines=s.split('\n')
  const start=lines.findIndex(l=>P.hits(l,h)===1)
  const x=lines.slice(start).join('\n'),end='答复末行另起一行写'+f
  if(!x.includes(end)||!x.slice(0,x.indexOf(end)).includes(body))return 'pending'
  const tail=x.slice(x.indexOf(end)+end.length).split(/- textbox |- button "关闭面板"|\n\s*- heading "你说|【(?:Gemini 网页|Quick |Muse )协作 [GQM]-/)[0]
  if(tail.includes('展开全文'))return 'pending'
  const terminal=[
    tail.includes('已完成')||(/heading "Gemini 说"/.test(tail)&&/button "答得好"/.test(tail)&&/button "复制"/.test(tail)),
    /button "复制对话详情"/.test(tail),
    /paragraph: .*\n(?:\s*- button "(?:留下心情|回复)"[^\n]*\n){0,2}\s*- button "更多选项"/.test(tail)
      &&!lines.some(l=>l.includes('button')&&l.includes(id))
  ]
  if(!terminal[i])return 'pending'
  const text=tail.split('\n').filter(l=>l.includes('paragraph: ')).map(l=>l.split('paragraph: ')[1].replace(/^"(\d+)"$/,'$1')).join(' ').trim(),answer=text.replace(f,'').trim().replace('，',',').replaceAll(' ','')
  if(!answer||(!text.endsWith(f)&&text.includes('完成')))return 'inspect'
  j.mismatch=answer!==j.expect
  if(text.endsWith(f))return [answer,'match',0]
  if(j.last!==text){j.last=text;j.time=Date.now();return 'stable'}
  const dt=Date.now()-j.time;return dt>=2000?[answer,'absent',dt]:'stable'
 }
 return {restore,read,used}
})()
