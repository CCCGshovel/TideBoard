// End-to-end loopback test. Only DOM, media decoding and WebMCP discovery are simulated.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm')
const {spawn}=require('node:child_process'),assert=require('node:assert/strict')
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tide-test-'))
let child,base
async function start(){
  child=spawn(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),['-B','server.py','--no-browser','--port','0','--data',tmp],{cwd:__dirname,stdio:['ignore','pipe','inherit']})
  const url=await new Promise((resolve,reject)=>{
    child.stdout.once('data',chunk=>resolve(new URL(chunk.toString().split('\n')[0].trim())))
    child.once('error',reject);child.once('exit',()=>reject(Error('Local server stopped')))
  })
  base=url.origin
  return url
}
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function stop(){
  if(child&&child.exitCode===null&&!child.signalCode)await new Promise(r=>{child.once('exit',r);child.kill()})
}
async function page(url){
  const mock=fs.readFileSync(path.join(__dirname,'smoke.cjs'),'utf8').split('const html =')[0]
  const {Element,document,nodes,ctx,run}=new Function('require',mock+';return {Element,document,nodes,ctx,run}')(require)
  const hooks=[],tools={}
  const w=ctx.window
  w.addEventListener=()=>{}
  document.addEventListener=()=>{};document.body=new Element('body')
  const stored={}
  Object.assign(ctx,{crypto:require('node:crypto').webcrypto,location:url,history:{replaceState(){}},
    sessionStorage:{setItem(k,v){stored[k]=v},getItem(k){return stored[k]}},AbortSignal,
    setInterval(fn){hooks.push(fn)},navigator:{clipboard:{writeText:async()=>{}}},
    fetch:(name,opts)=>fetch(new URL(name,url),opts)})
  document.modelContext={registerTool(t){tools[t.name]=t}}
  const html=await (await fetch(url)).text()
  for(const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g))run(m[1])
  for(let i=0;i<240&&!hooks.length;i++)await wait(15)
  if(!hooks.length)throw Error('Page failed: '+nodes.bootText?.textContent)
  await wait(20)
  return {run,nodes,tools,ctx,call:async(k,args={})=>(await tools[k].execute(args)).content[0].text}
}
async function test(){
  const url=await start()
  const a=await page(url)
  const {run}=a
  assert.equal(run('localProject.revision'),1)
  assert.equal(run('dirty'),false)
  assert.equal(run('P.len'),535)
  assert.equal(Object.keys(a.tools).length,0)
  const id=run('localProject.id')
  assert.equal(fs.readdirSync(path.join(tmp,id,'image')).length,9)
  const oldFiles=fs.readdirSync(path.join(tmp,id,'image'))
  run("go(155);remember();P.outline='角色约定';shot().title='独立测试';shot().prompt='PRIVATE_PROMPT';P.sections=[{name:'转场',a:139,b:175}];readMarks={a:120,b:139};sharing=makeId()")
  await run('synchronize()')
  const address=run('reviewUrl()')
  const b=await page(new URL(address))
  assert.equal(Object.keys(b.tools).length,4)
  const t=await b.call('get_current_shot')
  assert(t.includes('155f')&&t.includes('独立测试')&&t.includes('07 停顿')&&!t.includes('PRIVATE_PROMPT')&&!t.includes('角色约定')&&!t.includes('.webp'))
  assert((await b.call('get_outline')).includes('角色约定'))
  const txt=await b.call('get_range')
  assert(txt.includes('07 停顿')&&!txt.includes('06A 待配图'))
  assert((await b.call('get_range',{section:'转场'})).includes('独立测试'))
  assert((await b.call('get_range',{startSeconds:0,endSeconds:2})).includes('03 定场'))
  assert((await b.call('get_range',{startSeconds:4,endSeconds:2})).includes('范围无效'))
  run('go(175)')
  await run('synchronize()')
  assert.equal(run('localProject.revision'),2)
  assert((await b.call('get_current_shot')).includes('【当前】#6'))
  run("remember();shot().scene='更新草稿'")
  await run('synchronize()')
  assert((await b.call('get_current_shot')).includes('更新草稿'))
  assert.equal(run('localProject.revision'),3)
  assert.deepEqual(fs.readdirSync(path.join(tmp,id,'image')),oldFiles)
  const c=await page(new URL(address))
  assert((await c.call('get_storyboard')).includes(id))
  assert.notEqual(b.run('viewId'),c.run('viewId'))
  assert.equal((await fetch(base+'/list',{method:'POST',headers:{'X-Review':b.run('token')},body:'{}'})).status,403)
  assert.equal((await fetch(base+'/snapshot')).status,403)
  assert.equal((await fetch(base+'/snapshot',{headers:{Origin:'https://example.com','X-Review':b.run('token')}})).status,403)
  const d=await page(url)
  assert.equal(d.run('localProject.id'),id)
  assert.equal(d.run('frame'),175)
  assert.equal(d.run('shot().scene'),'更新草稿')
  assert.equal(d.run('P.outline'),'角色约定')
  assert.equal(d.run('files.size'),10)
  assert((await b.call('get_storyboard')).includes('失效'))
  run("remember();shot().scene='stale'")
  await run('synchronize()')
  assert(run('session.stopped&&dirty'))
  d.run('go(200)')
  await d.run('synchronize()')
  await stop()
  const restarted=await page(await start())
  assert.equal(restarted.run('frame'),200)
  assert.equal(restarted.run('shot().scene'),'更新草稿')
  assert.equal(restarted.run('localProject.revision'),3)
  assert.equal(restarted.run('sharing'),'')
  const backup=restarted.run('serialize()')
  restarted.ctx.archive=backup
  await restarted.run('openFile(archive)')
  await restarted.run('synchronize()')
  assert.notEqual(restarted.run('localProject.id'),id)
  assert.equal(restarted.run('P.outline'),'角色约定')
  assert.equal(restarted.run('P.sections[0].name'),'转场')
  assert.equal(restarted.run('files.size'),10)
  restarted.ctx.AudioContext=class{
    async decodeAudioData(){
      return {duration:4,numberOfChannels:1,sampleRate:8000,length:32000,getChannelData:()=>new Float32Array(32000)}
    }
  }
  await restarted.run("importSound(Object.assign(new Blob(['test']),{name:'audio-test.wav'}))")
  restarted.run("$('method').value='zero';$('buttons').children.at(-1).onclick();validate(P)")
  await restarted.run("synchronize()")
  const copyId=restarted.run('localProject.id')
  assert.equal(fs.readdirSync(path.join(tmp,copyId,'audio')).length,1)
  await restarted.run('restoreProject(localProject.id,"local-open")')
  assert.equal(restarted.run('P.tracks[0].clips[0].len'),96)
  assert.equal(restarted.run('files.size'),11)
  const big=restarted.run(`P.shots=Array.from({length:33},(_,i)=>({...blank(i*12,String(i)),scene:'DRAFTLONG'}));directText(discussionSnapshot(localProject),'story')`)
  assert(big.includes('长片概览')&&!big.includes('DRAFTLONG'))
  assert(restarted.run("directText(discussionSnapshot(localProject),'current')").includes('DRAFTLONG'))
  console.log('OK — local server, media, autosave, restore, read-only access, four MCP handlers, two readers, conflict, restart, .tide import')
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await stop();fs.rmSync(tmp,{recursive:true,force:true})})
