const r80Policy = (()=>{
 const names=['Gemini 网页','Quick ','Muse '],prefix='GQM'
 const header=(i,id)=>`【${names[i]}协作 ${id}】`,footer=(i,id)=>`【${names[i]}完成 ${id}】`
 // Only controls and live status regions describe delivery state.
 const blocked=s=>s.split('\n').some(line=>
   /^\s*- (?:alert)?dialog\b/.test(line) ||
   /^\s*- (?:button|status|alert|progressbar)(?:[:\s]+)"?(?:从队列中移除|已排队|停止回答|停止生成|正在输入|正在处理)/.test(line))
 // Only platform-owned status surfaces. Never infer a limit from conversation text.
 function notice(s,now=Date.now()){
  const lines=s.split('\n')
  for(let n=0;n<lines.length;n++){
   const match=lines[n].match(/^(\s*)- (alertdialog|dialog|alert|status|banner|progressbar|button)(?:\s|:|$)(.*)/)
   if(!match)continue
   let text=match[3]
   if(match[2]==='button'&&!/^\s*"?(?:额度不足|(?:额度|限额|配额|次数)已(?:耗尽|用完|用尽)|out of credits|quota exceeded|usage limit reached)/i.test(text))continue
   if(/dialog|alert|status|banner/.test(match[2])){
    for(let k=n+1;k<lines.length&&k<n+12;k++){
     if(lines[k].trim()&&lines[k].search(/\S/)<=match[1].length)break
     if(!/textbox|heading "你说/.test(lines[k]))text+=' '+lines[k].trim()
    }
   }
   if(/(?:not (?:reached|exceeded)|未(?:达到|超出|用完|耗尽|用尽)|没有达到|尚有剩余|如何处理|怎么处理|怎么办|what (?:is|does) )/i.test(text))continue
   let issue
   if(/(?:quota[_ -]exceeded|insufficient[_ -]quota|billing[_ -]hard[_ -]limit|(?:额度|配额|限额|用量|次数|余额|点数).{0,8}(?:不足|已用尽|已耗尽|用完)|(?:usage|daily|weekly|monthly) limit (?:reached|exceeded))/i.test(text))issue='quota_exhausted'
   else if(/\b429\b|rate[- _]limit|too many requests|throttl|请求过多|请求频繁|操作过于频繁|请求过于频繁|限流|速率限制/i.test(text))issue='rate_limited'
   else if(/credits? (?:exhausted|depleted)|(?:no|insufficient) credits|not enough credits|(?:限额|配额|额度|用量|次数).{0,8}(?:耗尽|已用完|已达|已超|不足)|quota (?:has been )?(?:exceeded|exhausted|reached|depleted)|out of (?:messages|credits)|insufficient (?:balance|credits|quota)|(?:usage|daily|weekly|message|monthly|conversation|request|free(?: plan)?) (?:\w+ )?limit (?:has been )?(?:reached|exceeded)|(?:reached|hit|exceeded).{0,40}(?:limit|quota)|no (?:more )?(?:messages|credits) (?:remaining|left)|(?:额度|配额|用量|次数|余额|点数).{0,10}(?:不足|已用尽|已耗尽|用完|超出|已达上限|已满)|(?:已达|达到|超出|超过).{0,16}(?:上限|限额|配额|额度|用量限制|使用限制)/i.test(text))issue='quota_exhausted'
   else if(/service (?:temporarily )?unavailable|temporarily unavailable|at capacity|overloaded|something went wrong|\b50[0234]\b|服务.{0,6}(?:不可用|繁忙|异常)|系统繁忙|暂时无法使用|出了点问题/i.test(text))issue='service_unavailable'
   if(!issue)continue
   const rel=text.match(/(?:in\s+|after\s+|请等待|请在|等待|再过|(?=\d{1,5}\s*(?:分钟|小时|秒)后))(\d{1,5})\s*(minutes?|mins?|hours?|hrs?|seconds?|secs?|分钟|小时|秒)(?:后)?/i)
   const absolute=text.match(/(?:今天|明天|今日|次日|tomorrow(?: at)?|today(?: at)?|(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}))?\s*\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM|UTC(?:[+-]\d{1,2})?|GMT))?/i)
   const hint=(rel||absolute||text.match(/明天|次日|tomorrow/i))?.[0].trim()
   let retry
   if(rel)retry=Math.ceil(now/1000)+Number(rel[1])*(/^(h|小时)/i.test(rel[2])?3600:/^(m|分钟)/i.test(rel[2])?60:1)
   if(!retry&&absolute){
    const iso=text.match(/\b\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d)?(?:Z|[+-]\d\d:\d\d)\b/)
    if(iso&&Number.isFinite(Date.parse(iso[0])))retry=Math.floor(Date.parse(iso[0])/1000)
    if(!iso){
     const local=text.match(/(今天|明天|今日|次日|tomorrow(?: at)?|today(?: at)?)\s*(\d{1,2}):(\d{2})\s*(AM|PM)?/i)
     if(local&&!/\b(?:UTC|GMT|[A-Z]{2,4}T)\b/.test(text)&&+local[2]<24&&+local[3]<60){
      const dt=new Date(now)
      if(/明天|次日|tomorrow/i.test(local[1]))dt.setDate(dt.getDate()+1)
      dt.setHours(local[4]?Number(local[2])%12+(/^pm$/i.test(local[4])?12:0):Number(local[2]),+local[3],0,0)
      retry=Math.floor(dt.getTime()/1000)
     }
    }
   }
   return {issue,...(hint?{reset_hint:hint.replaceAll('/','-')}:{}),...(retry?{retry_at:retry}:{})}
  }
  return null
 }
 const hits=(s,h)=>s.split('\n').filter(l=>l.includes(h)&&!/(heading|button|textbox) /.test(l)&&/paragraph: |text: /.test(l)).length
 const locate=(s,i,ids)=>ids.filter(id=>hits(s,header(i,id))===1)
 function identified(s,i,ids,accounts){
  if(!ids.length)return false
  const account=accounts[i]
  const visible=typeof account==='string'&&!!account.trim()&&s.includes(account)
  if((i!==2||ids.length===1||account)&&!visible)return false
  return locate(s,i,ids).length>=Math.min(2,ids.length)
 }
 function quick(v){
  const a=new URL(v.actual),b=new URL(v.expected)
  return b.origin==='https://quick.aws.com'&&/^\/sn\/account\/\d+\/start\/chat$/.test(b.pathname)&&!!b.searchParams.get('conversationId')&&a.origin===b.origin&&a.pathname===b.pathname&&a.searchParams.has('state')&&[...a.searchParams.keys()].every(k=>k==='state')&&!a.hash&&!a.username&&!a.password&&v.account===true&&v.newTab===true&&v.attempted===false&&v.recovered===false&&v.empty===true&&v.dialog===false&&!blocked(v.s)&&v.s.includes('连接您的信息和电子邮箱')&&v.s.includes('button "跳过"')&&v.s.includes('button "连接"')
 }
 return {notice,header,footer,blocked,hits,locate,identified,quick,prefix}
})()
