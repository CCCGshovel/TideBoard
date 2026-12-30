// Loopback-only editor. Media are copied once; JSON and playhead have separate save paths.
const makeId=()=>crypto.randomUUID().replaceAll('-','')
let session=null,localProject=null,writing=false,sharing='',mcpOn=false,readMarks=null
function assetKey(a){
  const ext=a.name.split('.').pop().toLowerCase()
  return a.kind+'-'+makeId()+'.'+(/^(mp3|wav|ogg|flac|m4a|webm|mp4|mov|jpg|jpeg|png|webp|gif)$/.test(ext)?ext:'bin')
}
async function request(path,data={},blob=false){
  const r=await fetch('/'+path,{method:blob?'GET':'POST',headers:{'X-Editor':session.key,'X-Page':session.id},
    body:blob?undefined:data instanceof Blob?data:JSON.stringify(data),cache:'no-store'})
  if(!r.ok){
    const err=await r.json()
    if(r.status===409||r.status===403)session.stopped=true
    throw Error(err.error||'本机连接失败')
  }
  return blob?r.blob():r.json()
}
function newState(source,record){
  const p={id:record?.projectId||makeId(),source,revision:record?.revision||0,
    modified:record?.lastModified||'',saved:record?JSON.stringify(P):'',savedFrame:record?record.frame:-1,
    active:false,viewRevision:0,view:'',sent:'',sentAt:0}
  localProject=p;readMarks=null
  if(!record)touch()
  return p
}
function sectionList(){
  return (Array.isArray(P.sections)?P.sections:[]).filter(s=>s&&Number.isInteger(s.a)&&Number.isInteger(s.b)&&s.a>=0&&s.a<s.b&&s.b<=P.len&&typeof s.name==='string')
}
function validMarks(){return readMarks&&readMarks.b<=P.len&&readMarks.a<readMarks.b?readMarks:null}
function discussionSnapshot(p){
  const clean=s=>String(s??'').replace(/\s+/g,' ').trim()
  const solo=P.tracks.some(t=>t.solo)
  return {
    meta:{appVersion:'0.3.3',projectId:p.id,pageInstanceId:session.id,revision:p.revision,
      savedRevision:p.revision,viewRevision:p.viewRevision,lastModified:p.modified,source:p.source,dirty},
    title:clean(P.title),len:P.len,frame,range:validMarks(),sections:sectionList().map(({name,a,b})=>({name,a,b})),
    outline:String(P.outline||''),
    shots:P.shots.map((s,i)=>{
      const r=s.fx?fxRange(P,i):null
      return {i,title:clean(title(s)),a:s.start,b:end(i),gap:!!s.gap,selected:isSelected(s),
        stage:s.gap?'空白':s.use==='video'?'动态':s.use==='image'?'静帧':'草稿',
        notes:fields.filter(([k])=>!['ref','free'].includes(k)&&clean(s[k])).map(([k,l])=>l+'｜'+clean(s[k])).join('\n'),
        fx:r?{a:r.start,b:stop(r),type:fxLabels[s.fx.type],note:clean(s.fx.note)}:null}
    }),
    lines:P.lines.map(visibleClip).map(c=>({a:c.start,b:stop(c),text:clean(c.text)})),
    tracks:P.tracks.map((t,i)=>({label:'A'+(i+1)+(t.mute||solo&&!t.solo?' 静音':t.solo?' 独奏':' 启用'),
      clips:t.clips.map(visibleClip).map(c=>({a:c.start,b:stop(c),src:c.src,fi:c.fi,fo:c.fo}))}))
  }
}
function uiState(){
  return JSON.stringify([frame,validMarks(),groupActive()?P.shots.map(s=>isSelected(s)):[]])
}
async function commitProject(p,raw){
  const model=JSON.parse(raw)
  validate(model)
  const info=used(model).map(id=>{
    const a=byID(id)
    if(!a.key)a.key=assetKey(a)
    return {id,name:a.name,type:a.blob.type,size:a.blob.size,kind:a.kind,key:a.key,a}
  })
  const cursor=frame
  for(const {a,key} of info){
    if(p!==localProject)return
    if(a.stored!==p.id){
      await request('asset/'+p.id+'/'+key,a.blob)
      a.stored=p.id
    }
  }
  if(p!==localProject)return
  const record={projectId:p.id,revision:p.revision+1,baseRevision:p.revision,lastModified:new Date().toISOString(),
    P:model,frame:cursor,info:info.map(({a,...rest})=>rest)}
  const saved=await request('state',record)
  p.revision=saved.revision;p.saved=raw;p.modified=record.lastModified;p.savedFrame=cursor
}
async function synchronize(){
  if(!session||writing||busy||drag||session.stopped||!localProject)return
  const p=localProject
  writing=true
  try{
    const raw=JSON.stringify(P)
    if(raw!==p.saved){
      dirty=true;setStatus('本机保存中…')
      await commitProject(p,raw)
    }
    if(p!==localProject||busy||drag||JSON.stringify(P)!==p.saved)return
    if(!p.active){await request('active',{id:p.id});p.active=true}
    if(p!==localProject||busy||drag||JSON.stringify(P)!==p.saved)return
    dirty=false;setStatus('已保存 · v'+p.revision)
    if(!playing&&frame!==p.savedFrame){
      const n=frame
      await request('cursor',{id:p.id,frame:n,revision:p.revision});p.savedFrame=n
    }
    if(p!==localProject||busy||drag||dirty||JSON.stringify(P)!==p.saved)return
    const view=uiState()
    if(view!==p.view){p.view=view;p.viewRevision++}
    const fingerprint=p.revision+'-'+p.viewRevision+'-'+sharing
    if(sharing&&(fingerprint!==p.sent||Date.now()-p.sentAt>9000)){
      await request('publish',{token:sharing,mcp:mcpOn,snapshot:discussionSnapshot(p)})
      p.sent=fingerprint;p.sentAt=Date.now()
    }
    session.error=''
  }catch(e){
    if(p===localProject){
      if(!p.active||JSON.stringify(P)!==p.saved)dirty=true
      setStatus(session.stopped?'已停止 · 请导出':'同步失败')
      if(session.error!==e.message)msg(e.message+' · 请用「打包」保留副本')
      session.error=e.message
    }
  }finally{writing=false}
}
async function restoreProject(pid,source){
  if(writing||busy)throw Error('请等当前保存完成')
  busy=true
  try{
    const record=await request('load',{id:pid}),model=record.P,ids=new Map()
    validate(model)
    for(const x of record.info){
      const file=await request('asset/'+pid+'/'+x.key,null,true)
      if(file.size!==x.size)throw Error('素材文件不完整')
      const k=asset(file.slice(0,x.size,x.type),x.name,x.kind)
      Object.assign(byID(k),{key:x.key,stored:pid})
      ids.set(x.id,k)
      if(x.kind==='audio')await decode(byID(k))
    }
    eachAsset(model,(id,kind)=>{
      const k=ids.get(id)
      if(byID(k)?.kind!==kind)throw Error('素材缺失')
      return k
    })
    reset(model,record.frame,'已恢复',record,source)
  }catch(e){collect();throw e}
  finally{busy=false}
}
async function openLibrary(){
  pause()
  if(!confirmLeave())return
  try{
    const list=await request('list')
    dialog('本机工程','<p>工程和素材保存在启动目录的 Projects 文件夹。打开 .tide 会导入为新副本。</p><div id="libraryList"></div>',[
      btn('导入 .tide',()=>{closeDlg();$('loadPick').click()},'accent')])
    for(const item of list){
      const b=btn(item.title+' · '+item.id.slice(0,8)+' · '+new Date(item.modified).toLocaleString(),async()=>{
        if(writing)return msg('请稍后再试')
        $('warn').textContent='正在载入素材…'
        try{await restoreProject(item.id,'local-open');closeDlg();synchronize()}
        catch(e){$('warn').textContent='载入失败，原工程保留。'+e.message}
      })
      b.disabled=item.id===localProject.id;b.style.width='100%';b.style.marginBottom='7px'
      $('libraryList').append(b)
    }
  }catch(e){msg(e.message)}
}
function outlineDialog(){
  dialog('项目大纲','<p>故事梗概、人物关系、视觉约定和已经决定的内容。开启讨论后，导演可通过 get_outline 单独读取。</p><textarea id="outlineText" rows="15" placeholder="我想讲一个怎样的故事…"></textarea>',[
    btn('应用',()=>{
      const text=$('outlineText').value
      if(text!==String(P.outline||'')){remember();P.outline=text}
      closeDlg();synchronize()
    },'accent')])
  $('outlineText').value=P.outline||''
}
function marksDialog(){
  dialog('讨论区间','<p>在时间轴上按 I 标起点，按 O 标终点（含当前帧）。也可直接输入秒数。命名后保存在大纲所在的工程内，段落时间固定，不会随剪辑移动。</p><div class="grid"><label>起点 · 秒<input id="rangeA" type="number" step="any"></label><label>终点 · 秒（不含）<input id="rangeB" type="number" step="any"></label></div><label>段落名（可留空）<input id="sectionName" placeholder="例如 第一段副歌"></label><div id="savedRanges"></div>',[
    btn('清除标记',()=>{readMarks=null;closeDlg();paintRange()}),
    btn('应用',()=>{
      const a=ff($('rangeA').value),b=ff($('rangeB').value),name=$('sectionName').value.trim()
      if(!(a>=0&&a<b&&b<=P.len))return $('warn').textContent='请检查起止范围'
      if(name){
        if(sectionList().some(s=>s.name===name)&&!confirm('更新同名段落？'))return
        remember();P.sections=[...sectionList().filter(s=>s.name!==name),{name,a,b}]
      }
      readMarks={a,b};closeDlg();paintRange();synchronize()
    },'accent')])
  const r=validMarks()||{a:shot().start,b:end(index)}
  $('rangeA').value=seconds(r.a);$('rangeB').value=seconds(r.b)
  for(const item of sectionList()){
    const box=buttons($('savedRanges'))
    box.append(btn(item.name+' · '+fmt(item.a)+' – '+fmt(item.b),()=>{
      readMarks={a:item.a,b:item.b};closeDlg();go(item.a);paintRange();synchronize()
    }),btn('删除',()=>{remember();P.sections=sectionList().filter(s=>s!==item);box.remove()}))
  }
}
function markPoint(k){
  pause()
  if(k==='i')readMarks={a:frame,b:readMarks?.b>frame?readMarks.b:P.len}
  else readMarks={a:readMarks?.a<=frame?readMarks.a:0,b:frame+1}
  paintRange();synchronize()
}
function paintRange(){
  $('rangeMark')?.remove()
  const r=validMarks()
  $('marks').classList.toggle('on',!!r)
  $('marks').title=r?fmt(r.a)+' – '+fmt(r.b):'I / O 标记讨论起止点'
  if(r){
    const n=el('div');n.id='rangeMark';n.style.left=r.a*px+'px';n.style.width=(r.b-r.a)*px+'px';$('strip').append(n)
  }
}
function reviewUrl(){return location.origin+'/review#'+sharing}
async function startDiscussion(mcp){
  if(writing||busy||sharing){$('warn').textContent='正在同步，请稍后再试';return}
  sharing=makeId();mcpOn=mcp
  await synchronize()
  if(session.error||!localProject.sent.endsWith(sharing)){
    sharing='';mcpOn=false
    await request('publish',{}).catch(()=>{})
    $('warn').textContent=session.error||'请等待自动保存完成后重试。'
    return
  }
  paintShare();closeDlg();shareDialog()
  if(!mcp)try{await navigator.clipboard.writeText(reviewUrl());msg('讨论链接已复制')}catch{$('discussionUrl').select();$('warn').textContent='请手动复制讨论链接。'}
}
async function stopDiscussion(){
  if(writing||busy){$('warn').textContent='正在同步，请稍后再试';return}
  writing=true
  try{
    await request('publish',{})
    sharing='';mcpOn=false;closeDlg();paintShare();msg('已停止讨论')
  }catch(e){$('warn').textContent='未确认停止，请检查本机服务。'+e.message}
  finally{writing=false}
}
async function showMcpConfig(){
  const area=$('mcpText')
  try{
    const {config,last}=await request('mcp-config')
    if(!mcpOn||area!==$('mcpText'))return
    const forms=[JSON.stringify({mcpServers:{tideboard:config}},null,2),
      '[mcp_servers.tideboard]\ncommand = '+JSON.stringify(config.command)+'\nargs = '+JSON.stringify(config.args)]
    const select=$('mcpFormat')
    const update=()=>{$('mcpCopy').textContent='复制配置';area.value=forms[select.selectedIndex];area.rows=Math.min(9,area.value.split('\n').length+1)}
    select.onchange=update;update()
    $('mcpCopy').onclick=async()=>{
      try{await navigator.clipboard.writeText(area.value);$('mcpCopy').textContent='已复制'}
      catch{area.select();$('warn').textContent='请按 Ctrl+C 复制。'}
    }
    $('lastRead').textContent=last?'最近取数（含自检） · '+last.name+' · '+last.frame+'f · '+last.receipt:'尚无取数记录。外部客户端调用后，重新打开此窗口核对。'
  }catch(e){$('warn').textContent=e.message}
}
async function testMcp(){
  const out=$('lastRead')
  if(out.dataset.running)return
  out.dataset.running='1'
  out.textContent='正在启动本地 MCP 并读取当前镜头…'
  try{
    const r=await request('mcp-test')
    if(r.error)throw Error(r.error)
    if(r.projectId!==localProject.id)throw Error('工程不一致，请停止后重新开启。')
    out.textContent='自检通过 · 4 个工具 · '+r.currentTitle+' · '+r.frame+'f · v'+r.revision+' · '+r.receipt+
      (r.revision!==localProject.revision||r.frame!==frame||r.ageSeconds>12?' · 快照可能延迟，请复核。':'')
  }catch(e){out.textContent='自检未通过 · '+e.message}
  finally{delete out.dataset.running}
}
function shareDialog(){
  pause()
  const intro='<p id="localInfo" class="mint"></p><p>只读最近同步的已保存草稿、大纲、词句和时间。未保存修改可能尚未同步。不提供原始素材、素材路径或生成提示词。</p>'
  const copy=btn('复制当前镜',()=>copyReview(directText(discussionSnapshot(localProject),'current')))
  const actions=[copy]
  let body
  if(!sharing){
    body='<p><b>本地 MCP</b>　同一系统用户下的本机程序可通过标准输入输出读取。仅在可信电脑开启，无需打开讨论网页。</p><p><b>网页讨论</b>　复制只读链接，在同一电脑的 ChatGPT 内置浏览器打开。</p>'
    actions.push(btn('开启网页讨论并复制链接',()=>startDiscussion(false)),btn('开启本地 MCP',()=>startDiscussion(true),'accent'))
  }else{
    actions.push(btn('停止讨论',stopDiscussion))
    if(mcpOn){
      body='<p>① 点击「本地自检」检查工具列表并读取当前镜头。自检不会调用模型。</p><p id="lastRead" class="mint"></p><p>② 首次使用时，将下方配置合并到本机客户端，然后重新连接。不要覆盖原有配置。</p><div class="row"><select id="mcpFormat" aria-label="客户端配置格式"><option>通用 JSON</option><option>Codex TOML</option></select><button id="mcpCopy">复制配置</button></div><textarea id="mcpText" aria-label="MCP 配置" readonly spellcheck="false"></textarea><p>③ 在本机客户端调用 tideboard 的 get_current_shot，重新打开此窗口核对 M- 开头的读取码。</p>'
      actions.push(btn('本地自检',testMcp,'accent'))
    }else{
      body='<p>请在同一电脑的 ChatGPT 内置浏览器打开。链接有只读权限，请勿转发。</p><input id="discussionUrl" readonly>'
      actions.push(btn('复制链接',()=>copyReview(reviewUrl()),'accent'))
    }
  }
  dialog(mcpOn?'本地 MCP · 只读':sharing?'网页讨论 · 只读':'导演讨论 · 只读',intro+body,actions)
  $('localInfo').textContent='工程 '+localProject.id.slice(0,8)+' · 已保存 v'+localProject.revision+' · '+frame+'f · 切换工程需重新开启'
  if(mcpOn)showMcpConfig()
  else if(sharing)$('discussionUrl').value=reviewUrl()
}
function paintShare(){
  $('reviewStatus').title='开启或关闭本机只读讨论'
  $('reviewStatus').textContent=mcpOn?'MCP 已开启':sharing?'网页讨论中':'导演讨论'
  $('reviewStatus').classList.toggle('on',!!sharing)
}
function resetLocal(source,record){
  if(sharing){sharing='';mcpOn=false;request('publish',{}).catch(()=>msg('旧讨论页即将过期'))}
  newState(source,record);paintShare();paintRange()
}
async function bootLocal(){
  document.body.classList.add('local')
  const key=location.hash.slice(1)||sessionStorage.getItem('editorKey')
  history.replaceState(null,'','/')
  session={id:makeId(),key,stopped:false,error:''}
  sessionStorage.setItem('editorKey',key||'')
  $('localBoot').oncancel=e=>e.preventDefault();$('localBoot').showModal()
  try{
    if(!key)throw Error('请通过启动窗口中的完整编辑地址打开。')
    let claim=await request('claim')
    if(claim.occupied){
      if(!confirm('已有编辑页面或之前未正常退出。接管会停止旧页的自动保存。请先确认旧页已保存。是否接管？'))throw Error('已取消接管，请使用原编辑页。')
      claim=await request('claim',{takeover:true})
    }
    session.claimed=true
    if(claim.current)await restoreProject(claim.current,'auto-resume')
    else resetLocal('demo')
    $('localBoot').close()
    click('open',openLibrary);click('reviewStatus',shareDialog);click('outline',outlineDialog);click('marks',marksDialog)
    click('reviewCopy',()=>copyReview(directText(discussionSnapshot(localProject),validMarks()?'range':'story')))
    $('reviewCopy').title='复制标记区间或全片概览'
    $('save').textContent='打包 .tide'
    $('open').textContent='工程库'
    await synchronize()
    setInterval(synchronize,650)
    document.addEventListener('visibilitychange',synchronize)
    window.addEventListener('blur',synchronize)
  }catch(e){
    $('bootText').textContent='没有载入工程。'+e.message+' 请检查启动窗口和 Projects 文件夹。'
    $('bootRecovery').hidden=!session.claimed
    $('bootRecovery').onclick=async()=>{
      try{
        const result=await request('claim')
        if(result.occupied)return
        if(!confirm('保留原工程目录，改用新示例启动？'))return
        resetLocal('demo');await synchronize()
        if(localProject.active)location.reload()
      }catch{msg('请检查启动窗口')}
    }
  }
}
if(localMode)bootLocal()
