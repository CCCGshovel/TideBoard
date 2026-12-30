'use strict';
const localMode=typeof location!=='undefined'&&location.hostname==='127.0.0.1'&&location.pathname==='/'
if(!Element.prototype.replaceChildren)Element.prototype.replaceChildren=function(...a){this.textContent='';this.append(...a)};
const $=id=>document.getElementById(id), el=(tag,cls,t)=>{let n=document.createElement(tag);n.className=cls||'';if(t!=null)n.textContent=t;return n}, click=(id,fn)=>$(id).onclick=fn, f=24, pad=n=>String(n).padStart(2,'0'),fmt=x=>{if(x<0)return "−"+fmt(-x);x=Math.floor(x);return pad(Math.floor(x/1440))+':'+pad(Math.floor(x/24)%60)+':'+pad(x%24)},sec=t=>Math.round(t*100)/100,lim=(x,a,b)=>Math.max(a,Math.min(b,x));
const fields=[['scene','我脑海中的画面','谁在哪里，发生了什么？',3],['why','想让观众感受到什么','这一镜为什么要留？',2],['must','★ 必须保留','最重要的一个细节',2],['acting','人物当下','她知道什么？还不知道什么？',2],['motion','动作与表演','起始 → 变化 → 停顿',2],['frame','静帧与构图','首帧、景别、人物位置与视线',2],['edit','特效备注与前后衔接','在哪一拍切？哪些留给 AE？',2],['ref','参考图与用途','哪张图借构图、哪张借人设？',2],['free','留给 Agent','可发挥的部分，想比较的方案',2]];
for(let [i,[k,name,ph,rows]] of fields.entries()){let label=el('label','',name),t=el(rows?'textarea':'input');if(rows)t.rows=rows;t.dataset.k=k;t.placeholder=ph;t.id='field'+i;label.htmlFor=t.id;$(i<3?'basic':'extra').append(label,t)}
let P,frame=0,index=0,stage='draft',sel=null,playing=false,loop=false,dirty=false,px=1,toastID,uid=0,drag=null,clipboard=null,busy=false
const files=new Map(),undo=[],redo=[]
const byID=k=>files.get(k)
const shot=()=>P.shots[index], end=i=>P.shots[i+1]?.start??P.len
const title=s=>s.gap?'空白':s.num+'  '+(s.title||'未命名')
const at=t=>P.shots.findLastIndex(s=>s.start<=t)
const span=i=>fmt(P.shots[i].start)+' – '+fmt(end(i))
const pic=s=>s.use==='draft'?null:byID(s[s.use||'image'])
const linesAt=i=>P.lines.filter(c=>c.start<end(i)&&stop(c)>P.shots[i].start)
const btn=(t,fn,cls='')=>{let b=el('button',cls,t);b.onclick=fn;return b}
const seconds=n=>Math.round(n/f*10000)/10000
const ff=x=>Math.round(+x*f)
const inspect=()=>$('inspector')
const mapStages={draft:'草稿',prompt:'提示词',image:'静帧',video:'动态'}
function msg(t){clearTimeout(toastID);$('toast').textContent=t;$('toast').hidden=false;toastID=setTimeout(()=>$('toast').hidden=true,3600)}
function setStatus(t){$('state').textContent=t;$('state').style.color=dirty?'#ffbd92':''}
function touch(){dirty=true;setStatus('● 未保存')}
function confirmLeave(){if(localMode&&writing){msg('正在保存，请稍后再试');return false}return !dirty||confirm('放弃当前未保存的修改？')}
window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=''}}
function snapshot(){return [clone(P),frame]}
function historyBtns(){$('undo').disabled=!undo.length;$('redo').disabled=!redo.length}
function remember(){undo.push(snapshot());if(undo.length>50)undo.shift();redo.length=0;historyBtns();touch()}
function back(forward=false){
  const [src,dst]=forward?[redo,undo]:[undo,redo]
  if(!src.length)return
  pause();dst.push(snapshot());[P,frame]=src.pop();sel=null;stage='draft';touch();rebuild()
}
function collect(){
  const active=new Set([P,...undo.concat(redo).map(e=>e[0])].flatMap(used))
  if(clipboard?.id)active.add(clipboard.id)
  for(const [k,v] of files)if(!active.has(k)){v.node?.pause?.();URL.revokeObjectURL(v.url);files.delete(k)}
}
function reset(p,t=0,txt='新工程',record=null,source='new'){
  const replace=!!P
  pause();tool='select';paintTools();if(P)resetReview();P=p;frame=t;index=at(frame);dirty=false;sel=clipboard=null;stage='draft';undo.length=redo.length=0
  loop=false;$('loop').classList.remove('on');$('zoom').value=0;$('scroll').scrollTop=0;setStatus(txt);rebuild();if(localMode&&replace)resetLocal(source,record)
}
function rebuild(){
  settleTail(P)
  frame=lim(frame,0,P.len-1);index=at(frame)
  collect();historyBtns();$('project').value=P.title;list();timeline();panel();sync(true);follow()
}
function asset(blob,name,kind){
  const id=String(++uid),url=URL.createObjectURL(blob),a={blob,url,name,kind}
  files.set(id,a)
  if(kind==='audio')return id
  let n=a.node=el(kind==='video'?'video':'img')
  if(kind==='image')a.thumb=url
  else{
    n.playsInline=true;n.muted=true;n.preload='auto'
    n.onloadeddata=()=>{
      try{
        const c=el('canvas');c.width=160;c.height=90;c.getContext('2d').drawImage(n,0,0,160,90)
        a.thumb=c.toDataURL('image/jpeg')
        document.querySelectorAll('[data-thumb="'+id+'"]').forEach(x=>x.style.backgroundImage='url('+a.thumb+')')
      }catch{}
      if(P&&pic(shot())===a)sync(true)
    }
  }
  n.onerror=()=>msg('无法预览 '+name+'，请改用 PNG、WebP 或 H.264 MP4')
  n.src=url;return id
}
function thumb(n,s){
  const a=pic(s);if(!a)return
  n.dataset.thumb=s[s.use];if(a.thumb)n.style.backgroundImage='url('+a.thumb+')'
}
function list(){
  const root=$('list'),old=root.scrollTop;root.replaceChildren()
  $('count').textContent=P.shots.filter(s=>!s.gap).length+' 镜'
  P.shots.forEach((s,i)=>{
    const n=el('div','item'),th=el('div','thumb'),body=el('section'),h=el('strong')
    n.dataset.i=i;thumb(th,s)
    if(pic(s)?.kind==='video')th.append(el('i','','▶'))
    if(!pic(s))th.textContent=s.gap?'空白':'待配图'
    h.append(el('em','',s.num),document.createTextNode(s.gap?'空白':s.title||'未命名'))
    body.append(h,el('small','',fmt(s.start)+' · '+sec((end(i)-s.start)/f)+'s'))
    n.append(th,body);n.onclick=()=>{sel=null;go(s.start);panel();timeline()};root.append(n)
  });root.scrollTop=old;highlight()
}
function highlight(){
  document.querySelectorAll('.item.sel,.block.current').forEach(n=>n.classList.remove('sel','current'))
  const n=$('list').children[index]
  if(n){
    n.classList.add('sel')
    const h=$('list');if(n.offsetTop<h.scrollTop||n.offsetTop+n.offsetHeight>h.scrollTop+h.clientHeight)h.scrollTop=n.offsetTop-10
  }
  $('c'+index)?.classList.add('current')
}
function stageTabs(){
  let s=shot()
  $('stages').replaceChildren(...Object.entries(mapStages).map(([k,v])=>{
    let has=k==='draft'?s.scene:k==='prompt'?(s.prompt||s.videoPrompt):s[k]
    return btn(v,()=>{pause();stage=k;panel()},(stage===k?'on ':'')+(has?'has':''))
  }))
}
function panel(){
  $('shotPanel').hidden=!!sel;inspect().hidden=!sel;inspect().replaceChildren()
  $('return').hidden=!sel
  $('range').textContent=''
  $('merge').disabled=!!sel||index===0||P.lockV
  $('split').disabled=['track','fx'].includes(sel?.kind)
  for(const id of ['del','ripple','syncDel'])$(id).disabled=sel?.kind==='track'||(sel?.kind==='fx'&&id!=='del')
  if(groupActive()){
    $('split').disabled=$('syncDel').disabled=true
    return selectionPanel()
  }
  if(sel)return inspectItem()
  const s=shot()
  $('panel').textContent='导演分镜';$('range').textContent=span(index)
  stageTabs()
  $('draftTab').hidden=stage!=='draft';$('promptTab').hidden=stage!=='prompt'
  const m=$('mediaTab');m.hidden=!['image','video'].includes(stage);m.replaceChildren()
  $('form').scrollTop=0
  document.querySelectorAll('[data-k]').forEach(x=>x.value=s[x.dataset.k]||'')
  $('nearLyrics').textContent=linesAt(index).map(c=>c.text).join(' / ')||'＋ 在此镜添加词句'
  if(!m.hidden){
    const a=byID(s[stage])
    if(a){
      let n=el(stage==='video'?'video':'img');n.src=a.url;n.muted=true;n.controls=true
      m.append(n,el('small','',a.name))
      if(stage==='video')num(m,'视频入点（秒）',s.offset||0,v=>{remember();s.offset=lim(v,0,a.node.duration||7200);rebuild()})
    }else m.append(el('p','desc','本镜还没有'+mapStages[stage]+'。可拖入素材，静帧与动态各保留一份。'))
    const box=buttons(m)
    box.append(btn(a?'替换':'添加'+mapStages[stage],()=>pickMedia(stage),'on'))
    if(a)box.append(btn(s.use===stage?'✓ 预演中':'用于预演',()=>{remember();s.use=stage;rebuild()}),
      btn('移除',()=>{remember();delete s[stage];if(s.use===stage)s.use=s.video?'video':s.image?'image':'draft';rebuild()}))
    box.append(btn('改用文字预演',()=>{remember();s.use='draft';rebuild()}))
  }
}
function put(list,i=index){
  pause()
  let fs=[...list].filter(x=>/^(image|video)\//.test(x.type)).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}))
  let n=Math.min(fs.length,P.shots.length-i)
  if(!n)return msg('请选择图片或视频')
  if(fs.length>1&&!confirm('从 '+P.shots[i].num+' 起逐镜填入 '+n+' 个素材，覆盖相同阶段。继续？'))return
  remember()
  fs.slice(0,n).forEach((file,j)=>{
    const s=P.shots[i+j],kind=file.type.split('/')[0]
    if(s.gap)s.num=nextNum();s.use=kind;s[kind]=asset(file,file.name,kind);delete s.gap;if(kind==='video')s.offset=0
  })
  sel=null;stage=P.shots[i].use;frame=P.shots[i].start;rebuild()
}
let visible=[]
function sync(force=false){
  const i=at(frame)
  if(i!==index){index=i;highlight();if(!sel)panel()}
  const s=shot()
  $('now').textContent=title(s);$('time').textContent=fmt(frame);$('total').textContent=fmt(P.len)
  $('needle').style.left=Math.max(0,frame*px)+'px'
  $('cue').textContent=$('words').classList.contains('on')?(P.lines.find(c=>contains(c,frame))?.text||''):''
  let layers=[[s,1]]
  for(const j of [i,i+1]){
    let r=P.shots[j]
    if(!j||!r?.fx||r.fx.type==='note')continue
    const span=fxRange(P,j)
    if(!contains(span,frame))continue
    const t=(frame-span.start)/span.len
    layers=r.fx.type==='black'?[[s,Math.abs(1-2*t)]]:[[P.shots[j-1],1],[r,t]]
  }
  let next=[]
  for(const [q,alpha] of layers){
    const a=pic(q)
    let n=a?.node
    if(!n){
      n=cards.get(q)
      if(!n){n=el('div','card');cards.set(q,n)}
      if(force||!visible.includes(n))n.replaceChildren(el('small','',title(q)),document.createTextNode(q.gap?'':q.scene||'拖入图片或视频，或写下这一镜'))
    }
    n.style.opacity=alpha;n.style.zIndex=next.length
    if(!visible.includes(n))$('screen').insertBefore(n,$('cue'))
    if(a?.kind==='video'&&n.readyState>=1){
      let t=Math.max(0,(Math.min(frame,end(P.shots.indexOf(q))-1)-q.start)/f)+(drag?.op==='slip'&&drag.c===q?drag.preview/f:(q.offset||0))
      const fin=t>=n.duration-.02
      if(!playing||fin||frame<q.start||q!==s)n.pause()
      if(force||Math.abs(n.currentTime-t)>.105)try{n.currentTime=Math.min(t,Math.max(0,n.duration-.025))}catch{}
      if(playing&&q===s&&!fin&&frame>=q.start&&n.paused)n.play().catch(()=>{})
    }
    next.push(n)
  }
  visible.filter(n=>!next.includes(n)).forEach(n=>{n.pause?.();n.remove()});visible=next
}
const cards=new WeakMap()
function follow(){let x=frame*px,r=$('scroll');if(x<r.scrollLeft||x>r.scrollLeft+r.clientWidth-3)r.scrollLeft=Math.max(0,x-r.clientWidth*.18)}
function go(n){pause();frame=lim(n,0,P.len-1);sync(true);follow()}
function num(parent,label,value,fn,min=0,max=7200,step='any'){
  const l=el('label','',label),x=el('input')
  Object.assign(x,{type:'number',min,max,step,value})
  x.onchange=()=>{pause();if(x.value===''||!x.validity.valid){x.value=value;return msg('请输入 '+min+' 到 '+max+' 之间的有效数值')}fn(+x.value)}
  l.append(x);parent.append(l);return x
}
function buttons(parent){const n=el('div','actions');parent.append(n);return n}
function closeDlg(){$('dlg').close()}
function dialog(name,html,actions=[]){
  pause();$('subject').textContent=name;$('body').innerHTML=html;$('warn').textContent=''
  $('buttons').replaceChildren(btn('关闭',closeDlg),...actions)
  $('dlg').showModal()
}
function brief(i){
  const s=P.shots[i],fx=P.shots[i+1]?.fx
  return ['【'+title(s)+'】 '+span(i),'词句｜'+linesAt(i).map(c=>c.text).join(' / '),
    ...[...fields,['prompt','静帧提示词'],['videoPrompt','动态提示词']].map(([k,n])=>s[k]?n+'｜'+s[k]:''),
    ...['image','video'].map(k=>s[k]?mapStages[k]+'｜'+byID(s[k]).name:''),
    '预演｜'+(mapStages[s.use]||'文字'),fx?'转场｜'+fxLabels[fx.type]+' '+fxRange(P,i+1).len+' 帧 '+fx.note:'',
    '相邻镜头｜'+[P.shots[i-1],s,P.shots[i+1]].filter(Boolean).map(title).join(' → ')].filter(Boolean).join('\n')
}
function doc(all){return ['《'+P.title+'》 · 24 fps · 分:秒:帧','按单镜分别写静帧和动态提示词，保留 ★ 约束，后期备注单列。',all?P.shots.map((s,i)=>brief(i)).join('\n\n'):brief(index)].join('\n\n')}
function showBrief(){dialog('本镜分镜稿','<textarea id="draft" rows="14" readonly></textarea>',[btn('复制',copy,'accent')]);$('draft').value=doc(false)}
async function copy(){try{await navigator.clipboard.writeText(doc(false));if($('dlg').open)closeDlg();msg('已复制')}catch{if(!$('dlg').open)showBrief();$('draft').select()}}
