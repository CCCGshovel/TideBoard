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
  // Exercise the release UI against real stdio processes and the real loopback server.
  const sdk=process.env.TIDE_SDK_TEST==='1'
  async function stdio(name,args={},error=false){
    const cfg=JSON.parse(a.nodes.mcpText.value).mcpServers.tideboard
    const input=[{id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'tide-test',version:'1'}}},
      {method:'notifications/initialized'}, {id:2,method:'tools/list'},
      {id:3,method:'tools/call',params:{name,arguments:args}}].map(x=>JSON.stringify({jsonrpc:'2.0',...x})+'\n').join('')
    const data=await new Promise((resolve,reject)=>{
      const proc=spawn(cfg.command,cfg.args,{stdio:['pipe','pipe','inherit']})
      let out='';proc.stdout.on('data',b=>out+=b.toString())
      proc.on('error',reject);proc.on('close',c=>c?reject(Error('MCP exit '+c)):resolve(out))
      proc.stdin.end(input)
    })
    const [init,list,reply]=data.trim().split('\n').map(v=>JSON.parse(v).result)
    assert.equal(init.protocolVersion,'2025-06-18')
    assert.equal(list.tools.length,4)
    assert(list.tools.every(t=>t.annotations.readOnlyHint))
    assert.equal(reply.isError,error)
    if(!error)return JSON.parse(reply.content[0].text.split('\n')[1])
  }
  await run("request('publish',{})");run("sharing=''")
  a.nodes.mcpFormat={selectedIndex:0}
  run('shareDialog()')
  await a.nodes.buttons.children.find(b=>b.textContent==='开启本地 MCP').onclick()
  await run('showMcpConfig()')
  const readToken=run('sharing')
  assert(readToken&&run('mcpOn'))
  assert(!a.nodes.mcpText.value.includes(readToken)&&!a.nodes.mcpText.value.includes(url.hash.slice(1)))
  await run('testMcp()')
  assert.match(a.nodes.lastRead.textContent,/自检通过.*M-/)
  const first=await stdio('get_current_shot')
  assert.equal(first.projectId,id)
  assert.equal(first.frame,175)
  assert.equal(first.currentIndex,6)
  assert(first.shots.length===3&&first.shots[1].notes.includes('更新草稿'))
  assert(first.publishedAt&&first.receipt&&!JSON.stringify(first).includes('PRIVATE_PROMPT'))
  assert.equal((await stdio('get_outline')).outline,'角色约定')
  assert.equal((await stdio('get_range')).startFrame,120)
  assert.equal((await stdio('get_range',{section:'转场'})).startFrame,139)
  assert.equal((await stdio('get_range',{startSeconds:0,endSeconds:2})).endFrame,48)
  await stdio('get_range',{startSeconds:1},true)
  await stdio('get_range',{section:'转场',endSeconds:1},true)
  await stdio('get_outline',{file:'unexpected'},true)
  await stdio('set_shot',{},true)
  assert.equal((await stdio('get_storyboard')).shots.length,12)
  run("go(155)")
  await run('synchronize()')
  const next=await stdio('get_current_shot')
  assert.equal(next.currentIndex,5)
  assert.equal(next.revision,first.revision)
  assert(next.viewRevision>first.viewRevision&&next.receipt!==first.receipt)
  assert.equal((await run("request('mcp-config')")).last.receipt,next.receipt)
  if(sdk)await new Promise((resolve,reject)=>{
    const cfg=JSON.parse(a.nodes.mcpText.value).mcpServers.tideboard
    const proc=spawn(cfg.command,[path.join(__dirname,'sdk-test.py'),JSON.stringify(cfg)],{stdio:'inherit'})
    proc.once('exit',code=>code?reject(Error('SDK test failed')):resolve())
  })
  await run('stopDiscussion()')
  await stdio('get_storyboard',{},true)
  assert.equal((await fetch(base+'/snapshot',{headers:{'X-Review':readToken}})).status,403)
  run('go(175);sharing=makeId()')
  await run('synchronize()')
  await stdio('get_outline',{},true)
  console.log('OK — real MCP stdio, UI self-test, scoped reads, cursor refresh, invalid input, revocation, WebMCP isolation')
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
  // The project retains pre-roll, while the director only sees playable time and source in-points.
  restarted.run("remember();P.tracks[0].clips[0].start=-24;P.lines=[{text:'跨零',start:-5,len:12}];go(0);rebuild();validate(P)")
  await restarted.run("synchronize()")
  await restarted.run('restoreProject(localProject.id,"local-open")')
  assert.equal(restarted.run('P.tracks[0].clips[0].start'),-24)
  await restarted.run('synchronize()')
  restarted.nodes.mcpFormat={selectedIndex:0}
  await restarted.run('startDiscussion(true)')
  await restarted.run('showMcpConfig()')
  a.nodes.mcpText.value=restarted.nodes.mcpText.value
  const zero=await stdio('get_current_shot')
  assert.equal(zero.appVersion,'0.3.3')
  assert.deepEqual(zero.tracks[0].clips[0],{a:0,b:72,src:24,fi:0,fo:0})
  assert.deepEqual(zero.lines[0],{a:0,b:7,text:'跨零'})
  await restarted.run('stopDiscussion()')
  console.log('OK — pre-roll persistence and zero-based MCP timeline')
  const big=restarted.run(`P.shots=Array.from({length:33},(_,i)=>({...blank(i*12,String(i)),scene:'DRAFTLONG'}));directText(discussionSnapshot(localProject),'story')`)
  assert(big.includes('长片概览')&&!big.includes('DRAFTLONG'))
  assert(restarted.run("directText(discussionSnapshot(localProject),'current')").includes('DRAFTLONG'))
  console.log('OK — local server, media, autosave, restore, read-only access, four MCP handlers, two readers, conflict, restart, .tide import')
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await stop();fs.rmSync(tmp,{recursive:true,force:true})})
