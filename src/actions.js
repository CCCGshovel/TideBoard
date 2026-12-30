function nextNum(){let n=1;while(P.shots.some(s=>s.num===pad(n)))n++;return pad(n)}
function split(){
  if(!sel){
    if(loop){loop=false;$('loop').classList.remove('on')}
    if(P.lockV)return msg('分镜轨已锁定')
    if(frame<=shot().start)return msg('请先定位到镜头中间')
    remember();P.shots.splice(index+1,0,blank(frame,nextNum()));stage='draft';rebuild()
    return
  }
  if(!['audio','line'].includes(sel.kind))return
  pause()
  const {obj:c,row}=sel,arr=rowClips(row),d=frame-c.start
  if(locked(row))return msg('轨道已锁定')
  if(frame===0||d<=0||d>=c.len)return msg('先点片段内部的切分位置')
  const a=part(c,0,d),b=part(c,d,c.len)
  if(row===-1){
    const chars=Array.from(c.text),k=Number(prompt('前半句保留几个字？共 '+chars.length+' 字',Math.max(1,Math.round(chars.length*d/c.len))))
    if(!(Number.isInteger(k)&&k>0&&k<chars.length))return msg('请在两个字之间拆分')
    a.text=chars.slice(0,k).join('');b.text=chars.slice(k).join('')
  }
  remember();arr.splice(arr.indexOf(c),1,a,b);sel.obj=b;rebuild()
}
function merge(){
  if(!index||P.lockV||sel)return
  pause();const s=shot(),p=P.shots[index-1]
  if((s.image||s.video||s.fx)&&!confirm('合并文字并保留前镜媒体，移除后镜媒体与两镜间过渡？'))return
  remember();for(const k of ['title',...fields.map(x=>x[0]),'prompt','videoPrompt'])p[k]=[p[k],s[k]].filter(Boolean).join(k==='title'?' / ':'\n')
  delete p.gap;P.shots.splice(index,1);rebuild()
}
function addFX(nearest=false){
  if(P.lockV)return msg('画面已锁定')
  if(P.shots.length<2)return msg('需至少两个镜头，按 S 切镜')
  let j=index+1
  if(index&&(j===P.shots.length||(nearest&&frame-shot().start<end(index)-frame)))j=index
  let s=P.shots[j];pause()
  if(s.start-P.shots[j-1].start<2||end(j)-s.start<2)return msg('过渡两侧至少需要各两帧')
  if(!s.fx){remember();s.fx={type:'mix',len:16,note:''}}
  frame=s.start;sel={kind:'fx',obj:s.fx,j};rebuild()
}
function syncRange(p,a,b,rows){
  if(rows.includes(-2))rippleStory(p,a,b)
  if(rows.includes(-1))p.lines=removeTime(p.lines,a,b)
  p.tracks.forEach((t,i)=>{if(rows.includes(i))t.clips=removeTime(t.clips,a,b)})
  if(rows.includes(-2))extend(p,Math.max(0,...p.tracks.map(t=>t.clips.length?stop(t.clips.at(-1)):0),p.lines.length?stop(p.lines.at(-1)):0))
}
function del(mode){
  pause()
  if(groupActive())return deleteSelection(mode)
  if(sel?.kind==='track')return
  if(sel?.kind==='fx'){
    if(P.lockV)return msg('画面已锁定')
    if(mode)return
    remember();delete P.shots[sel.j].fx;sel=null;return rebuild()
  }
  const row=sel?.row??-2,c=sel?.obj??shot(),a=Math.max(0,c.start),b=sel?stop(c):end(index)
  if(row===-2?P.lockV:locked(row))return msg('轨道已锁定')
  const rows=[row]
  if(mode===2){
    if(P.syncV&&!P.lockV&&row!==-2)rows.push(-2)
    if(P.syncT&&!P.lockT&&row!==-1)rows.push(-1)
    P.tracks.forEach((t,i)=>{if(t.sync&&!t.lock&&row!==i)rows.push(i)})
    if(!confirm('移除 '+fmt(a)+' – '+fmt(b)+' 并前移以下轨道的后续内容？\n'+rows.map(i=>i===-2?'分镜':i===-1?'词句':'A'+(i+1)).join('、')+'\n跨界音频会裁切，跨界歌词保留原文，请复核。'))return
  }
  remember()
  if(mode)syncRange(P,a,b,rows)
  else if(!sel)P.shots[index]={...blank(a,'—'),gap:true}
  else rowClips(row).splice(rowClips(row).indexOf(c),1)
  sel=null;frame=a;rebuild()
}
function copyPart(){
  if(!['audio','line'].includes(sel?.kind))return
  clipboard=clone(sel.obj);msg('已复制片段。定位到空隙后按 Ctrl+V')
}
function pastePart(repeat=false){
  const c=clone(repeat?sel.obj:clipboard)
  if(!c)return
  pause();c.start=repeat?stop(c):frame
  if(stop(c)>7200*f)return msg('超出工程长度上限')
  if(!c.id){
    if(P.lockT||!free(P.lines,c))return msg('词句轨已锁定或重叠')
    remember();P.lines.push(c);ordered(P.lines);extend(P,stop(c));sel={kind:'line',obj:c,row:-1};frame=c.start
  }else{
    const r=sel?.row>=0?sel.row:0
    remember();putSound(c,r)
    if(sel.row!==r)msg('目标处已有片段或已锁定，已放入新轨道')
  }
  rebuild()
}
function inspectItem(){
  const root=inspect(),{kind,obj:c,row,j}=sel
  const edit=fn=>{pause();remember();fn();rebuild()}
  const textField=(k,ph,n=3)=>{
    const x=el('textarea');x.placeholder=ph;x.rows=n;x.value=c[k]||'';root.append(x)
    let started=false;x.onfocus=pause;x.oninput=()=>{if(!started){remember();started=true}else if(localMode)touch();c[k]=x.value;timeline();sync(true)}
    x.onblur=()=>{started=false}
  }
  const add=(...b)=>buttons(root).append(...b)
  if(kind==='fx'){
    if(P.lockV){$('panel').textContent='镜间过渡';root.append(el('p','desc','请先解锁分镜轨'));return}
    $('panel').textContent='镜间过渡';$('range').textContent=fmt(P.shots[j].start)
    root.append(el('h4','',title(P.shots[j-1])+' → '+title(P.shots[j])))
    const x=el('select');for(const [k,v] of Object.entries(fxLabels))x.add(new Option(v,k))
    x.value=c.type;x.onchange=()=>edit(()=>c.type=x.value);root.append(x)
    num(root,'时长（偶数帧，居中于切点）',c.len,v=>edit(()=>c.len=v),2,240,2)
    root.append(el('p','desc','实际 '+fxRange(P,j).len+' 帧，限制在前后镜各一半以内。叠化会短暂借用相邻视频的首尾定帧。'))
    textField('note','特效做法、合成或剪辑备注')
    add(btn('预演切点',()=>{go(fxRange(P,j).start);start()}),btn('移除过渡',()=>del(0)))
    return
  }
  const t=P.tracks[row]
  if(kind==='track'){
    $('panel').textContent='A'+(row+1)+' · 音轨设置'
    const n=el('input');n.value=t.name||'';n.placeholder='轨道名称，例如 伴奏';n.onchange=()=>edit(()=>t.name=n.value);root.append(n)
    num(root,'整轨音量（dB）',t.gain,x=>edit(()=>t.gain=x),-60,12)
    root.append(el('p','desc','M 静音　S 独奏　◇ 锁定剪辑。勾选左侧方框后参与联动删除。'))
    add(btn('导入到此轨',()=>{pickRow=row;$('audioPick').click()}),btn('移除空轨',()=>{
      if(t.clips.length||P.tracks.length===1)return msg('需为空轨，且至少保留一条音轨')
      edit(()=>{P.tracks.splice(row,1);sel=null})
    }))
    return
  }
  $('panel').textContent=row<0?'词句编辑':'A'+(row+1)+' · 音频片段'
  $('range').textContent=fmt(c.start)+' – '+fmt(stop(c))
  if(locked(row)){root.append(el('p','desc','轨道已锁定，点轨道名旁的「锁」解锁。'));return}
  if(row<0)textField('text','输入词句')
  else root.append(el('h4','',byID(c.id).name))
  const grid=el('div','grid');root.append(grid)
  function move(n,r=row){if(!moveItem(c,row,r,n)){msg('目标重叠、轨道锁定或超出素材边界');panel()}}
  num(grid,'时间轴起点 · 秒',seconds(c.start),v=>move(adjust(c,'',ff(v)-c.start)),-7200)
  if(c.start<0){
    root.append(el('p','desc','零点前隐藏 '+(-c.start)+' 帧。向右拖动可恢复。'))
    add(btn('起点对齐 00:00',()=>move(adjust(c,'',-c.start))))
  }
  num(grid,'长度 · 秒',seconds(c.len),v=>move(adjust(c,'right',ff(v)-c.len)))
  if(row>=0){
    num(grid,'原曲入点 · 秒',seconds(c.src),v=>{if(ff(v)+c.len<=byID(c.id).frames)edit(()=>c.src=ff(v));else{panel();msg('片段超出原曲，请先缩短长度')}})
    num(grid,'原曲出点 · 秒',seconds(c.src+c.len),v=>move(adjust(c,'right',ff(v)-c.src-c.len)))
    num(grid,'片段音量 · dB',c.gain,v=>edit(()=>c.gain=v),-60,12)
    num(grid,'移动至音轨 A',row+1,v=>move(c,v-1),1,P.tracks.length,1)
    for(const [key,other,label] of [['fi','fo','淡入'],['fo','fi','淡出']])
      num(grid,label+' · 秒',seconds(c[key]),v=>edit(()=>c[key]=lim(ff(v),0,c.len-c[other])))
    add(btn('与前段交换',()=>swapSound(-1)),btn('与后段交换',()=>swapSound(1)))
    add(btn('与后段交叉淡化',()=>crossfade(c,row)),btn('紧接着重复',()=>pastePart(true)))
    const det=el('details');det.open=c.keys.length>0;root.append(det);det.append(el('summary','','音量关键帧 · '+c.keys.length))
    det.append(el('p','desc','选中后点击时间尺定位。关键帧相对片段音量生效，点间线性过渡。'))
    const vol=num(det,'相对增益（dB）',-6,()=>{},-60,12)
    buttons(det).append(btn('在播放头设点',()=>{
      const x=frame-c.start
      if(x<0||x>c.len||!vol.validity.valid)return msg('请定位到当前片段内并检查音量')
      edit(()=>{c.keys=c.keys.filter(k=>k[0]!==x);c.keys.push([x,db(+vol.value)]);c.keys.sort((a,b)=>a[0]-b[0])})
    }),btn('清空',()=>edit(()=>c.keys=[])))
    for(const [x,v] of c.keys){
      const r=buttons(det)
      r.append(btn(fmt(c.start+x)+'　'+(v?(20*Math.log10(v)).toFixed(1):'−∞')+' dB',()=>{go(c.start+x);vol.value=Math.max(-60,20*Math.log10(v))}),btn('×',()=>edit(()=>c.keys=c.keys.filter(k=>k[0]!==x))))
    }
  }else add(btn('在播放头拆句',split),btn('另加一句',addLine))
  add(btn('回到起点',()=>go(c.start)),btn('复制',copyPart),btn('粘贴到播放头',()=>pastePart()),btn('删除',()=>del(0)))
}
function addLine(){
  pause()
  if(P.lockT)return msg('词句已锁定')
  let c=P.lines.find(l=>contains(l,frame))
  if(!c){
    remember();c={start:frame,len:Math.min(end(index),P.lines.find(x=>x.start>frame)?.start??P.len)-frame,text:''}
    P.lines.push(c);ordered(P.lines)
  }
  choose({kind:'line',obj:c,row:-1});inspect().querySelector('textarea').focus()
}
function tap(){
  if(!P.queue.length)return
  if(groupActive())return msg('请先按 Esc 取消选区')
  if(P.lockT)return msg('词句轨已锁定')
  let prev=P.lines.at(-1)
  if(prev&&(frame===0||prev.start>=frame))return msg('新句起点需要在上一句之后')
  remember();if(prev)prev.len=frame-prev.start
  P.lines.push({text:P.queue.shift(),start:frame,len:P.len-frame})
  if(P.tapCuts&&!P.lockV){cutAt(frame);index=at(frame);list()}
  if(!sel)panel()
  timeline();sync()
}
function lyricDialog(value=''){
  if(P.lockT)return msg('词句轨已锁定')
  dialog('词句 · 从哪一拍开始？','<p>LRC 按时间码生成词句，可随指定音轨的剪切和重复重新对位。纯文本每行一句，也可以按句末标点分行。播放时按 T 打点，或先按时长均分。</p><textarea id="lyText" rows="6" placeholder="[00:01.20] 第一行&#10;[00:04.50] 第二行"></textarea><label>LRC 时间基准</label><select id="origin"><option value="-1">当前时间轴</option></select><label><input type="checkbox" id="align"> 同时在句首切镜（保留原有切点，新增镜头为空白）</label>',[
    btn('读文件',()=>$('lyPick').click()),btn('按标点分行',()=>{
      const box=$('lyText')
      if(parseLyrics(box.value).timed.length)return $('warn').textContent='LRC 使用时间码，无需按标点分行'
      box.value=box.value.replace(/([。！？；!?]+[”」』']?)[ \t]*/g,'$1\n').replace(/\n+/g,'\n').trim()
    }),btn('手写一句',()=>{closeDlg();addLine()}),btn('等分文本',()=>applyLines(true)),btn('导入 / 开始打点',()=>applyLines(false),'accent')])
  $('lyText').value=value
  P.tracks.forEach((t,i)=>{if(t.clips.length)$('origin').add(new Option('原曲 → A'+(i+1)+' 的剪辑顺序',i))})
}
function cutAt(n){
  if(n<=0||n>=P.len||P.shots.some(s=>s.start===n))return
  P.shots.splice(at(n)+1,0,blank(n,nextNum()))
}
function applyLines(even){
  const {timed,plain}=parseLyrics($('lyText').value)
  const r=+$('origin').value,align=$('align').checked
  if(!timed.length&&!plain.length)return $('warn').textContent='请先输入词句'
  if(align&&P.lockV)return $('warn').textContent='请先解锁分镜轨'
  if(timed.length&&even)return $('warn').textContent='已检测到时间码，请点「导入」'
  if(!timed.length&&plain.length>P.len)return $('warn').textContent='词句数量超过总帧数'
  const lines=timed.length?timeLyrics(timed,P.len,P.tracks[r]?.clips):even?plain.map((text,i)=>{
    const pos=j=>Math.floor(j*P.len/plain.length)
    return {text,start:pos(i),len:pos(i+1)-pos(i)}
  }):[]
  if(timed.length&&!lines.length)return $('warn').textContent='没有时间码落在所选范围'
  if((P.lines.length||P.queue.length)&&!confirm('替换当前词句轨和打点队列？可撤销。'))return
  remember();P.lines=lines;P.queue=lines.length?[]:plain;P.tapCuts=align
  if(align)for(const l of lines)cutAt(l.start)
  sel=null;closeDlg();rebuild()
}
function serialize(){
  validate(P)
  const ids=used(P),info=ids.map(id=>{
    const a=byID(id)
    return {id,name:a.name,kind:a.kind,size:a.blob.size,type:a.blob.type}
  })
  const meta=new TextEncoder().encode(JSON.stringify({v:'TIDE2',P,frame,info}))
  if(meta.length>16000000)throw Error('工程描述过大')
  const head=new DataView(new ArrayBuffer(4));head.setUint32(0,meta.length,true)
  return new Blob([head,meta,...ids.map(id=>byID(id).blob)])
}
function save(){
  pause()
  try{
    const blob=serialize()
    download(blob,'.tide');if(!localMode)setStatus('请确认下载')
    msg('请确认工程已下载 · '+(blob.size/1048576).toFixed(1)+' MB')
  }catch(e){msg('保存失败 · '+e.message)}
}
async function openFile(file){
  if(busy||!confirmLeave())return
  pause();busy=true
  const dlg=$('dlg')
  dialog('正在打开工程','正在读取素材与音频…')
  dlg.oncancel=e=>e.preventDefault();$('buttons').replaceChildren()
  try{
    const n=new DataView(await file.slice(0,4).arrayBuffer()).getUint32(0,true)
    if(n>16000000||n+4>file.size)throw Error()
    const j=JSON.parse(await file.slice(4,4+n).text()),p=j.P,map=new Map()
    if(!['TIDE1','TIDE2'].includes(j.v)||!Array.isArray(j.info))throw Error()
    let offset=4+n
    for(const x of j.info){
      if(!Number.isSafeInteger(x.size)||x.size<0||offset+x.size>file.size||map.has(x.id)||!['video','audio','image'].includes(x.kind)||typeof x.type!=='string'||typeof x.name!=='string')throw Error()
      map.set(x.id,asset(file.slice(offset,offset+x.size,x.type),x.name,x.kind))
      offset+=x.size
    }
    if(offset!==file.size)throw Error()
    if(j.v==='TIDE1')migrate(p,k=>byID(map.get(k)))
    eachAsset(p,(k,kind)=>{
      const id=map.get(k)
      if(byID(id)?.kind!==kind)throw Error()
      return id
    })
    validate(p)
    for(const id of used(p))if(byID(id).kind==='audio')await decode(byID(id))
    for(const t of p.tracks)for(const c of t.clips)if(c.src+c.len>byID(c.id).frames+1)throw Error()
    reset(p,Number.isInteger(j.frame)?j.frame:0,j.v==='TIDE1'?'已迁移 · 请另存':'已打开',null,'tide-import')
  }catch(e){collect();msg('工程无法打开，请检查文件完整性和音频格式')}
  finally{busy=false;dlg.oncancel=null;closeDlg()}
}
function durationDialog(){
  const content=contentEnd(P),music=audioEnd(P)
  function set(n){
    $('warn').textContent=''
    $('dur').value=seconds(n)
    preview()
  }
  function read(){
    const raw=String($('dur').value).trim()
    if(/^\d+(\.\d+)?$/.test(raw))return ff(raw)
    const match=raw.match(/^(\d+):([0-5]?\d)(?::(\d{1,2}))?$/)
    if(match&&+(match[3]||0)<f)return (+match[1]*60 + +match[2])*f + +(match[3]||0)
    return NaN
  }
  function preview(){
    const n=read()
    $('durPreview').textContent=!(n>=1&&n<=7200*f)?'请输入秒数或 分:秒:帧（24 fps）':
      '新片尾 '+fmt(n)+' · '+n+' 帧　'+(n<content?'会裁切内容，请核对':n<P.len?'只去掉空白':n>P.len?'补空白镜':'当前时长')
  }
  dialog('工程总时长','<p>当前 '+fmt(P.len)+'　内容末尾 '+(content?fmt(content):'暂无')+'　音频末尾 '+(music?fmt(music):'暂无')+'</p><label>总时长（秒或 分:秒:帧）<input id="dur" autocomplete="off"></label><p id="durPreview" class="mint"></p><div id="durQuick" class="actions"></div><p>保留分镜、词句、音轨和命名段落。手动缩短至内容中间需要确认。可用 Ctrl+Z 撤销。</p>',[
    btn('应用',()=>{
      const n=read()
      if(!(n>=1&&n<=7200*f))return $('warn').textContent='请输入 1 帧到 2 小时之间的时长，帧数为 00–23'
      if(n===P.len)return closeDlg()
      if(n<P.len){
        const affected=(P.lockV&&P.shots.some((s,i)=>(!s.gap||s.fx)&&end(i)>n))||
          (P.lockT&&P.lines.some(c=>stop(c)>n))||P.tracks.some(t=>t.lock&&t.clips.some(c=>stop(c)>n))
        if(affected)return $('warn').textContent='片尾有锁定的内容，请先解锁对应轨道'
        if(n<content&&!confirm('裁掉 '+fmt(n)+' 及其后的内容，包括超出范围的段落标记？可撤销。'))return
      }
      remember()
      if(n<P.len){
        syncRange(P,n,P.len,[-2,-1,...P.tracks.map((_,i)=>i)])
        if(Array.isArray(P.sections))P.sections=P.sections.filter(s=>s&&s.a<n).map(s=>({...s,b:Math.min(n,s.b)}))
        if(localMode&&readMarks?.b>n)readMarks=null
      }else extend(P,n)
      delete P.autoTailFrom
      sel=null;closeDlg();rebuild()
    },'accent')])
  const trim=btn('去掉片尾空白',()=>set(content),'on')
  trim.disabled=!content||content>=P.len
  const audio=btn('到音频末尾',()=>set(music))
  audio.disabled=!music
  $('durQuick').append(trim,btn('到播放头（含当前帧）',()=>set(frame+1)),audio)
  $('dur').oninput=preview
  $('dur').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('buttons').lastElementChild.click()}}
  set(P.len)
}
function createProject(){
  dialog('新建分镜','<label>工程名<input id="newTitle" value="未命名"></label><label>时长（秒）<input id="length" type="number" value="30" min="0.04" max="7200"></label><p>也可以直接拖入音乐，选择「用选段新建工程」。</p>',[
    btn('恢复示例',()=>{if(confirmLeave()){closeDlg();demo()}}),
    btn('新建',()=>{
      const len=ff($('length').value)
      if(!len||len<1||len>7200*f)return $('warn').textContent='请检查时长'
      if(!confirmLeave())return
      closeDlg();reset(migrate({title:$('newTitle').value,shots:[blank(0,'01')],len},byID))
    },'accent')])
}
function guide(){
  dialog('潮汐 · 粗剪速查','<b>本地版 · 项目与讨论</b><p>使用本地启动器时，工程自动保存到 Projects。Ctrl+S 另存完整 .tide。I / O 标记讨论区间，点「区间」可命名。点「导演讨论」复制只读链接。</p><b>时间轴</b><p>点预览区「总时长」可去掉片尾空白。Alt + 滚轮以指针为中心缩放，Ctrl + 滚轮横移。按 N 开关吸附，拖动时按 Shift 暂停吸附。音频和词句可拖过零点，向右拖可找回隐藏内容。过零的分镜组从零点裁入。</p><b>外滑 · Y</b><p>在音频或用于预演的视频上左拖取更晚的部分，右拖取更早的部分。保持时间轴位置、时长和切点。左右键微调一帧，Shift 微调五帧。片段占满素材时请先裁短。</p><b>前向 A / 后向 Shift+A</b><p>点片段，选它及同方向未锁定轨道上的内容。跨过起点或终点的长段不动。按住 Shift 点击只选本轨。拖动高亮片段，或在右侧输入移动帧数。V 回普通选择，Esc 清除。拖动中 Esc 可取消本次移动。</p><b>开始</b><p>拖入音乐，用选段新建工程，或加入现有音轨。空格播放，左右键逐帧，按住 Shift 每次一秒。时间码为分、秒、帧。</p><b>分镜与过渡</b><p>点画面轨，按 S 新开一镜，拖切点调时长。点左侧镜头，分别填写草稿、提示词并放入静帧和动态。视频静音，超长部分裁掉，不足补末帧。选前镜添加过渡，点橙色块编辑。</p><b>词句</b><p>导入 LRC，或把每行一句的文本粘贴进去。按空格播放，每到句首按 T。最后一句默认持续到片尾。点词句中间按 S，指定前半句字数。</p><b>音频</b><p>点片段后用时间尺定位，S 切开。可拖动、跨轨、拖两端裁切。Ctrl+C / V 复制粘贴。淡化中的片段切开后转为音量关键帧。点击轨道名设置整轨音量。</p><b>删除与备份</b><p>Delete 留空，Shift+Delete 仅当前轨前移。联动删除包含当前轨及勾选的未锁定轨。Ctrl+Z 撤销，Ctrl+Shift+Z 重做。Ctrl+S 保存包含原素材的工程副本，退出前请确认已下载。</p>')
}
let pickRow=0
function pickMedia(k){
  pause();$('mediaPick').accept=['image','video'].includes(k)?k+'/*':'image/*,video/*';$('mediaPick').click()
}
for(const [id,fn] of Object.entries({
  help:guide,duration:durationDialog,fresh:createProject,open:()=>$('loadPick').click(),save,
  export:()=>download(new Blob(['\uFEFF',doc(true)],{type:'text/plain;charset=utf-8'}),'.txt'),
  brief:showBrief,copy,bulk:()=>pickMedia(),return:()=>choose(null),
  nearLyrics:()=>{
    const c=linesAt(index)[0]
    if(c)choose({kind:'line',obj:c,row:-1});else addLine()
  },
  words:()=>{$('words').classList.toggle('on');sync()},
  safe:()=>$('screen').classList.toggle('wide',$('safe').classList.toggle('on')),
  prev:()=>jump(-1),next:()=>jump(1),play:start,screen:start,
  loop:()=>{pause();loop=$('loop').classList.toggle('on')},
  music:()=>{pickRow=sel?.row>=0?sel.row:0;$('audioPick').click()},
  lyrics:()=>lyricDialog(),track:()=>{
    pause();remember();P.tracks.push(track());choose({kind:'track',row:P.tracks.length-1})
    $('scroll').scrollTop=$('scroll').scrollHeight
  },
  split,merge,effect:()=>addFX(),del:()=>del(0),ripple:()=>del(1),syncDel:()=>del(2),
  undo:()=>back(),redo:()=>back(true),fit:()=>{$('zoom').value=0;$('scroll').scrollLeft=0;timeline()},tap,
  finishTap:()=>{if(confirm('丢弃尚未打点的词句？已打点的内容会保留。')){pause();remember();P.queue=[];timeline()}}
}))click(id,fn)
function jump(d){sel=null;go(P.shots[lim(index+d,0,P.shots.length-1)].start);panel();timeline()}
for(const x of document.querySelectorAll('[data-k],#project')){
  let started=false
  x.onfocus=pause;x.onblur=()=>{started=false}
  x.oninput=()=>{
    if(!started){remember();started=true}else if(localMode)touch()
    if(x.id==='project'){P.title=x.value;return}
    const k=x.dataset.k,s=shot(),gap=s.gap
    if(gap){delete s.gap;s.num=nextNum();document.querySelector('[data-k="num"]').value=s.num}
    s[k]=x.value
    if(gap||['num','title'].includes(k)){list();timeline()}
    stageTabs();sync(true)
  }
}
$('zoom').oninput=()=>{timeline();follow()}
window.onresize=()=>{if(P){timeline();follow()}}
for(const [id,fn] of Object.entries({
  mediaPick:fs=>put(fs),loadPick:fs=>openFile(fs[0]),audioPick:fs=>importSound(fs[0],pickRow),
  lyPick:async fs=>{$('lyText').value=await fs[0].text()}
}))$(id).onchange=e=>{const fs=[...e.target.files];e.target.value='';if(fs.length)fn(fs)}
document.ondragover=e=>e.preventDefault()
document.ondrop=async e=>{
  e.preventDefault()
  const fs=[...e.dataTransfer.files],a=fs[0]
  if(!a||busy||$('dlg').open)return
  if(/\.tide$/i.test(a.name))return openFile(a)
  if(/\.(lrc|txt)$/i.test(a.name))return lyricDialog(await a.text())
  const row=e.target.closest('[data-row]'),n=e.target.closest('[data-i]')
  if(a.type.startsWith('audio/')||/\.(mp3|wav|m4a|ogg|flac)$/i.test(a.name))return importSound(a,row?+row.dataset.row:0,row?snapDrop(pos(e),e):frame)
  put(fs,n?+n.dataset.i:index)
}
document.onkeydown=e=>{
  if(e.key==='Escape'&&drag?.c&&!drag.op){e.preventDefault();drag=null;panel();timeline();return}
  if(e.key==='Escape'&&drag?.op){e.preventDefault();finishToolDrag(true);return}
  if(e.isComposing||busy||drag||$('dlg').open)return
  const mod=e.ctrlKey||e.metaKey,k=e.key.toLowerCase()
  if(mod&&k==='s'){e.preventDefault();save();return}
  if(e.target.matches('textarea,input:not([type=range]):not([type=checkbox]),select'))return
  if(localMode&&!mod&&!e.altKey&&['i','o'].includes(k)){e.preventDefault();markPoint(k);return}
  if(!mod&&!e.altKey&&k==='n'){e.preventDefault();if(!e.repeat)toggleSnap();return}
  if(toolKeys(e,k,mod))return
  const cmd=mod?{z:()=>back(e.shiftKey),y:()=>back(true),c:copyPart,v:()=>pastePart()}[k]:
    {' ':start,s:split,t:tap,delete:()=>del(e.shiftKey?1:0),arrowleft:()=>go(frame-(e.shiftKey?f:1)),arrowright:()=>go(frame+(e.shiftKey?f:1)),home:()=>go(0),end:()=>go(P.len-1),escape:()=>choose(null)}[k]
  if(typeof cmd==='function'&&!e.altKey){e.preventDefault();if(!e.repeat||k.startsWith('arrow'))cmd()}
}
function demo(){let shots=[],start=0;
function add(num,t,n,scene,why,must,src,edit=''){let s={...blank(start,num),title:t,scene,why,must,edit};start+=n;if(src){let [name,data]=pack[src],video=src==='vid';let bytes=Uint8Array.from(atob(data),ch=>ch.charCodeAt(0));s.id=asset(new Blob([bytes],{type:video?'video/webm':'image/webp'}),name,video?'video':'image')}shots.push(s)}
add('03','定场',48,'固定远景，先看清空间。','建立方向感。','留出画面边缘。','03');
add('04','入画',48,'主体从左侧进入。','引导视线。','移动方向保持一致。','04');
add('05','细节',24,'切到手里的物件。','交代线索。','主体清晰。','05');
add('07','停顿',19,'动作短暂停住。','留出反应时间。','暂停后再切。','07');
add('06','转场',36,'用相同形状衔接两个场景。','进入另一段时间。','对齐物件位置。','06','试试在重拍硬切。');
add('06A','待配图 A',36,'拖入第一张图，试试近景。','引出动作。','视线朝右。');
add('06B','待配图 B',48,'拖入第二张图，试试反打。','回应上一镜。','对齐视线。',null,'可单独调整切点。');
add('08','反应',36,'回到原场景。','建立对照。','人物位置稳定。','08');
add('09','空镜',60,'在固定机位停留片刻。','留出呼吸。','保持安静。','09');
add('10','节拍',24,'短镜头接入。','强调节拍。','切在动作上。','10');
add('11','呼应',36,'再次出现同一件物品。','回收线索。','保留位置。','11');
add('12–13','视频测试',120,'观察下方标线从左到右移动。','检验视频预览。','保留五秒。','vid');
shots[6].frame='主体偏左。';shots[6].motion='先停顿，再回应。';shots[6].ref='对照上一镜的轴线。';
reset(migrate({title:'潮汐 · 剪辑练习',shots,len:start},byID),0,'示例 · 无配乐',null,'demo')}
demo()
function download(blob,ext){let link=el('a'),url=URL.createObjectURL(blob);link.href=url;link.download=(P.title||'分镜').replace(/[\\/:*?"<>|]/g,'_')+ext;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
function swapSound(dir){
  pause()
  const {obj:c,row}=sel,arr=rowClips(row),other=arr[arr.indexOf(c)+dir]
  if(!other||locked(row))return msg('此方向没有可交换的相邻片段')
  const [a,b]=dir<0?[other,c]:[c,other],gap=b.start-stop(a)
  if(a.start+b.len<=0)return msg('交换后片段完全位于零点前，请先右移')
  remember();b.start=a.start;a.start=stop(b)+gap
  ordered(arr);frame=c.start;rebuild()
}
