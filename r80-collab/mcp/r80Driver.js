const r80Driver = (()=>{
 const P=r80Policy, used=new Set(), recovered=new Set()
 const snap=t=>t.playwright.domSnapshot(), box=t=>t.playwright.getByRole('textbox'), val=async t=>(await box(t).evaluate(e=>/^(INPUT|TEXTAREA)$/.test(e.tagName)?e.value:e.innerText)).trim().replace(/\n+/g,'\n')
 async function restore(t,url,account,newTab,attempted){
  const s=await snap(t),actual=await t.url();if(actual===url)return false
  if(!P.quick({actual,expected:url,account:s.includes(account),newTab,attempted,recovered:recovered.has(t.id),dialog:!!await t.getJsDialog(),empty:await box(t).count()===1&&await val(t)==='',s}))return false
  recovered.add(t.id);await t.goto(url);return true
 }
 async function check(j,s){const {r,i,t}=j
  return await t.url()===r.urls[i]&&(i===2||s.includes(r.accounts[i]))&&(i!==0||s.includes('当前模式为“Neon”'))&&!await t.getJsDialog()&&!P.blocked(s)&&P.locate(s,i,r.anchors[i]).length>=(i===2?2:1)
 }
 async function read(j){const {t,id,h,f,i,body}=j,s=await snap(t)
  if(!used.has(id)||!await check(j,s)||P.hits(s,h)!==1)return 'pending'
  const x=s.slice(s.lastIndexOf(h)),end='答复末行另起一行写'+f
  if(!x.includes(body)||!x.includes(end))return 'pending'
  const tail=x.slice(x.indexOf(end)+end.length).split(/- textbox |- button "关闭面板"|\n\s*- heading "你说/)[0]
  if(!tail.includes(['已完成','复制对话详情','更多选项'][i])||tail.includes('展开全文')||i===2&&(!/paragraph: .*\n\s*- button "更多选项"/.test(tail)||s.split('\n').some(l=>l.includes('button')&&l.includes(id))))return 'pending'
  const text=tail.split('\n').filter(l=>l.includes('paragraph: ')).map(l=>l.split('paragraph: ')[1].replace(/^"(\d+)"$/,'$1')).join(' ').trim(),answer=text.replace(f,'').trim().replace('，',',').replaceAll(' ','')
  if(!answer||answer!==j.expect||(!text.endsWith(f)&&text.includes('完成')))return 'inspect'
  if(text.endsWith(f))return [answer,'match',0]
  if(j.last!==text){j.last=text;j.time=Date.now();return 'stable'}
  const dt=Date.now()-j.time;return dt>=2000?[answer,'absent',dt]:'stable'
 }
 return {restore,read,used}
})()
