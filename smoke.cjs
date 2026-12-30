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
  console.log('OK — startup, history, transition, TIDE2, trim curves, LRC, schedule, ripple, crossfade, lyrics, duration, linked delete')
}
verify().catch(e=>{console.error(e);process.exitCode=1})
