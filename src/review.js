const ui=id=>document.getElementById(id)
const viewId=crypto.randomUUID()
let token=location.hash.slice(1)||sessionStorage.getItem('review')||''
if(location.hash){sessionStorage.setItem('review',token);history.replaceState(null,'',location.pathname)}
let calls=0,mode='current',generation=0
window.addEventListener('hashchange',()=>{
  if(!location.hash)return
  token=location.hash.slice(1)
  sessionStorage.setItem('review',token);history.replaceState(null,'',location.pathname)
  ui('receipt').textContent='等待首次读取';calls=0;refresh()
})
async function latest(){
  const r=await fetch('/snapshot',{headers:{'X-Review':token},cache:'no-store',signal:AbortSignal.timeout(4000)})
  const d=await r.json()
  if(!r.ok)throw Error(d.error)
  d.meta.readerPageId=viewId
  return d
}
async function refresh(){
  const n=++generation
  try{
    const d=await latest()
    if(n!==generation)return
    ui('title').textContent=d.title
    ui('meta').textContent='工程 '+d.meta.projectId.slice(0,8)+' · 版本 '+d.meta.revision+' · 播放头 '+d.frame+'f · '+(d.meta.dirty?'等待保存':'已保存')
    ui('preview').textContent=directText(d,mode)
    ui('copy').disabled=false
  }catch(e){
    if(n!==generation)return
    ui('title').textContent='无法读取当前工程'
    ui('meta').textContent=e.message
    ui('preview').textContent='检查本地启动窗口和编辑器的「讨论」开关。';ui('msg').textContent=''
    ui('copy').disabled=true
  }
}
async function read(mode,args){
  try{
    const d=await latest()
    const text=directText(d,mode,args||{})
    const code=++calls+'-'+String(Math.floor(Math.random()*10000)).padStart(4,'0')
    ui('receipt').textContent='已读 '+code+' · '+d.frame+'f'
    return '本次读取核对码 '+code+'\n'+text
  }catch(e){return '未读到工程，请检查本机连接。'+e.message}
}
async function register(){
  const defs=[
    ['get_current_shot','current','Read current playhead shot and adjacent shots with dialogue, audio and timing. 当前镜头和前后各一镜。'],
    ['get_storyboard','story','Read live storyboard, playhead and named sections. Long projects include a compact outline. 全片概览。'],
    ['get_range','range','Read shots, dialogue and audio in a time interval. Omit arguments for editor marks, specify section by name, or both startSeconds and endSeconds. 读取标记、指定段落或时间区间。'],
    ['get_outline','outline','Read only this project’s written synopsis and character notes. 读取项目大纲。']
  ]
  const names=[]
  for(const [ctx,modern] of [[document.modelContext,false],[navigator.modelContext,false],[window.toolManager,true]]){
    if(!ctx?.registerTool)continue
    for(const [name,m,description] of defs){
      const properties=m==='range'?{section:{type:'string'},startSeconds:{type:'number'},endSeconds:{type:'number'}}:{}
      const inputSchema={type:'object',properties,additionalProperties:false}
      try{
        if(modern){
          const naturalLanguageProperties={description,inputSchema,outputSchema:{type:'object',properties:{text:{type:'string'}},required:['text']},annotations:{effectHint:'none'}}
          await ctx.registerTool({name,naturalLanguageProperties,execute:async args=>({text:await read(m,args)})})
        }else{
          await ctx.registerTool({name,description,inputSchema,annotations:{readOnlyHint:true},execute:async args=>({content:[{type:'text',text:await read(m,args)}]})})
        }
        names.push(name)
      }catch{}
    }
    if(names.length)break
  }
  ui('status').textContent=names.length?'已注册 '+names.length+' 个只读工具':'未发现网站工具，可复制文本'
  ui('status').title=names.join(' · ')
}
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('on',x===b))
  mode=b.dataset.mode;refresh()
})
async function copyText(t){
  try{await navigator.clipboard.writeText(t);ui('msg').textContent='已复制'}
  catch{ui('msg').textContent=t}
}
ui('ask').onclick=()=>copyText('请复用当前已打开的潮汐导演讨论页，动态发现页面的 WebMCP 工具，实际调用 get_current_shot。报核对码、工程版本、播放头帧、当前镜头起止及前后镜头，再讨论节奏。未调用成功请直接说明，不要猜测。')
ui('copy').onclick=()=>copyText(ui('preview').textContent)
register().catch(()=>ui('status').textContent='接口不可用，可复制文本')
refresh()
setInterval(refresh,2000)
