const assert=require('node:assert/strict')
const {quick,header,locate}=r80Policy
const q={expected:'https://quick.aws.com/sn/account/123/start/chat?conversationId=abc',actual:'https://quick.aws.com/sn/account/123/start/chat?state=sample',account:true,newTab:true,attempted:false,recovered:false,empty:true,dialog:false,s:'连接您的信息和电子邮箱 button "跳过" button "连接"'}
assert(quick(q))
for(const k of ['account','newTab','attempted','recovered','empty','dialog'])assert(!quick({...q,[k]:!q[k]}))
for(const actual of [q.actual.replace('123','124'),q.expected,q.actual+'&conversationId=other',q.actual.replace('.com','.com.example')])assert(!quick({...q,actual}))
for(const s of ['','已排队'+q.s])assert(!quick({...q,s}))
const h=header(1,'Q-current')
assert.deepEqual(locate('- text: '+h,1,['Q-old','Q-current']),['Q-current'])
assert.deepEqual(locate('- text: '+h+'\n- text: '+h,1,['Q-current']),[])
console.log('redirect and recent ID policy passed')

// Each provider receives its own draft and must return its own expected value.
;(async()=>{
 const old=r80Driver.read
 const seen=[]
 const tabs=[0,1,2].map(i=>{
  let draft=''
  const history=['a','b'].map(n=>'- paragraph: '+header(i,'GQM'[i]+'-'+n)).join('\n')
  const box={evaluate:async()=>draft,fill:async d=>{draft=d;seen.push([i,d.split('\n')[1]])}}
  const b={and:()=>b,waitFor:async()=>{},isEnabled:async()=>true,click:async()=>{draft=''},first:()=>b,filter:()=>b}
  return {url:async()=>String(i),getJsDialog:async()=>undefined,playwright:{
   domSnapshot:async()=>history+'\n当前模式为“Neon” acct\n'+(draft?'- textbox '+draft.split('\n')[0]+(i===2?'\n- button "'+draft.split('\n')[0]:''):''),
   getByRole:r=>r==='textbox'?box:b,getByText:()=>b,locator:()=>b}}
 })
 r80Driver.read=async j=>[j.expect,'match',0]
 const ids=[...'GQM'].map(c=>c+'-unit-1')
 const plan={run:'unit',urls:['0','1','2'],expires:Math.floor(Date.now()/1000)+30,
   anchors:[...'GQM'].map(c=>[c+'-a',c+'-b']),steps:[[ids,['sum','min','max'],['30','1','13']]]}
 const out=await r80Series.run(plan,['acct','acct'],tabs)
 assert.deepEqual(seen.sort(),[[0,'sum'],[1,'min'],[2,'max']])
 assert.deepEqual(ids.map(id=>out[id][0]),['30','1','13'])
 assert.equal(await r80Series.run(plan,['acct','acct'],tabs),'hold')
 r80Driver.read=old
 console.log('per-site drafts, expectations and duplicate suppression passed')
})().catch(e=>{console.error(e);process.exitCode=1})

const firstMuse='- paragraph: '+header(2,'M-first-1')
assert(!r80Policy.identified(firstMuse,2,['M-first-1'],[]))
assert(r80Policy.identified(firstMuse+' accountA',2,['M-first-1'],['','','accountA']))
assert(!r80Policy.identified(firstMuse+' accountB',2,['M-first-1'],['','','accountA']))
assert(!r80Policy.identified(firstMuse,2,['M-first-1','M-other-1'],[]))
