// Deadlines apply to each site independently. No browser operation is retried here.
const r80Terminal=(()=>{
 const now=()=>typeof performance==='undefined'?Date.now():performance.now()
 async function bounded(job,ms,work){
  if(job.busy)return 'checking'
  const run=job.r,token={},until=now()+ms
  job.busy=token
  let timer
  const live=()=>run.on&&job.busy===token&&now()<until
  const guard=()=>{if(!live())throw Error('inactive')}
  try{
   const expired=new Promise(resolve=>{
    timer=setTimeout(()=>resolve('page_timeout'),ms)
    job.interrupt=()=>resolve('stopped')
   })
   const task=Promise.resolve().then(()=>{guard();return work(guard)}).then(v=>{guard();return v}).catch(()=>
    !run.on?'stopped':!live()?'page_timeout':r80Driver.used.has(job.id)?'unknown_delivery':'check_page')
   return await Promise.race([task,expired])
  }finally{
   clearTimeout(timer)
   if(job.busy===token){job.busy=null;job.interrupt=null}
  }
 }
 return {bounded}
})()
