// Tool state and live drag previews are transient. Only completed edits enter history.
let tool='select'
const toolNames={select:'选择',slip:'外滑',forward:'前向选择',backward:'后向选择'}
const groupActive=()=>sel?.kind==='group'
const isSelected=c=>groupActive()&&sel.members.has(c)
const isDirectional=()=>tool==='forward'||tool==='backward'
const isLocked=row=>row===-2?P.lockV:locked(row)
const signed=n=>n>0?'+'+n:String(n)
function paintTools(){
  for(const k of Object.keys(toolNames)){
    const b=$('tool-'+k)
    b.classList.toggle('on',k===tool)
    b.setAttribute('aria-pressed',String(k===tool))
  }
  $('strip').dataset.tool=tool
}
function setTool(next){
  if(drag)return
  pause();tool=next
  if(groupActive()&&next!=='select')sel=null
  paintTools();panel();timeline()
}
function toolHint(){
  if(tool==='slip')return 'Y 外滑　左拖取更晚的内容，右拖取更早的内容　← → 微调　Shift 五帧　V 选择'
  if(groupActive())return '已选 '+sel.members.size+' 段　拖动选区或 ← → 移动　Shift 五帧　Delete 删除　Esc 取消'
  if(isDirectional())return toolNames[tool]+'　点击片段或轨道空隙　Shift 点击限当前轨　锁定轨跳过　V 选择'
  return 'Alt 滚轮缩放　 Ctrl 滚轮横移　 N 吸附　 Shift 拖动暂停吸附　 S 切分　 空格播放'
}
for(const k of Object.keys(toolNames))click('tool-'+k,()=>setTool(k))

// dx follows the pointer. Sliding content to the left exposes a later source range.
function slipInfo(c,row){
  if(isLocked(row))return msg('轨道已锁定')
  let duration,source,size
  if(row===-2){
    if(!c.video||c.use!=='video')return msg('外滑需使用动态素材，请先把视频设为「用于预演」')
    duration=byID(c.video).node.duration*f
    if(!Number.isFinite(duration))return msg('正在读取视频时长，请稍后再试')
    size=end(P.shots.indexOf(c))-c.start;source=(c.offset||0)*f
  }else{
    if(row<0)return msg('外滑仅适用于音频和视频')
    duration=byID(c.id).frames;size=c.len;source=c.src
  }
  const limit=Math.max(0,Math.floor(duration+1e-6)-size)
  if(!limit&&!source)return msg('没有可外滑的余量，请先缩短片段或使用更长的素材')
  return {c,row,size,source,limit}
}
function slipSource(d,dx){
  // Keep any sub-frame video offset from v0.2 until a boundary is reached.
  const max=Math.max(d.limit,d.source)
  return lim(d.source-dx,0,max)
}
function commitSlip(d,dx){
  const n=slipSource(d,dx)
  if(n===d.source){if(dx)msg('已到素材边界');return false}
  remember()
  if(d.row===-2)d.c.offset=n/f
  else d.c.src=n
  return true
}
function nudgeSlip(dx){
  pause()
  const d=!sel?slipInfo(shot(),-2):sel.kind==='audio'?slipInfo(sel.obj,sel.row):null
  if(!d){if(sel&&sel.kind!=='audio')msg('请选择音频或正在预演的视频');return}
  if(commitSlip(d,dx))rebuild()
}
function beginSlip(e,c,row,n,p){
  const info=slipInfo(c,row)
  if(!info)return
  sel=row<0?null:{kind:'audio',obj:c,row}
  if(row<0)stage='video'
  if(frame<c.start||frame>=c.start+info.size)frame=lim(p,Math.max(0,c.start),c.start+info.size-1)
  drag={...info,op:'slip',x:e.clientX,n,dx:0,preview:info.source}
  $('strip').setPointerCapture(e.pointerId)
  n.classList.add('slipping');panel();sync(true)
  previewSlip(drag,0)
}
function previewSlip(d,dx){
  d.dx=dx;d.preview=slipSource(d,dx)
  if(d.row===-2)sync(true)
  else meter(d.n.querySelector('canvas'),visibleClip({...d.c,src:d.preview}),Math.min(stop(d.c),d.c.len)*px)
  const t=d.preview
  $('hint').textContent='外滑　素材 '+fmt(Math.round(t))+' → '+fmt(Math.round(t)+d.size)+'　入点变化 '+signed(Math.round(t-d.source))+' 帧'+(t!==d.source-dx?'　已到边界':'')
}

// Explicit ends let us move V1 shots without stretching their neighbours.
function editRows(){
  const segments=(arr,row)=>({row,items:arr.map(c=>({c,a:c.start,b:stop(c)}))})
  return [{row:-2,items:P.shots.map((c,i)=>({c,a:c.start,b:end(i)})).filter(x=>!x.c.gap)},
    segments(P.lines,-1),...P.tracks.map((t,i)=>segments(t.clips,i))]
}
function selectRange(row,bound,forward,single){
  const members=new Set()
  for(const r of editRows()){
    if((single&&r.row!==row)||isLocked(r.row))continue
    for(const x of r.items)if(forward?x.a>=bound:x.b<=bound)members.add(x.c)
  }
  return members.size?{kind:'group',members,forward,single}:null
}
function selectionBounds(){
  let lo=-Infinity,hi=Infinity,a=Infinity,b=0,count=0
  const rows=[]
  for(const {row,items} of editRows()){
    let left=null,num=0
    for(const x of items){
      if(!isSelected(x.c)){left=x.b;continue}
      lo=Math.max(lo,left===null?Math.max(1-x.b,-7200*f-x.a):left-x.a);a=Math.min(a,x.a);b=Math.max(b,x.b);num++
    }
    if(!num)continue
    if(isLocked(row))return null
    let right=7200*f
    for(let i=items.length-1;i>=0;i--){
      const x=items[i]
      if(!isSelected(x.c))right=x.a
      else hi=Math.min(hi,right-x.b)
    }
    count+=num;rows.push({row,num,items})
  }
  return count&&count===sel.members.size?{lo,hi,a,b,rows}:null
}
function writeShots(items){
  const shots=[]
  let t=0
  function gap(until){
    if(until>t)shots.push({...blank(t,'—'),gap:true})
  }
  for(const {a,b,c} of items){
    gap(a);c.start=a
    if(!a)delete c.fx
    shots.push(c);t=b
  }
  gap(P.len);P.shots=shots
}
function moveSelection(dx){
  pause()
  const range=selectionBounds()
  if(!range)return choose(null)
  const delta=lim(dx,range.lo,range.hi)
  if(delta!==dx)msg('已到时间轴边界或相邻片段，未覆盖其他内容')
  if(!delta)return rebuild()
  remember()
  const video=range.rows.find(r=>r.row===-2)
  const last=range.b+delta
  extend(P,last)
  for(const {items} of range.rows)for(const x of items)if(isSelected(x.c)){
    x.a+=delta;x.b+=delta
    if(items===video?.items&&x.a<0){
      if(x.c.video)x.c.offset=(x.c.offset||0)-x.a/f
      x.a=0
    }
    x.c.start=x.a
  }
  if(video)writeShots(video.items)
  frame=lim(frame+delta,range.a+delta,last-1);rebuild()
}
function deleteSelection(mode){
  const range=selectionBounds()
  if(!range)return choose(null)
  if(mode===2)return msg('选区已经指定了轨道，请使用删除或单轨波纹')
  if(sel.members.size>1&&!confirm('删除所选 '+sel.members.size+' 个片段？'+(mode?'各轨分别收拢，移除片段所占时间。':'空隙将保留。')))return
  remember()
  for(const {row,items} of range.rows){
    const keep=[]
    let removed=0
    for(const x of items){
      if(isSelected(x.c)){if(mode)removed+=x.b-Math.max(0,x.a);continue}
      x.a-=removed;x.b-=removed;x.c.start=x.a;keep.push(x)
    }
    if(row===-2)writeShots(keep)
    else if(row===-1)P.lines=keep.map(x=>x.c)
    else P.tracks[row].clips=keep.map(x=>x.c)
  }
  frame=range.a;sel=null;rebuild()
}
function selectionPanel(){
  const r=selectionBounds()
  if(!r){sel=null;return panel()}
  const root=inspect()
  $('panel').textContent=(sel.forward?'前向':'后向')+' · '+sel.members.size+' 段'
  $('range').textContent=fmt(r.a)+' – '+fmt(r.b)
  root.append(el('h4','',r.rows.map(({row,num})=>(row===-2?'分镜':row===-1?'词句':'A'+(row+1))+' × '+num).join('　')))
  root.append(el('p','desc','直接拖动高亮片段，或输入移动帧数。负数向左，正数向右。过渡随后一镜移动。'))
  const x=num(root,'整体移动（帧）',0,()=>{},-7200*f,7200*f,1)
  const apply=()=>{if(x.value&&x.validity.valid)moveSelection(Number(x.value))}
  x.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();apply()}}
  buttons(root).append(btn('−1 帧',()=>moveSelection(-1)),btn('+1 帧',()=>moveSelection(1)),btn('应用移动',apply,'on'))
  root.append(el('p','desc','锁定轨道及跨越选择边界的长片段保持原位。Shift 点击限制到单轨。'))
  buttons(root).append(btn('删除选区',()=>del(0)),btn('取消选择',exitTools))
}
function exitTools(){sel=null;setTool('select')}
function beginToolDrag(e,p,n){
  const lane=e.target.closest('[data-lane]')
  if(!lane)return false
  const row=+lane.dataset.lane
  const block=n||e.target.closest('[data-i]')
  const c=n?rowClips(row)[+n.dataset.clip]:block?P.shots[+block.dataset.i]:null
  if(tool==='slip'){
    if(c){beginSlip(e,c,row,block,p);return true}
    return false
  }
  const existing=c&&isSelected(c)&&!e.shiftKey
  if(!isDirectional()&&!existing)return false
  const forward=tool==='forward'
  const bound=!c||c.gap?p:forward?c.start:row===-2?end(+block.dataset.i):stop(c)
  const fresh=isDirectional()?selectRange(row,bound,forward,e.shiftKey):null
  if(!existing)sel=fresh
  if(!sel){panel();timeline();msg('该方向没有可选片段，请检查轨道锁');return true}
  const range=selectionBounds()
  if(!range){choose(null);return true}
  drag={op:'group',x:e.clientX,dx:0,range,fresh,existing,c,row,anchors:snapTargets(sel.members)}
  $('strip').setPointerCapture(e.pointerId)
  frame=p;sync(true);panel();timeline()
  drag.nodes=[...$('strip').querySelectorAll('.batch')]
  return true
}
function previewToolDrag(d,e){
  const dx=Math.round((e.clientX-d.x)/px)
  if(d.op==='slip')return previewSlip(d,dx)
  if(Math.abs(e.clientX-d.x)<3&&!d.moved)return
  d.moved=true
  const aligned=alignDelta(d.anchors,[d.range.a,d.range.b],dx,e,n=>n>=d.range.lo&&n<=d.range.hi)
  d.dx=aligned.delta
  const delta=lim(d.dx,d.range.lo,d.range.hi)
  showSnap(aligned.target)
  for(const n of d.nodes){
    n.style.transform='translateX('+delta*px+'px)'
    n.classList.toggle('blocked',d.dx!==delta)
  }
  $('hint').textContent='移动 '+sel.members.size+' 段　'+signed(delta)+' 帧　'+fmt(d.range.a+delta)+' → '+fmt(d.range.b+delta)+(d.dx!==delta?'　已到边界':aligned.target!=null?'　吸附 '+fmt(aligned.target):'')
}
function finishToolDrag(cancel=false){
  const d=drag
  drag=null
  if(!cancel){
    if(d.op==='slip')commitSlip(d,d.dx)
    else if(d.moved&&d.dx)return moveSelection(d.dx)
    else if(d.existing&&!d.moved){
      sel=tool==='select'?(d.row===-2?null:{kind:d.row===-1?'line':'audio',row:d.row,obj:d.c}):d.fresh
    }
  }
  rebuild()
}
function toolKeys(e,k,mod){
  if(!mod&&!e.altKey&&['v','y','a','escape'].includes(k)){
    e.preventDefault()
    if(!e.repeat){
      if(k==='escape')exitTools()
      else setTool(k==='a'?(e.shiftKey?'backward':'forward'):k==='y'?'slip':'select')
    }
    return true
  }
  if(k!=='arrowleft'&&k!=='arrowright')return false
  const dir=k==='arrowleft'?-1:1
  if(e.altKey&&e.shiftKey&&!groupActive()){e.preventDefault();nudgeSlip(dir*(mod?5:1));return true}
  if(mod||e.altKey||(!groupActive()&&tool!=='slip'))return false
  e.preventDefault()
  const dx=dir*(e.shiftKey?5:1)
  if(groupActive())moveSelection(dx)
  else nudgeSlip(dx)
  return true
}
