const r80Policy = (()=>{
 const names=['Gemini 网页','Quick ','Muse '],prefix='GQM'
 const header=(i,id)=>`【${names[i]}协作 ${id}】`,footer=(i,id)=>`【${names[i]}完成 ${id}】`
 const blocked=s=>/^\s*- (alert)?dialog\b/m.test(s)||/从队列中移除|已排队|停止回答|停止生成|正在输入|正在处理/.test(s.slice(-1200))
 const hits=(s,h)=>s.split('\n').filter(l=>l.includes(h)&&!/(heading|button|textbox) /.test(l)&&/paragraph: |text: /.test(l)).length
 const locate=(s,i,ids)=>ids.filter(id=>hits(s,header(i,id))===1)
 function identified(s,i,ids,accounts){
  if(!ids.length)return false
  const account=accounts[i]
  const visible=typeof account==='string'&&!!account.trim()&&s.includes(account)
  if((i!==2||ids.length===1)&&!visible)return false
  return locate(s,i,ids).length>=Math.min(2,ids.length)
 }
 function quick(v){
  const a=new URL(v.actual),b=new URL(v.expected)
  return b.origin==='https://quick.aws.com'&&/^\/sn\/account\/\d+\/start\/chat$/.test(b.pathname)&&!!b.searchParams.get('conversationId')&&a.origin===b.origin&&a.pathname===b.pathname&&a.searchParams.has('state')&&[...a.searchParams.keys()].every(k=>k==='state')&&!a.hash&&!a.username&&!a.password&&v.account===true&&v.newTab===true&&v.attempted===false&&v.recovered===false&&v.empty===true&&v.dialog===false&&!blocked(v.s)&&v.s.includes('连接您的信息和电子邮箱')&&v.s.includes('button "跳过"')&&v.s.includes('button "连接"')
 }
 return {header,footer,blocked,hits,locate,identified,quick,prefix}
})()
