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
