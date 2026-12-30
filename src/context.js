// Shared text renderer for the editor clipboard and the separate read-only page.
function directText(data,mode='story',args={}){
  const {meta,shots,lines,tracks,len,frame,outline,sections,range}=data
  const sec=n=>+(n/24).toFixed(4),pad=n=>String(n).padStart(2,'0')
  const tc=n=>[Math.floor(n/1440),Math.floor(n/24)%60,n%24].map(pad).join(':')
  const span=(a,b)=>tc(a)+'–'+tc(b)+' ['+a+','+b+') '+sec(b-a)+'秒'
  const now=shots.findIndex(s=>s.a<=frame&&frame<s.b)
  const label=s=>'#'+(s.i+1)+' '+s.title
  const out=['潮汐 | '+data.title+' | 24 fps | '+len+' 帧 / '+sec(len)+' 秒 | '+shots.filter(s=>!s.gap).length+' 镜',
    '分:秒:帧，帧区间左闭右开。播放头 '+tc(frame)+' ('+frame+'f) '+label(shots[now])+'，镜内第 '+(frame-shots[now].a+1)+' 帧。',
    JSON.stringify(meta),'创作资料仅含文本和时间，未提供实际画面和声音。']
  if(data.ageSeconds>12)out.push('注意：编辑页上次同步在 '+data.ageSeconds+' 秒前，可能有延迟。')
  if(mode==='outline')return out.concat('项目大纲',outline||'尚未填写').join('\n')
  let a=0,b=len
  if(mode==='current'){
    a=shots[Math.max(0,now-1)].a;b=shots[Math.min(now+1,shots.length-1)].b
  }else if(mode==='range'){
    if(args.section){
      const match=sections.find(s=>s.name===args.section)
      if(!match)return '未找到这个段落。已有段落：'+sections.map(s=>s.name).join('、')
      ;({a,b}=match)
    }else if(args.startSeconds!=null||args.endSeconds!=null){
      a=Math.round(Number(args.startSeconds)*24);b=Math.round(Number(args.endSeconds)*24)
    }else if(range){({a,b}=range)}
    else return '编辑器未标记范围，请传 startSeconds 和 endSeconds 或段落名 section。'
    if(!(Number.isInteger(a)&&Number.isInteger(b)&&a>=0&&b<=len&&a<b))return '范围无效。请在全片内指定起止秒数。'
    out.push('讨论区间 '+span(a,b)+'，跨界片段保留原始起止。')
  }
  if(range)out.push('标记 '+span(range.a,range.b))
  if(sections.length)out.push('段落 '+sections.map(s=>s.name+' '+span(s.a,s.b)).join(' | '))
  const overlaps=x=>x.a<b&&x.b>a
  const list=shots.filter(overlaps)
  const compact=mode==='story'&&(list.length>30||list.reduce((n,s)=>n+s.notes.length,0)>9500)
  if(compact)out.push('长片概览，省略详细草稿和逐句信息，请用 get_current_shot 或 get_range 分段读取。')
  for(const s of list){
    out.push((s.i===now?'【当前】':'')+(s.selected?'【选中】':'')+label(s)+' | '+span(s.a,s.b)+' | '+s.stage)
    if(!compact&&s.notes)out.push(s.notes)
    if(s.fx)out.push('入镜'+s.fx.type+' '+span(s.fx.a,s.fx.b)+(s.fx.a<=frame&&s.fx.b>frame?'【进行中】':'')+' '+s.fx.note)
  }
  if(!compact)for(const l of lines.filter(overlaps))out.push('词句 '+span(l.a,l.b)+' '+l.text)
  for(const t of tracks){
    const active=t.clips.filter(overlaps)
    if(active.length)out.push(t.label+' '+active.length+' 段')
    if(!compact)for(const c of active)out.push(span(c.a,c.b)+' 原音频入点 '+c.src+'f 淡入/出 '+c.fi+'/'+c.fo+'f')
  }
  return out.join('\n')
}
