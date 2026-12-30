const fxLabels={mix:'叠化',black:'淡黑',note:'备注'}
function timeline(){
  const strip=$('strip'),rail=$('rail'),r=$('scroll'),oldX=r.scrollLeft,oldY=r.scrollTop
  const fit=Math.max(1,r.clientWidth-1)
  const w=Math.ceil(fit*Math.max(1,P.len*32/fit)**(+$('zoom').value/100))
  px=w/P.len;strip.style.width=w+'px';strip.replaceChildren();rail.replaceChildren()
  function lane(label,height,trackNo,sync,lock){
    let h=el('div','channel'),l=el('div','lane')
    l.style.height=h.style.height=height+'px'
    if(trackNo!=null){
      l.dataset.lane=trackNo
      const box=el('input');box.type='checkbox';box.title='参与联动删除';box.checked=!!sync;box.disabled=!!lock
      const change=key=>{pause();remember();if(key==='lock'&&groupActive())sel=null;if(trackNo>=0)P.tracks[trackNo][key]=!P.tracks[trackNo][key];else{const k=key+(trackNo===-1?'T':'V');P[k]=!P[k]}rebuild()}
      box.onchange=()=>change('sync')
      const name=btn(label,()=>{
        if(trackNo>=0)choose({kind:'track',row:trackNo})
        else if(trackNo===-1)lyricDialog()
        else choose(null)
      },'name');name.title=label;h.append(box,name)
      if(trackNo>=0){
        l.dataset.row=trackNo
        const t=P.tracks[trackNo]
        for(const [k,b,tip] of [['mute','M','静音'],['solo','S','独奏']]){
          const x=btn(b,()=>change(k),t[k]?'on':'');x.title=tip;h.append(x)
        }
      }
      const padlock=btn(lock?'锁':'◇',()=>change('lock'),lock?'on':'');padlock.title='锁定或解锁时间编辑';h.append(padlock)
    }else h.append(el('span','',label))
    rail.append(h);strip.append(l);return l
  }
  const ticks=lane('勾选参与联动　◇ 锁定',26)
  const step=[1,2,4,6,12,24,48,120,240,360,720,1440,2880,7200,14400,28800].find(n=>n*px>76)||57600
  for(let i=0;i<P.len;i+=step){
    const n=el('div','tick');n.style.left=i*px+'px';n.append(el('span','',step<24?fmt(i):fmt(i).slice(0,-3)));ticks.append(n)
  }
  ticks.style.overflow='hidden'
  function block(parent,kind,c,label,selected){
    let n=el('div','block '+kind+(selected?' picked':''))
    n.style.left=c.start*px+'px';n.style.width=Math.max(2,c.len*px-1)+'px';n.title=label+' · '+fmt(c.start)+' → '+fmt(stop(c))
    n.append(el('span','',label));parent.append(n);return n
  }
  const v=lane('V1  分镜',62,-2,P.syncV,P.lockV),fx=lane('　　 过渡 · 双击添加',26)
  fx.dataset.fx='1'
  P.shots.forEach((s,i)=>{
    const n=block(v,'shot'+(s.gap?' gap':''),{start:s.start,len:end(i)-s.start},title(s),!sel&&index===i)
    if(isSelected(s))n.classList.add('batch')
    n.id='c'+i;n.dataset.i=i;n.style.cursor='pointer'
    if(index===i)n.classList.add('current')
    const film=el('div','film');thumb(film,s);n.append(film)
    if(i){
      const h=el('div','cut');h.dataset.cut=i;h.style.left=s.start*px-4+'px';v.append(h)
      if(s.fx){
        let z=block(fx,'effect',fxRange(P,i),fxLabels[s.fx.type],sel?.obj===s.fx)
        if(isSelected(s))z.classList.add('batch')
        z.dataset.effect=i;z.style.cursor='pointer'
      }
    }
  })
  if(!fx.children.length)fx.append(el('span','ghost','选择前镜，点「＋ 过渡」'))
  function clips(parent,arr,row){
    arr.forEach((c,k)=>{
      const view=visibleClip(c)
      const n=block(parent,row<0?'lyric':'audio',view,row<0?c.text:byID(c.id).name,sel?.obj===c)
      if(isSelected(c))n.classList.add('batch')
      if(c.start<0){
        n.classList.add('beforeZero')
        n.title+=' · 零点前隐藏 '+(-c.start)+' 帧，向右拖动可恢复'
      }
      n.dataset.clip=k;n.dataset.track=row
      if(row>=0){let cv=el('canvas');meter(cv,view,view.len*px);n.append(cv)}
      for(let side of ['left','right']){
        const h=el('i','edge');h.style[side]=0;h.dataset.edge=side;n.append(h)
      }
    })
  }
  const txt=lane('T1  词句',31,-1,P.syncT,P.lockT);txt.dataset.text='1'
  if(!P.lines.length)txt.append(el('span','ghost','双击写一句，或导入 LRC / 纯文本'))
  clips(txt,P.lines,-1)
  P.tracks.forEach((t,i)=>{
    const a=lane('A'+(i+1)+' '+(t.name||''),47,i,t.sync,t.lock)
    if(!t.clips.length)a.append(el('span','ghost','＋ 双击或拖入音频'))
    a.style.opacity=t.mute||(!t.solo&&P.tracks.some(x=>x.solo))?.5:1
    clips(a,t.clips,i)
  })
  const needle=el('div');needle.id='needle';strip.append(needle);needle.style.left=frame*px+'px'
  const guide=el('div');guide.id='snapGuide';guide.hidden=true;strip.append(guide)
  rail.append(Object.assign(el('div'),{className:'space'}))
  $('tapBar').hidden=!P.queue.length;$('coming').textContent='还有 '+P.queue.length+' 句　'+(P.queue[0]||'')
  $('hint').textContent=toolHint()
  r.scrollTop=oldY;r.scrollLeft=oldX;rail.scrollTop=r.scrollTop
  if(localMode&&document.body.classList.contains('local'))paintRange()
}
$('scroll').onscroll=()=>$('rail').scrollTop=$('scroll').scrollTop
// All zoom levels start at fit, including short sequences. Keep the frame under the pointer fixed.
function wheelTimeline(e){
  const r=$('scroll')
  if(!e.altKey&&!e.ctrlKey)return
  e.preventDefault()
  if(!P||drag||busy)return
  const dy=(e.deltaY||e.deltaX||0)*(e.deltaMode===1?18:e.deltaMode===2?r.clientWidth:1)
  if(!dy)return
  if(e.altKey){
    const x=lim(e.clientX-r.getBoundingClientRect().left,0,r.clientWidth)
    const anchor=(r.scrollLeft+x)/px,slider=$('zoom')
    const level=lim(+slider.value-Math.sign(dy)*lim(Math.round(Math.abs(dy)/25),1,6),0,100)
    if(level===+slider.value)return
    slider.value=level;timeline()
    r.scrollLeft=lim(anchor*px-x,0,Math.max(0,P.len*px-r.clientWidth))
  }else r.scrollLeft=lim(r.scrollLeft+dy,0,Math.max(0,P.len*px-r.clientWidth))
}
$('scroll').onwheel=$('editTools').onwheel=$('timelineTools').onwheel=wheelTimeline
$('rail').onwheel=e=>{
  if(e.altKey||e.ctrlKey)return wheelTimeline(e)
  e.preventDefault();$('scroll').scrollTop+=e.deltaY
}
let snapping=true
function toggleSnap(){
  snapping=!snapping
  $('snap').classList.toggle('on',snapping)
  $('snap').setAttribute('aria-pressed',String(snapping))
  msg(snapping?'吸附已开启 · Shift 临时关闭':'吸附已关闭')
}
click('snap',toggleSnap)
function snapTargets(excluded=new Set(),skipCut=-1){
  const out=new Set([0,frame])
  out.add(P.len)
  for(const {items} of editRows())for(const {a,b,c} of items){
    if(excluded.has(c))continue
    if(a>=0&&a!==skipCut)out.add(a)
    if(b!==skipCut)out.add(b)
  }
  if(localMode&&validMarks()){out.add(readMarks.a);out.add(readMarks.b)}
  return [...out]
}
function alignDelta(anchors,edges,delta,e,valid=()=>true){
  let best={delta},distance=7.01
  if(!snapping||e.shiftKey)return best
  for(const point of anchors)for(const edge of edges){
    const n=point-edge,d=Math.abs(n-delta)*px
    if(d<distance&&valid(n)){
      best={delta:n,target:point};distance=d
      if(!d)return best
    }
  }
  return best
}
function showSnap(point){
  const line=$('snapGuide')
  line.hidden=point==null
  if(!line.hidden)line.style.left=Math.max(0,Math.min(P.len*px-2,point*px))+'px'
}
function snapDrop(t,e){
  return alignDelta(snapTargets(),[0],t,e).delta
}

function choose(x){pause();sel=x;panel();timeline()}
const pos=e=>lim(Math.floor((e.clientX-$('strip').getBoundingClientRect().left)/px),0,P.len-1)
const rowClips=row=>row<0?P.lines:P.tracks[row].clips
const locked=row=>row<0?P.lockT:P.tracks[row].lock
function adjust(c,edge,delta){
  let n=clone(c)
  if(edge==='left'){
    if(c.start<0)delta-=c.start
    if(delta>=c.len||c.start+delta<0||(c.id&&c.src+delta<0))return
    if(delta>=0)n=part(c,delta,c.len)
    else{
      n.start+=delta;n.len-=delta
      if(c.id){n.src+=delta;n.keys=n.keys.map(([x,y])=>[x-delta,y])}
    }
  }else if(edge==='right'){
    if(c.len+delta<1||stop(c)+delta>7200*f||(c.id&&c.src+c.len+delta>byID(c.id).frames))return
    if(delta<0)n=part(c,0,c.len+delta)
    else n.len+=delta
  }else n.start+=delta
  if(n.start>=-7200*f&&stop(n)>0&&stop(n)<=7200*f)return n
}
function moveItem(c,row,target,n){
  if(!n||locked(row)||locked(target)||!free(rowClips(target),n,c))return false
  remember();rowClips(row).splice(rowClips(row).indexOf(c),1)
  Object.assign(c,n);rowClips(target).push(c);ordered(rowClips(target));extend(P,stop(c))
  sel.row=target;frame=c.start;rebuild();return true
}
function beginDrag(e){
  if(e.button||busy||drag)return
  pause()
  const p=pos(e),n=e.target.closest('[data-clip]'),a=e.target.closest('[data-effect]'),cut=e.target.dataset.cut
  if(beginToolDrag(e,p,n))return
  if(a){const j=+a.dataset.effect;go(P.shots[j].start);choose({kind:'fx',obj:P.shots[j].fx,j});return}
  drag={x:e.clientX,y:e.clientY,p,originalFrame:frame}
  if(n){
    const row=+n.dataset.track,c=rowClips(row)[+n.dataset.clip]
    sel={kind:row<0?'line':'audio',obj:c,row}
    Object.assign(drag,{c,row,n,edge:e.target.dataset.edge,anchors:snapTargets(new Set([c]))})
  }else if(cut){
    if(P.lockV){drag=null;return msg('画面已锁定')}
    sel=null;drag.cut=+cut;drag.anchors=snapTargets(new Set(),P.shots[drag.cut].start)
  }else{
    if(e.target.closest('[data-i]'))sel=null
    drag.scrub=true
  }
  $('strip').setPointerCapture(e.pointerId)
  frame=p;sync(true)
}
$('strip').onpointerdown=beginDrag
$('strip').onpointermove=e=>{
  if(!drag)return
  let d=drag,p=pos(e)
  if(d.op)return previewToolDrag(d,e)
  if(d.c){
    if(Math.abs(e.clientX-d.x)<3&&Math.abs(e.clientY-d.y)<4&&!d.moved)return
    if(!d.moved){frame=d.originalFrame;sync(true)}
    d.moved=true
    const delta=Math.round((e.clientX-d.x)/px)
    const hit=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-row]')
    d.target=(!d.edge&&d.row>=0&&hit)?+hit.dataset.row:d.row
    const edges=d.edge==='left'?[Math.max(0,d.c.start)]:d.edge==='right'?[stop(d.c)]:[d.c.start,stop(d.c)]
    const legal=c=>c&&!locked(d.row)&&!locked(d.target)&&free(rowClips(d.target),c,d.c)
    const aligned=alignDelta(d.anchors,edges,delta,e,n=>legal(adjust(d.c,d.edge,n)))
    d.newClip=adjust(d.c,d.edge,aligned.delta)
    const ok=legal(d.newClip)
    showSnap(aligned.target)
    d.n.style.outline=ok?'2px solid #92f3da':'2px solid #fa8679'
    if(d.newClip){
      const v=visibleClip(d.newClip)
      d.n.style.left=v.start*px+'px';d.n.style.width=Math.max(2,v.len*px-1)+'px'
      d.n.classList.toggle('beforeZero',d.newClip.start<0)
      if(d.c.id&&(d.edge||d.newClip.start<0||d.c.start<0||d.wasNegative))meter(d.n.querySelector('canvas'),v,v.len*px)
      d.wasNegative=d.newClip.start<0
      d.n.style.transform='translateY('+((d.target-d.row)*47)+'px)';d.n.style.pointerEvents='none';d.n.style.zIndex=9
      $('hint').textContent=(d.target>=0?'A'+(d.target+1):'词句')+'　'+fmt(d.newClip.start)+' → '+fmt(stop(d.newClip))+
        (d.newClip.start<0?'　零点前隐藏 '+(-d.newClip.start)+' 帧':'')+(aligned.target!=null?'　吸附 '+fmt(aligned.target):'')+(ok?'':'　无法放置')
    }else $('hint').textContent='请保留至少一帧可见内容，并检查原素材边界'
    return
  }
  if(d.cut){
    const j=d.cut,lo=P.shots[j-1].start+1,hi=end(j)-1
    const aligned=alignDelta(d.anchors,[0],p,e,n=>n>=lo&&n<=hi)
    p=lim(aligned.delta,lo,hi)
    if(p!==P.shots[j].start){
      if(!d.moved)remember()
      d.moved=true;P.shots[j].start=p;timeline()
    }
    showSnap(aligned.target)
  }
  frame=p;sync(true)
}
$('strip').onpointerup=e=>{
  if(!drag?.op)return
  if(e.clientX!==drag.x||drag.dx)previewToolDrag(drag,e)
  finishToolDrag()
}
$('strip').onpointercancel=()=>{if(drag?.op)finishToolDrag(true);else if(drag?.c){drag=null;panel();timeline()}}
$('strip').onlostpointercapture=()=>{
  if(drag?.op)return finishToolDrag(true)
  const d=drag;drag=null;if(!d)return
  if(d.c&&d.moved){
    if(moveItem(d.c,d.row,d.target,d.newClip))return
    msg('无法放置，请检查空隙、轨道锁或原素材边界')
  }
  if(d.cut&&d.moved)list()
  if(!d.scrub){panel();timeline()}
  else if(!sel){panel();document.querySelectorAll(".picked").forEach(n=>{n.classList.remove("picked")})}
}
$('strip').ondblclick=e=>{
  if(tool!=='select'||groupActive())return
  if(document.elementFromPoint(e.clientX,e.clientY)?.closest('.block'))return
  const y=e.clientY-$('strip').getBoundingClientRect().top
  if(y>=88&&y<114)addFX(true)
  else if(y>=114&&y<145)addLine()
  else if(y>=145&&y<145+47*P.tracks.length){pickRow=Math.floor((y-145)/47);$('audioPick').click()}
}
