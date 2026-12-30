// Run the single-file app with a minimal DOM. No external packages.
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const assert = require('node:assert/strict')

class Element {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase()
    this.classList = { add() {}, remove() {}, toggle() {}, contains() { return false } }
    this.children = []
    this.style = {}
    this.dataset = {}
    this.parentElement = { clientWidth: 900, clientHeight: 440 }
    this.clientWidth = 950
    this.scrollLeft = 0
    this.value = ''
  }
  append(...items) { this.children.push(...items) }
  replaceChildren(...items) { this.children = items }
  scrollIntoView() {}
  pause() {}
  remove() {}
  removeAttribute() {}
  insertBefore() {}
  load() {}
  setPointerCapture(){}
  getBoundingClientRect(){return {left:0}}
  querySelectorAll(){return []}
  querySelector(tag){return this.children.find(n=>n.tagName===tag.toUpperCase())}
  setAttribute(k,v){this[k]=v}
  showModal(){this.open=true}
  close(){this.open=false}
  add(){}
  getContext(){return {lineTo(){},beginPath(){},stroke(){},fillRect(){}}}
}

const nodes = Object.create(null)
const document = {
  getElementById: id => nodes[id] ??= new Element(),
  createElement: tag => new Element(tag),
  createTextNode: text => text,
  querySelectorAll: () => [],
  querySelector: () => null
}
const ctx = vm.createContext({
  Option:Element, document, window: {}, onbeforeunload: null, Image: Element, Element,
  Blob, URL, atob, TextEncoder, console, confirm: () => true,
  setTimeout() {}, clearTimeout() {}, cancelAnimationFrame() {}
})
const run = code => vm.runInContext(code, ctx)
const html = fs.readFileSync(path.join(__dirname, 'dist','TideBoard.html'), 'utf8')
for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) run(m[1])

function snapshot(){
  return JSON.parse(run('JSON.stringify(P,(k,v)=>["id","video","image"].includes(k)?byID(v)?.name:v)'))
}
async function verify(){
  const orig=snapshot()
  assert.equal(orig.len,535)
  assert.equal(orig.shots.length,12)
  assert.equal(run('files.size'),10)
  run('go(24);split();merge();back();back()')
  assert.deepEqual(snapshot(),orig)
  run('addFX();go(47)')
  assert.equal(run('visible.length'),2)
  run('del(0);go(33);var packed=serialize();split()')
  await run('openFile(packed)')
  assert.deepEqual(snapshot(),orig)
  assert.equal(run('frame'),33)
  assert.equal(run('undo.length'),0)
  run('var clip={...audioClip("a",12,30,96),fi:24,fo:10,keys:[[33,0.5]]}')
  for(const cut of [1,12,24,45,93]){
    run('var cut='+cut+',a1=part(clip,0,cut),a2=part(clip,cut,96)')
    assert.equal(run('a2.src'),30+cut)
    assert(run('Array.from({length:97},(_,i)=>Math.abs(sample(envelope(clip),i)-(i<cut?sample(envelope(a1),i):sample(envelope(a2),i-cut)))<1e-8).every(Boolean)'))
  }
  run('var rem=removeTime([clip],24,48)')
  assert.equal(run('JSON.stringify(rem.map(c=>[c.start,c.src,c.len]))'),'[[12,30,12],[24,66,60]]')
  run('var times=parseLyrics("[00:01.00][00:05]a\\n[00:03]b").timed')
  assert.equal(run('JSON.stringify(timeLyrics(times,72,[audioClip("a",0,72,48),audioClip("a",48,24,24)]))'),'[{"start":0,"len":48,"text":"b"},{"start":48,"len":24,"text":"a"}]')
  run('var starts=[],ramps=[],clockCtx={createBufferSource(){return {connect(){},start(...args){starts.push(args)}}},createGain(){return {connect(){},gain:{setValueAtTime(...args){ramps.push(args)},linearRampToValueAtTime(...args){ramps.push(args)}}}}}')
  run('var mix={tracks:[{...track(),clips:[clip]},{...track(),clips:[clip],solo:true}]};schedule(clockCtx,mix,24,72,2,new Map([["a",{buf:{}}]]))')
  assert.equal(run('JSON.stringify(starts)'),'[[3,1.75,2]]')
  assert.equal(run('ramps[0][1]'),3)
  assert.equal(run('ramps[0][0]'),run('sample(envelope(clip),12)'))
  run('P.tracks[0].clips=[clone(clip)];P.tracks[1].clips=[clone(clip)];syncRange(P,24,48,[0,-2]);validate(P)')
  assert.equal(run('P.len'),511)
  assert.equal(run('P.tracks[0].clips.length'),2)
  assert.equal(run('P.tracks[1].clips[0].len'),96)

  // UI flow with simulated decoded PCM. No copyrighted media or network access.
  ctx.prompt=()=>'.25'
  ctx.AudioContext=class{
    async decodeAudioData(){
      return {duration:4,numberOfChannels:1,sampleRate:8000,length:32000,getChannelData:()=>new Float32Array(32000)}
    }
  }
  run('demo()')
  await run("importSound(Object.assign(new Blob(['test']),{name:'fixture.wav'}))")
  run("$('method').value='here';$('buttons').children.at(-1).onclick();validate(P)")
  assert.equal(run('sel.obj.len'),96)
  run('go(24);split();go(48);split();swapSound(-1);validate(P)')
  assert.equal(run('P.tracks[0].clips[1].src'),48)
  run('del(0);validate(P)')
  assert.equal(run('P.tracks[0].clips[1].start'),72)
  run("back();choose({kind:'audio',row:0,obj:P.tracks[0].clips[1]});del(1)")
  assert.equal(run('P.tracks[0].clips[1].start'),24)
  run("choose({kind:'audio',row:0,obj:P.tracks[0].clips[0]});crossfade(sel.obj,0);validate(P)")
  assert.equal(run('P.tracks[2].clips[0].start'),18)
  assert.equal(run('P.tracks[2].clips[0].fi'),6)
  run("choose(null);go(0);P.queue=['abc','def'];P.tapCuts=true;tap();go(30);tap();validate(P)")
  assert.equal(run('P.shots[1].start'),30)
  ctx.prompt=()=>'1'
  run("choose({kind:'line',row:-1,obj:P.lines[0]});go(10);split();validate(P)")
  assert.equal(run('P.lines.map(c=>c.text).join()'),'a,bc,def')
  run("choose(null);addFX();P.shots[0].prompt='example';P.shots[0].video=P.shots.at(-1).video;var full=serialize()")
  const edited=snapshot()
  run('demo()')
  await run('openFile(full)')
  assert.deepEqual(snapshot(),edited)
  await run('openFile(full.slice(0,full.size-1))')
  assert.deepEqual(snapshot(),edited)
  run("durationDialog();$('dur').value=1;$('buttons').children.at(-1).onclick();validate(P)")
  assert.equal(run('P.len'),24)
  run("back();P.syncT=true;P.tracks[2].sync=true;P.tracks[2].lock=true;choose({kind:'audio',row:0,obj:P.tracks[0].clips[0]});del(2);validate(P)")
  assert.equal(run('P.lines[0].len'),6)
  assert.equal(run('P.tracks[2].clips[0].start'),18)
  // Replay pointer and keyboard edits against timeline items generated by timeline().
  await run('openFile(full)')
  run(`
    function key(k,shiftKey=false){
      document.onkeydown({key:k,shiftKey,preventDefault(){},target:{matches:()=>false}})
    }
    function press(row,k,at,shiftKey=false){
      const lane=$('strip').children.find(n=>n.dataset.lane===row)
      const node=lane.children.find(n=>row===-2?n.dataset.i===k:n.dataset.clip===k)
      if(!node)throw Error('block missing')
      node.closest=q=>q==='[data-lane]'?lane:q==='[data-clip]'&&row!==-2||q==='[data-i]'&&row===-2?node:null
      const event={target:node,clientX:at*px+.01,clientY:0,button:0,pointerId:1,shiftKey}
      $('strip').onpointerdown(event)
      return event
    }
    function movePointer(e,dx,release=true){
      const ev={...e,clientX:e.clientX+dx*px}
      $('strip').onpointermove(ev)
      if(release){$('strip').onpointerup(ev);$('strip').onlostpointercapture()}
    }
    var u=undo.length;key('y');var ev=press(0,0,10);movePointer(ev,-6,false)
  `)
  assert.equal(run('drag.preview'),6)
  assert.equal(run('sel.obj.src'),0)
  run("key('Escape');validate(P)")
  assert.deepEqual(snapshot(),edited)
  assert.equal(run('undo.length'),0)
  run("movePointer(press(0,0,10),-6);validate(P)")
  assert.deepEqual(snapshot().tracks[0].clips[0],{...edited.tracks[0].clips[0],src:6})
  assert.equal(run('undo.length'),1)
  run("key('ArrowLeft',true)")
  assert.equal(run('sel.obj.src'),11)
  run("movePointer(press(0,0,10),-500)")
  assert.equal(run('sel.obj.src'),72)
  run("movePointer(press(0,0,10),500)")
  assert.deepEqual(snapshot(),edited)
  run(`
    P.shots[0].use='video';var vid=pic(P.shots[0]).node
    vid.duration=5;vid.readyState=2
    movePointer(press(-2,0,11),-17)
    validate(P)
  `)
  assert.equal(run('shot().offset'),17/24)
  assert.equal(run('end(0)'),30)
  assert.equal(run('frame'),10)
  assert.equal(run('vid.currentTime'),27/24)
  run("movePointer(press(-2,0,11),-1000)")
  assert.equal(run('shot().offset'),90/24)
  run("back();back();P.shots[0].use='image'")
  assert.deepEqual(snapshot(),edited)
  run(`
    key('n');key('a');P.tracks[2].lock=true
    movePointer(press(-1,1,15),12)
    validate(P)
  `)
  // Long first audio clip straddles the left boundary, so it stays in place.
  assert.equal(run('P.tracks[0].clips[0].start'),0)
  assert.equal(run('P.tracks[2].clips[0].start'),18)
  assert.equal(run('P.lines[1].start'),22)
  assert.equal(run('P.shots[1].gap'),true)
  assert.equal(run('P.shots[2].start'),42)
  assert.equal(run('P.shots[2].fx.type'),'mix')
  assert.equal(run('P.len'),547)
  run("key('v');key('ArrowLeft');validate(P)")
  assert.equal(run('P.lines[1].start'),21)
  run("moveSelection(-100);validate(P)")
  assert.equal(run('P.lines[1].start'),10)
  assert.equal(run('P.shots[1].start'),30)
  run("back();back();back();P.tracks[2].lock=false;validate(P)")
  assert.deepEqual(snapshot(),edited)
  run("key('a',true);movePointer(press(-1,1,15,true),0)")
  assert.equal(run('sel.members.size'),2)
  assert.equal(run('tool'),'backward')
  run("del(0);validate(P)")
  assert.equal(run('P.lines[0].start'),30)
  run("back();key('a');movePointer(press(0,0,10,true),8);validate(P)")
  assert.equal(run('P.tracks[0].clips[0].start'),8)
  assert.equal(run('P.tracks[2].clips[0].start'),18)
  assert.equal(run('P.lines[0].start'),0)
  run("key('Escape');validate(P);back()")
  assert.deepEqual(snapshot(),edited)
  run("key('a',true);movePointer(press(-2,1,35,true),0);del(1);validate(P)")
  assert.equal(run('P.shots[0].start'),0)
  assert.equal(run('P.shots[0].fx'),undefined)
  run("back();validate(P)")
  assert.deepEqual(snapshot(),edited)
  console.log('OK — slip, pointer cancel, source limits, group selection, movement, locks, delete, undo')
  // 0.3.3: real editor handlers with synthetic scroll/pointer events and decoded audio.
  run(`
    demo();setTool('select');if(!snapping)toggleSnap()
    document.elementFromPoint=()=>null
    var sc=$('scroll'),x=350
    sc.scrollLeft=0;var anchor=x/px
    function wheel(y,altKey,ctrlKey){
      let caught=false
      sc.onwheel({clientX:x,deltaY:y,altKey,ctrlKey,preventDefault(){caught=true}})
      return caught
    }
  `)
  assert(run('!wheel(100,false,false)&&wheel(-100,true,false)'))
  assert(run("px>900/535&&Math.abs((sc.scrollLeft+x)/px-anchor)<1e-6"))
  assert(run("var left=sc.scrollLeft;wheel(30,false,true)&&sc.scrollLeft>left"))
  assert(run("wheel(-30,false,true)&&Math.abs(sc.scrollLeft-left)<0.01"))
  assert(run("wheel(100,true,false)&&sc.scrollLeft===0&&+$('zoom').value===0"))
  assert(run("alignDelta([48],[10,30],19,{}).delta===18"))
  assert(run("alignDelta([48],[10,30],19,{shiftKey:true}).delta===19"))
  assert(run("alignDelta([48],[10,30],19,{},()=>false).delta===19"))
  assert(run("snapDrop(49,{})===48&&snapDrop(49,{shiftKey:true})===49"))
  await run("importSound(Object.assign(new Blob(['test']),{name:'edge.wav'}),0,502)")
  run("$('method').value='here';$('buttons').children.at(-1).onclick();validate(P)")
  assert.equal(run("P.len"),598)
  run("del(0);validate(P)")
  assert.equal(run("P.len"),535)
  run("back();validate(P);var source=P.tracks[0].clips[0];choose({kind:'audio',obj:source,row:0});moveItem(source,0,0,adjust(source,'right',-30));validate(P)")
  assert.equal(run('P.len'),568)
  run("go(200);movePointer(press(0,0,516),-453);validate(P)")
  assert.equal(run('source.start'),48)
  assert.equal(run('P.len'),535)
  run('movePointer(press(0,0,64,true),-47);validate(P)')
  assert.equal(run('source.start'),1)
  run("go(250);movePointer(press(0,0,20),-13);validate(P)")
  assert.equal(run('source.start'),-12)
  assert.equal(run('frame'),0)
  assert.equal(run("fmt(source.start)"),'−00:00:12')
  assert.equal(run('visibleClip(source).src'),12)
  assert.equal(run('visibleClip(source).len'),54)
  assert(run('!adjust(source,"",-54)'))
  run("starts=[];schedule(clockCtx,P,0,535,10,files)")
  assert.equal(run('JSON.stringify(starts)'),'[[10,0.5,2.25]]')
  assert.equal(run('JSON.stringify(timeLyrics([{start:0,text:"a"},{start:6,text:"b"}],535,[source]))'),'[{"start":0,"len":54,"text":"b"}]')
  assert(run('removeTime([source],0,54).length===0'))
  run('var negativeBlob=serialize()')
  await run('openFile(negativeBlob)')
  assert.equal(run("P.tracks[0].clips[0].start"),-12)
  run("movePointer(press(0,0,14),12);validate(P)")
  assert.equal(run("P.tracks[0].clips[0].start"),0)
  run("P.lines=[{start:30,len:60,text:'test'}];rebuild();movePointer(press(-1,0,44,true),-47);validate(P)")
  assert.equal(run("P.lines[0].start"),-17)
  run("back();validate(P);durationDialog();$('dur').value='01:00:00';$('buttons').children.at(-1).onclick();validate(P)")
  assert.equal(run('P.len'),1440)
  assert(run('P.autoTailFrom===undefined'))
  run("P.lockT=true;durationDialog();$('durQuick').children.at(-3).onclick();$('buttons').children.at(-1).onclick();validate(P)")
  assert.equal(run('P.len'),535)
  run("durationDialog();$('dur').value='00:01:00';$('buttons').children.at(-1).onclick()")
  assert.equal(run('P.len'),535)
  assert(run("$('warn').textContent.includes('锁定')"))
  run("closeDlg();P.lockT=false;back();validate(P)")
  assert.equal(run('P.len'),1440)
  run("durationDialog();$('dur').value='00:01:24';$('buttons').children.at(-1).onclick()")
  assert.equal(run('P.len'),1440)
  run("closeDlg();demo();P.shots[0].video=P.shots.at(-1).video;sel=selectRange(-2,0,true,true);moveSelection(-12);validate(P)")
  assert.equal(run('P.shots[0].offset'),0.5)
  assert.equal(run('P.shots[1].start'),36)
  run('back();validate(P)')
  assert.equal(run('P.shots[1].start'),48)
  console.log('OK — cursor zoom, wheel pan, snapping, negative starts, playback, archive, V1, tail trim, locks and undo')
  // No browser API, two modelContext variants, and the ToolManager draft.
  run("demo();P.shots[1].prompt='HIDDEN_PROMPT';P.lines=[{start:46,len:6,text:'across-cut'}];P.shots[1].fx={len:12,type:'mix',note:'test'};go(48)")
  assert.equal(run('webReads'),0)
  assert.equal(run('webState'),'未检测到接口')
  let viaClipboard
  ctx.navigator={clipboard:{writeText:async text=>{viaClipboard=text}}}
  await run("copyReview(discussionText())")
  assert(viaClipboard.includes('535f')&&!viaClipboard.includes('HIDDEN_PROMPT'))
  assert.equal(run('webReads'),0)
  const api={registerTool(t){active[t.name]=t}}
  let active={}
  for(const surface of ['document','navigator','window']){
    active={}
    document.modelContext=surface==='document'?api:null
    ctx.navigator.modelContext=surface==='navigator'?api:null
    ctx.window.toolManager=surface==='window'?api:null
    await run('registerDiscussion()')
    assert.equal(run('webState'),'已注册 · 未读')
    assert.deepEqual(Object.keys(active),['get_storyboard','get_current_shot'])
    const before=snapshot()
    const full=await active.get_storyboard.execute({})
    const txt=full.text??full.content[0].text
    assert(txt.includes('535f')&&txt.includes('[415,535)')&&txt.includes('across-cut'))
    assert(txt.includes('入镜过渡 叠化')&&txt.includes('[42,54)')&&!txt.includes('HIDDEN_PROMPT'))
    assert(!txt.includes('blob:')&&!txt.includes('.webp')&&!txt.includes('base64'))
    assert.equal(txt.split('\n')[0].split(' ').at(-1),nodes.reviewStatus.textContent.split(' ').at(-1))
    assert.deepEqual(snapshot(),before)
    run('go(47)')
    const nearby=await active.get_current_shot.execute({})
    const current=nearby.text??nearby.content[0].text
    assert(current.includes('【当前】#1')&&current.includes('【进行中】')&&!current.includes('[415,535)'))
    assert.notEqual(current.split('\n')[0],txt.split('\n')[0])
    run("go(48);P.shots[1].scene='updated'")
    const again=await active.get_current_shot.execute({})
    const fresh=again.text??again.content[0].text
    assert(fresh.includes('【当前】#2')&&fresh.includes('updated'))
  }
  assert.equal(run('webReads'),9)
  console.log('OK — simulated WebMCP registration, fresh reads, shot boundaries, timing and clipboard fallback')
  console.log('OK — startup, history, transition, TIDE2, trim curves, LRC, schedule, ripple, crossfade, lyrics, duration, linked delete')
}
verify().catch(e=>{console.error(e);process.exitCode=1})
