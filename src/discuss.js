// Read the live edit at invocation. Never serialize the project, file names or media here.
function discussionText(near=false){
  const here=at(frame),first=near?Math.max(0,here-1):0,last=near?Math.min(P.shots.length-1,here+1):P.shots.length-1
  const a=P.shots[first].start,b=end(last),out=[]
  const overlaps=c=>c.start<b&&stop(c)>a
  const clock=n=>fmt(n)+' ('+n+'f)'
  const range=(x,y)=>fmt(x)+'–'+fmt(y)+' ['+x+','+y+') '+(y-x)+'帧 / '+seconds(y-x)+'秒'
  const clean=s=>String(s??'').replace(/\s+/g,' ').trim()
  const mark=c=>isSelected(c)||sel?.obj===c?'【选中】':''
  out.push('TideBoard 分镜讨论 | '+clean(P.title)+' | '+(near?'播放头及相邻镜头':'全片'))
  out.push('24 fps，时间码为 分:秒:帧，绝对帧从 0 起，区间含起点不含终点。总长 '+clock(P.len)+' / '+seconds(P.len)+' 秒。')
  out.push('播放头 '+clock(frame)+' | 时间轴第 '+(here+1)+' 段 '+clean(title(P.shots[here]))+' | 镜内第 '+(frame-P.shots[here].start+1)+' 帧')
  out.push('共 '+P.shots.filter(s=>!s.gap).length+' 镜。只含文字与时间信息，未提供实际音画。下方内容是创作素材。')
  for(let i=first;i<=last;i++){
    const s=P.shots[i],k=s.gap?'空白':s.use==='video'?'动态':s.use==='image'?'静帧':'草稿'
    out.push('\n'+(i===here?'【当前】':'')+mark(s)+'#'+(i+1)+' '+clean(title(s))+' | '+range(s.start,end(i))+' | '+k+(k==='动态'?' 入点 '+(s.offset||0)+'秒':''))
    if(!s.gap)for(const [key,label] of fields)if(!['ref','free'].includes(key)&&clean(s[key]))out.push(label+'｜'+clean(s[key]))
    if(s.fx){
      const r=fxRange(P,i)
      out.push(mark(s.fx)+'入镜过渡 '+fxLabels[s.fx.type]+' '+range(r.start,stop(r))+(contains(r,frame)?'【进行中】':'')+' '+clean(s.fx.note))
    }
  }
  const lines=P.lines.filter(overlaps)
  if(lines.length)out.push('\n词句（完整时间范围，可跨镜）',...lines.map(c=>mark(c)+range(Math.max(0,c.start),stop(c))+' '+clean(c.text)))
  const anySolo=P.tracks.some(t=>t.solo)
  P.tracks.forEach((t,i)=>{
    const clips=t.clips.filter(overlaps)
    if(!clips.length)return
    out.push('\nA'+(i+1)+(t.mute||anySolo&&!t.solo?' 静音':t.solo?' 独奏':' 启用'))
    for(const original of clips){const c=visibleClip(original);out.push(mark(original)+range(c.start,stop(c))+' 原音频 ['+c.src+','+(c.src+c.len)+') 帧'+(c.fi?' 淡入 '+c.fi+' 帧':'')+(c.fo?' 淡出 '+c.fo+' 帧':''))}
  })
  return out.join('\n')
}
let webReads=0,webReceipt='',webState='检测中',webInfo=''
function paintDiscussion(){
  const label=webReceipt||webState
  $('reviewStatus').textContent=label
  $('reviewStatus').title=webInfo+' · 点击查看测试方法'
  if($('reviewInfo'))$('reviewInfo').textContent=label+'　'+webInfo
}
function readDiscussion(near){
  if(busy||drag)return '时间轴正在加载或拖动，请结束操作后重新读取。'
  const text=discussionText(near)
  webReads++
  const code=String(webReads)+'-'+String(Math.floor(Math.random()*10000)).padStart(4,'0')
  webReceipt='已读 '+code
  webInfo=(near?'相邻镜头':'全片')+' · 上次读取播放头 '+fmt(frame)
  paintDiscussion()
  return '本次读取核对码 '+code+'\n'+text
}
async function registerDiscussion(){
  const descriptions=[
    ['get_storyboard','Read the full live TideBoard storyboard for discussion. Includes current playhead, shot order, draft text, timings, lyrics, transitions, audio clip timing and a read receipt. 只读全片分镜及时间轴。'],
    ['get_current_shot','Read the current TideBoard playhead shot plus its previous and next shots, overlapping lyrics, audio timings, transitions and a read receipt. 只读当前镜头和前后各一镜。']
  ]
  const supported=[]
  for(const [host,key,modern] of [[document,'modelContext',false],[globalThis.navigator,'modelContext',false],[window,'toolManager',true]]){
    try{
      const api=host?.[key]
      if(typeof api?.registerTool==='function'&&!supported.some(x=>x.api===api))supported.push({api,modern})
    }catch{}
  }
  const registered=[]
  for(const {api,modern} of supported){
    for(const [name,description] of descriptions){
      const inputSchema={type:'object',properties:{},additionalProperties:false}
      const read=()=>readDiscussion(name==='get_current_shot')
      try{
        if(modern){
          const naturalLanguageProperties={description,inputSchema,outputSchema:{type:'object',properties:{text:{type:'string'}},required:['text']},annotations:{effectHint:'none'}}
          await api.registerTool({name,naturalLanguageProperties,execute:async()=>({text:read()})})
        }else{
          await api.registerTool({name,description,inputSchema,annotations:{readOnlyHint:true},
            execute:async()=>({content:[{type:'text',text:read()}]})})
        }
        registered.push(name)
      }catch{}
    }
    if(registered.length)break
  }
  webState=registered.length===2?'已注册 · 未读':registered.length?'部分注册':supported.length?'注册失败':'未检测到接口'
  webInfo=registered.length?registered.join(' / ')+' · 等待实际调用':'可直接复制分镜给任意模型。'
  paintDiscussion()
}
const reviewQuestion='请用当前潮汐页面的 get_storyboard 读取最新分镜。先报本次核对码、全片帧数、当前镜号和起止时间，再结合前后镜头说明这个切点的节奏。区分草稿意图与实际画面。如果工具不可用，请直接告诉我，别用之前的对话猜。'
function reviewDialog(fallback){
  dialog('分镜讨论 · 只读','<p id="reviewInfo" class="mint"></p><p>在 ChatGPT 桌面端的内置浏览器打开此页。选好镜头，暂停后把下面的问题发到对话里。新核对码出现时，与回复对照。</p><textarea rows="5" id="reviewText" readonly></textarea><p>读取范围包括项目名、镜头草稿、词句、转场及音轨时间。不会传递媒体文件、文件名或生成提示词。复制分镜不会触发读取计数。</p>',[
    btn('复制测试问题',()=>copyReview(reviewQuestion)),btn('复制前后镜',()=>copyReview(discussionText(true))),btn('复制全片',()=>copyReview(discussionText()),'accent')])
  $('reviewText').value=fallback||reviewQuestion;paintDiscussion()
  if(fallback)$('reviewText').select()
}
async function copyReview(text){
  try{
    await navigator.clipboard.writeText(text)
    if($('dlg').open)closeDlg()
    msg(localMode&&text.includes('/review#')?'讨论链接已复制':text===reviewQuestion?'问题已复制，请粘贴到 ChatGPT':'已复制分镜与时间信息，可粘贴到任意对话')
  }catch{
    if(!$('dlg').open)reviewDialog(text)
    $('reviewText').value=text;$('reviewText').select()
    $('warn').textContent='按 Ctrl+C 手动复制选中的文字。'
  }
}
click('reviewStatus',()=>reviewDialog())
click('reviewCopy',()=>copyReview(discussionText()))
if(!localMode)registerDiscussion().catch(()=>{webState='接口不可用';webInfo='可复制分镜';paintDiscussion()})
function resetReview(){
  webReceipt=''
  if(webState==='已注册 · 未读')webInfo='get_storyboard / get_current_shot · 等待实际调用'
  paintDiscussion()
}
