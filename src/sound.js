// One clock for the whole mix; source buffers are shared by all uses of a file.
let ac,playingNodes=[],epoch=0,last=0,until=0,token=0
const context=()=>ac??=new AudioContext()
async function decode(a){
  if(a.buf)return
  const b=await context().decodeAudioData(await a.blob.arrayBuffer())
  a.buf=b;a.frames=Math.ceil(b.duration*f)
  const stride=Math.ceil(b.sampleRate/120),data=new Float32Array(Math.ceil(b.length/stride))
  for(let ch=0;ch<b.numberOfChannels;ch++){
    const samples=b.getChannelData(ch)
    for(let i=0;i<samples.length;i+=4){const j=Math.floor(i/stride);data[j]=Math.max(data[j],Math.abs(samples[i]))}
  }
  a.peaks=data;a.rate=b.sampleRate/stride
}
function pause(){
  token++;playing=false;cancelAnimationFrame(last);$('play').textContent='▶'
  for(const n of playingNodes){try{n.stop()}catch{} n.disconnect()}
  playingNodes=[];visible.forEach(n=>n.pause?.())
}
function schedule(ctx,p,atFrame,limit,clock,bank){
  const only=p.tracks.some(t=>t.solo),nodes=[]
  for(const t of p.tracks){
    if(t.mute||(only&&!t.solo))continue
    for(const c of t.clips){
      const a=Math.max(c.start,atFrame),b=Math.min(stop(c),limit)
      if(a>=b)continue
      const offset=a-c.start,when=clock+a/f
      const src=ctx.createBufferSource(),trim=ctx.createGain(),gain=trim.gain
      src.buffer=bank.get(c.id).buf
      src.connect(trim);trim.connect(ctx.destination)
      const env=envelope(c),volume=db(t.gain+c.gain)
      gain.setValueAtTime(volume*sample(env,offset),when)
      for(const [x,v] of env)if(x>offset)gain.linearRampToValueAtTime(volume*v,clock+(c.start+x)/f)
      src.start(when,(c.src+offset)/f,(b-a)/f);nodes.push(src)
    }
  }
  return nodes
}
async function start(){
  if(playing)return pause()
  const id=++token
  if(frame>=P.len-1)frame=loop?shot().start:0
  try{
    const ctx=context();await ctx.resume();if(token!==id)return
    until=loop?end(at(frame)):P.len
    epoch=ctx.currentTime+.035-frame/f
    playingNodes=schedule(ctx,P,frame,until,epoch,files)
    playing=true;$('play').textContent='Ⅱ';sync(true);last=requestAnimationFrame(tick)
  }catch(e){pause();msg('无法启动音频：'+e.message)}
}
function tick(){
  if(!playing)return
  const t=Math.max(frame,Math.floor((ac.currentTime-epoch)*f))
  if(t>=until){
    pause();frame=until-1;sync(true)
    if(loop){frame=shot().start;start()}
    return
  }
  if(t!==frame){frame=t;sync();follow()}
  last=requestAnimationFrame(tick)
}
function meter(canvas,c,w){
  const a=byID(c.id),ctx=canvas.getContext('2d')
  const width=canvas.width=Math.min(5000,Math.max(2,Math.ceil(w))),h=canvas.height=42
  const env=envelope(c),scale=db(c.gain)
  const ratio=c.len/width
  ctx.fillStyle='#77e3c0'
  for(let x=0;x<width;x+=2){
    const t=x*ratio,k=(c.src+t)*a.rate/f
    let high=0
    for(let i=Math.floor(k);i<k+2*ratio*a.rate/f;i++)high=Math.max(high,a.peaks[i]||0)
    const y=Math.min(20,Math.max(1,high*24*scale*sample(env,t)))
    ctx.fillRect(x,h/2-y,1.5,2*y)
  }
  ctx.strokeStyle='#ffcb83';ctx.lineWidth=1.6;ctx.beginPath()
  for(const [t,v] of env)ctx.lineTo(t/ratio,39-34*Math.min(1,v*scale))
  ctx.stroke()
}
const free=(clips,c,ignore)=>clips.every(x=>x===ignore||stop(x)<=c.start||stop(c)<=x.start)
function putSound(c,row){
  let t=P.tracks[row]
  if(!t||t.lock||!free(t.clips,c)){t=track();P.tracks.push(t);row=P.tracks.length-1}
  t.clips.push(c);ordered(t.clips);extend(P,stop(c))
  sel={kind:'audio',obj:c,row};frame=c.start
}
async function importSound(file,row=0,where=frame){
  if(busy)return
  pause();busy=true
  const id=asset(file,file.name,'audio'),a=byID(id)
  try{
    dialog('读取音频','解码波形中…')
    await decode(a)
    if(!$('dlg').open){collect();return}
    $('subject').textContent='添加音频片段'
    $('body').innerHTML='<div id="aname" class="ell"></div><audio controls id="audition"></audio><div class="grid"><label>原曲入点（秒）<input id="ain" type="number" min="0" value="0" step="0.01"></label><label>原曲出点（秒）<input id="aout" type="number" step="0.01"></label></div><div class="actions"><button id="inNow">从试听处开始</button><button id="outNow">到试听处结束</button></div><label>目标轨道</label><select id="dest"></select><label>放置方式</label><select id="method"><option value="here">从播放头开始</option><option value="zero">从时间轴起点开始</option><option value="append">接到此音轨末尾</option><option value="new">用选段新建工程</option></select><p>同轨重叠时另建音轨。超出画面部分会补空白镜。视频原声默认静音。</p>'
    $('aname').textContent=file.name;$('audition').src=a.url;$('aout').value=a.buf.duration.toFixed(4)
    $('inNow').onclick=()=>$('ain').value=sec($('audition').currentTime)
    $('outNow').onclick=()=>$('aout').value=sec($('audition').currentTime)
    P.tracks.forEach((t,i)=>{const o=new Option('A'+(i+1)+'  '+(t.name||''),i);o.disabled=!!t.lock;$('dest').add(o)})
    $('dest').add(new Option('＋ 新音轨',-1));$('dest').value=P.tracks[row]?.lock?-1:row
    $('buttons').append(btn('放入时间轴',()=>{
      const trackNo=+$('dest').value,mode=$('method').value
      const src=ff($('ain').value),b=Math.min(a.frames,ff($('aout').value))
      const t=mode==='here'?where:mode==='append'?stop(P.tracks[trackNo]?.clips.at(-1)||{start:0,len:0}):0
      if(!(src>=0&&b>src&&t+b-src<=7200*f))return $('warn').textContent='请检查入点、出点，工程不能超过 2 小时。'
      const c=audioClip(id,t,src,b-src)
      if(mode==='new'){
        if(!confirmLeave())return
        reset({title:a.name.replace(/\.[^.]+$/,''),shots:[blank(0,'01')],len:c.len,tracks:[{...track(),clips:[c]},track()],lines:[],queue:[]},0,'新工程',null,'audio-import')
        sel={kind:'audio',obj:c,row:0};touch()
      }else{remember();putSound(c,trackNo)}
      closeDlg();rebuild()
    },'accent'))
    $('dlg').onclose=()=>{$('audition')?.pause();$('dlg').onclose=null;collect()}
  }catch(e){closeDlg();collect();msg('无法解码音频，请尝试 MP3 或 WAV')}
  finally{busy=false}
}
function crossfade(c,row){
  pause()
  const t=P.tracks[row],next=t.clips[t.clips.indexOf(c)+1]
  if(!next||t.lock)return msg('请先在同一轨道上放好后一段')
  const n=ff(prompt('交叉淡化秒数（后一段移至新轨，与当前段尾部重叠。其余片段位置不变）','0.5'))
  if(!(n>=1&&n<=Math.min(c.len-c.fi,next.len-next.fo)))return msg('时长无效或与已有淡化冲突')
  if(stop(next)<=n)return msg('交叉淡化会使片段完全移出工程')
  remember();t.clips.splice(t.clips.indexOf(next),1)
  c.fo=n;next.fi=n;next.start=stop(c)-n
  P.tracks.push({...t,name:'交叉淡化',clips:[next]});frame=next.start;rebuild()
}
