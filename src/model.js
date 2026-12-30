'use strict';
// All positions are integer timeline frames. Intervals are [start,end).
const clone=x=>JSON.parse(JSON.stringify(x))
const stop=c=>c.start+c.len
const contains=(c,t)=>c.start<=t&&t<stop(c)
const ordered=a=>a.sort((a,b)=>a.start-b.start)
const db=x=>10**(x/20)
const blank=(start,num)=>({start,num,title:'',offset:0})
const track=()=>({clips:[],gain:0,mute:false,solo:false,sync:false,lock:false})
const audioClip=(id,start,src,len)=>({id,start,src,len,gain:0,fi:0,fo:0,keys:[]})
function migrate(p,lookup){
  p.tracks=[track(),track()];p.lines=[];p.queue=[]
  if(p.audio)p.tracks[0].clips.push(audioClip(p.audio,0,Math.round(p.in*f),Math.min(p.len,Math.round((p.out-p.in)*f))))
  delete p.audio;delete p.in;delete p.out
  p.shots.forEach((s,i)=>{
    if(s.id){s.use=lookup(s.id).kind;s[s.use]=s.id;delete s.id}
    if(s.lyric)p.lines.push({start:s.start,len:(p.shots[i+1]?.start??p.len)-s.start,text:s.lyric})
    delete s.lyric
  })
  return p
}
function used(p){return [...new Set([...p.shots.flatMap(s=>[s.image,s.video]),...p.tracks.flatMap(t=>t.clips.map(c=>c.id))].filter(Boolean))]}
function eachAsset(p,fn){
  for(const s of p.shots)for(const kind of ['image','video'])if(s[kind])s[kind]=fn(s[kind],kind)
  for(const t of p.tracks)for(const c of t.clips)c.id=fn(c.id,'audio')
}
function normalizedKeys(c){
  const pts=new Map([[0,1],[c.len,1]])
  for(const [t,v] of c.keys) pts.set(t,v)
  return [...pts].sort((a,b)=>a[0]-b[0])
}
function level(c,t){
  const pts=normalizedKeys(c)
  let v=pts[0][1]
  for(let i=1;i<pts.length;i++){
    const [to,b]=pts[i],[from,a]=pts[i-1]
    if(t<=to){v=a+(b-a)*(t-from)/(to-from);break}
  }
  return v*(c.fi?Math.min(1,t/c.fi):1)*(c.fo?Math.min(1,(c.len-t)/c.fo):1)
}
function envelope(c){
  return [...new Set([0,c.fi,c.len-c.fo,c.len,...c.keys.map(k=>k[0])])].sort((a,b)=>a-b).map(t=>[t,level(c,t)])
}
function sample(points,t){
  for(let i=1;i<points.length;i++){
    const [a,x]=points[i-1],[b,y]=points[i]
    if(t<=b)return x+(y-x)*(t-a)/(b-a)
  }
  return points.at(-1)[1]
}
// Slice without altering the source file. Preserve any existing gain curve.
function part(c,a,b){
  const n={...c,start:c.start+a,len:b-a}
  if(c.id){
    n.src=c.src+a
    if(c.keys.length||c.fi||c.fo){
      const pts=envelope(c)
      n.keys=[[0,sample(pts,a)],...pts.filter(([t])=>t>a&&t<b).map(([t,v])=>[t-a,v]),[b-a,sample(pts,b)]]
      n.fi=n.fo=0
    }
  }
  return n
}
function removeTime(clips,a,b){
  const out=[]
  for(const c of clips){
    if(stop(c)<=a)out.push(c)
    else if(c.start>=b)out.push({...c,start:c.start-(b-a)})
    else{
      if(a>0&&c.start<a)out.push(part(c,0,a-c.start))
      if(stop(c)>b)out.push({...part(c,b-c.start,c.len),start:a})
    }
  }
  return out
}
function rippleStory(p,a,b){
  let out=[]
  p.shots.forEach((s,i)=>{
    const right=p.shots[i+1]?.start??p.len
    if(s.start<a)out.push(s)
    else if(right>b){
      const shift=Math.max(0,b-s.start)
      out.push({...s,start:Math.max(a,s.start-b+a),offset:(s.offset||0)+shift/f,fx:shift?undefined:s.fx})
    }
  })
  if(p.autoTailFrom)p.autoTailFrom=Math.max(1,p.autoTailFrom-Math.max(0,Math.min(b,p.autoTailFrom)-a))
  p.len=Math.max(1,p.len-(b-a))
  p.shots=out.length?out:[blank(0,'01')]
  delete p.shots[0].fx
}
function extend(p,to){
  if(to<=p.len)return
  p.autoTailFrom??=p.len
  if(!p.shots.at(-1).gap)p.shots.push({...blank(p.len,'—'),gap:true})
  p.len=to
}
// Only the portion from frame zero onwards plays. Retain the uncut clip for re-positioning.
function visibleClip(c){return c.start<0?part(c,-c.start,c.len):c}
function audioEnd(p){return Math.max(0,...p.tracks.map(t=>t.clips.length?stop(t.clips.at(-1)):0))}
function contentEnd(p){
  let n=Math.max(audioEnd(p),p.lines.length?stop(p.lines.at(-1)):0)
  for(let i=p.shots.length-1;i>=0;i--){
    const c=p.shots[i]
    if(!c.gap||c.fx||c.image||c.video){n=Math.max(n,p.shots[i+1]?.start??p.len);break}
  }
  for(const s of Array.isArray(p.sections)?p.sections:[])if(Number.isInteger(s?.b)&&s.b<=p.len)n=Math.max(n,s.b)
  return n
}
function trimEmptyTail(p,n){
  p.shots=p.shots.filter(s=>s.start<n)
  p.len=n
}
function settleTail(p){
  if(!p.autoTailFrom)return
  const n=Math.max(p.autoTailFrom,contentEnd(p))
  if(n<p.len)trimEmptyTail(p,n)
  if(p.len<=p.autoTailFrom)delete p.autoTailFrom
}
function parseLyrics(text){
  const timed=[],plain=[]
  const offset=Number(text.match(/\[offset:([+-]?\d+)\]/i)?.[1]||0)/1000
  for(const raw of text.split(/\r?\n/)){
    const tags=/\[(\d+):(\d{1,2}(?:[.:]\d+)?)\]/g
    const words=raw.replace(tags,'').trim()
    const stamps=[...raw.matchAll(tags)]
    if(!stamps.length&&words&&!/^\[\w+:.*\]$/.test(words))plain.push(words)
    for(const m of stamps)timed.push({start:Math.max(0,Math.round((60*Number(m[1])+Number(m[2].replace(':','.'))+offset)*f)),text:words})
  }
  const unique=[]
  for(const c of ordered(timed)){
    if(unique.at(-1)?.start===c.start){if(c.text)unique.at(-1).text=[unique.at(-1).text,c.text].filter(Boolean).join(' / ')}
    else unique.push(c)
  }
  return {timed:unique,plain}
}
// Map an LRC on the original song to the cut, repeated and reordered clips of one track.
function timeLyrics(timed,len,clips){
  let lines=[]
  for(const source of clips||[{start:0,src:0,len}]){
    const c=visibleClip(source)
    timed.forEach((l,i)=>{
      const a=Math.max(l.start,c.src),b=Math.min(timed[i+1]?.start??Infinity,c.src+c.len)
      if(l.text&&a<b)lines.push({start:c.start+a-c.src,len:b-a,text:l.text})
    })
  }
  return ordered(lines)
}
function fxRange(p,i){
  const s=p.shots[i],a=s.start
  const half=Math.min(Math.floor(s.fx.len/2),Math.floor((a-p.shots[i-1].start)/2),Math.floor(((p.shots[i+1]?.start??p.len)-a)/2))
  return {start:a-half,len:2*half}
}
function validate(p){
  const ok=b=>{if(!b)throw Error('工程时间或素材数据无效')}
  const int=t=>Number.isSafeInteger(t)&&t>=0
  ok(p.autoTailFrom===undefined||(int(p.autoTailFrom)&&p.autoTailFrom>0&&p.autoTailFrom<=p.len))
  ok(typeof p.title==='string'&&int(p.len)&&p.len>0&&p.len<=7200*f&&p.shots[0].start===0)
  ok(Array.isArray(p.tracks)&&p.tracks.length&&Array.isArray(p.lines)&&Array.isArray(p.queue))
  p.shots.forEach((s,i)=>{
    ok(int(s.start)&&s.start<p.len&&(!i||s.start>p.shots[i-1].start))
    if(s.fx)ok(i&&int(s.fx.len)&&['mix','black','note'].includes(s.fx.type))
    ok(!s.use||['image','video','draft'].includes(s.use))
  })
  for(const row of [...p.tracks,{clips:p.lines}]){
    ok(Array.isArray(row.clips))
    if(row.clips!==p.lines)ok(Number.isFinite(row.gain))
    let prev=-7200*f
    for(const c of row.clips){
      ok(Number.isSafeInteger(c.start)&&c.start>=prev&&int(c.len)&&c.len&&stop(c)>0&&stop(c)<=p.len)
      if(row.clips!==p.lines)ok(c.id&&int(c.src)&&Number.isFinite(c.gain)&&int(c.fi)&&int(c.fo)&&c.fi+c.fo<=c.len&&Array.isArray(c.keys)&&c.keys.every(([x,y])=>int(x)&&x<=c.len&&Number.isFinite(y)&&y>=0))
      else ok(typeof c.text==='string'&&!c.id)
      prev=stop(c)
    }
  }
}
