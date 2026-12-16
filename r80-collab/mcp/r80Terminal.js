const r80Terminal = (()=>{
 const previous=r80Driver.read
 const observe=async j=>{
  if(j.i===2&&!j.last){
   const p=j.t.playwright
   try{
    const answer=p.locator('[role="log"] > div:has(p:has-text("'+j.id+'")) + div')
    await answer.getByRole('button',{name:'更多选项',exact:true}).waitFor({state:'visible',timeout:12000})
    await p.getByRole('button',{name:'语音输入一条消息',exact:true}).waitFor({state:'visible',timeout:6000})
    await p.getByRole('button',{name:new RegExp(j.id)}).first().waitFor({state:'hidden',timeout:6000})
   }catch{}
  }
  return previous(j)
 }
 r80Driver.read=observe
 return {observe}
})()
