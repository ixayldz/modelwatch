import fs from 'node:fs'
import {join,basename,delimiter} from 'node:path'
import {homedir} from 'node:os'
import {createHash} from 'node:crypto'
import {digest,enrich,model} from './claude-events.mjs'
import {databases} from './database-readers.mjs'
import {readEditor,editorRows} from './editor-events.mjs'
import {applyPreference,compare} from './comparison.mjs'

const hash = x => createHash('sha256').update(x).digest('hex').slice(0,12)
const count = x => Number.isSafeInteger(x) && x>=0 ? x : null

export function parse(source,file,lines) {
  if(source==='Cursor')return editorRows(source,lines)
  const rows=new Map(), turns=new Map()
  let child=/[\\/]subagents[\\/]/.test(file), session=null
  const group=hash(source==='Antigravity'?file:basename(file))
  for(const line of lines){
    if(!line) continue
    let r
    try {r=JSON.parse(line)} catch {continue}
    if(!r || typeof r!=='object')continue
    if(source==='Gemini'||source==='Antigravity'){
      const items=source==='Gemini'&&Array.isArray(r.messages)?r.messages:[r]
      for(const item of items){
        if(!item)continue
        if(source==='Gemini' && item.type!=='gemini')continue
        if(source==='Antigravity' && item.source!=='MODEL')continue
        const reported=model(item.model)
        const time=Date.parse(item.created_at??item.timestamp)
        if(!reported||!Number.isFinite(time))continue
        const id=hash(group+':'+(item.id??item.step_index??time))
        const tokens=source==='Gemini'?count(item.tokens?.total):null
        rows.set(id,{id,time,source,group,child:!!item.isSidechain,expected:null,reported,tokens})
      }
      continue
    }
    const p=r?.payload
    if(source==='Codex' && r?.type==='session_meta' && p){
      child=!!(p.parent_thread_id || p.source?.subagent)
      session=p.id
      continue
    }
    const time=Date.parse(r?.timestamp)
    if(!Number.isFinite(time)) continue
    if(source==='Claude'){
      const m=r.message
      if(r.type!=='assistant'||!m||(!m.id&&!r.requestId)||m.model==='<synthetic>') continue
      const id=r.requestId?digest('request:'+r.requestId):hash(source+m.id), u=m.usage
      const old=rows.get(id)
      const expected=model(r.requestedModel)??old?.expected??null
      const reported=model(m.model)??old?.reported??null
      const conflict=!!(old?.conflict||(old?.expected&&expected!==old.expected)||(old?.reported&&reported!==old.reported))
      const parts=[u?.input_tokens,u?.output_tokens,u?.cache_read_input_tokens??0,u?.cache_creation_input_tokens??0]
      rows.set(id,{id,time,source,group,child:child||!!r.isSidechain||!!old?.child,expected,reported,conflict,
        session:r.sessionId?digest('session:'+r.sessionId):null,
        tokens:parts.every(x=>count(x)!==null)?parts.reduce((a,b)=>a+b):old?.tokens??null})
      continue
    }
    if(!p?.turn_id || (session && p.thread_id && session!==p.thread_id)) continue
    const key=p.turn_id
    if(r.type==='turn_context'){
      turns.set(key,{time,expected:model(p.model),seen:false})
    } else if(r.type==='token_usage_record'){
      const turn=turns.get(key)
      if(turn) turn.seen=true
      const id=hash(source+(p.response_id||group+key+time))
      rows.set(id,{id,time,source,group,child,turn:hash(group+key),expected:turn?.expected??null,
        reported:model(p.model),tokens:count(p.usage?.total_tokens)})
    }
  }
  for(const [key,t] of turns) if(!t.seen){
    const id=hash(group+key)
    rows.set(id,{id,time:t.time,source,group,child,turn:id,pending:true,expected:t.expected,reported:null,tokens:null})
  }
  return [...rows.values()].map(r=>({...r,status:r.conflict?'unknown':compare(r.expected,r.reported)}))
}

const cache=new Map(), limit=2*1024*1024
function read(source,path,stat){
  const version=stat.size+'-'+stat.mtimeMs
  if(cache.get(path)?.version===version) return cache.get(path).rows
  const fd=fs.openSync(path,'r')
  try {
    function chunk(offset,length){
      const b=Buffer.alloc(length)
      return b.toString('utf8',0,fs.readSync(fd,b,0,length,offset))
    }
    const start=Math.max(0,stat.size-limit)
    const body=chunk(start,stat.size-start)
    const lines=source==='Gemini' && path.endsWith('.json')?[body]:body.split('\n')
    if(start){
      lines.shift()
      if(source==='Codex') lines.unshift(chunk(0,65536).split('\n')[0])
    }
    const rows=parse(source,path,lines)
    cache.set(path,{version,rows})
    return rows
  } finally {fs.closeSync(fd)}
}

function hasCommand(name){
  return (process.env.PATH||'').split(delimiter).filter(Boolean).some(dir=>
    (process.platform==='win32'?['.exe','.cmd','.ps1']:['']).some(ext=>fs.existsSync(join(dir,name+ext))))
}
export function scan(home=homedir()){
  const keep=new Set(), rows=new Map(), sources=[]
  const google=join(home,'.gemini')
  const spec=[
    ['Codex',[join(process.env.CODEX_HOME||join(home,'.codex'),'sessions')]],
    ['Claude',[join(process.env.CLAUDE_CONFIG_DIR||join(home,'.claude'),'projects')]],
    ['Gemini',[join(google,'tmp')]],
    ['Cursor',[]],
    ['Antigravity',['antigravity','antigravity-cli','antigravity-ide'].map(d=>join(google,d,'brain'))]
  ]
  for(const [source,dirs] of spec){
    const files=[]
    let errors=0
    function walk(folder,depth){
      try{
        for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
          const path=join(folder,entry.name)
          if(entry.isDirectory() && depth>0){
            if(source==='Antigravity' && depth===3){
              const log=join(path,'.system_generated','logs','transcript.jsonl')
              if(fs.existsSync(log))files.push({path:log,stat:fs.statSync(log)})
            }else if(source==='Gemini' && depth===2 && entry.name!=='chats')continue
            else walk(path,depth-1)
          }
          if(!entry.isFile())continue
          if(source==='Gemini' && !/[\\/]chats[\\/]session-[^\\/]+\.jsonl?$/.test(path))continue
          if(path.endsWith('.jsonl') || (source==='Gemini'&&path.endsWith('.json'))){
            try {files.push({path,stat:fs.statSync(path)})} catch {errors++}
          }
        }
      } catch {errors++}
    }
    const active=dirs.filter(dir=>fs.existsSync(dir))
    for(const dir of active) walk(dir,3)
    const recent=files.sort((a,b)=>b.stat.mtimeMs-a.stat.mtimeMs).slice(0,16)
    for(const {path,stat} of recent){
      keep.add(path)
      try{
        for(const row of read(source,path,stat)) if(!rows.has(row.id)) rows.set(row.id,row)
      }catch{errors++}
    }
    let events=0
    if(source==='Cursor'||source==='Antigravity'){
      try{
        for(const row of readEditor(source,home)){rows.set(row.id,row);events++}
      }catch{errors++}
    }
    const detected=active.length>0||events>0||hasCommand(source.toLowerCase())||
      (source==='Cursor'&&[join(home,'.cursor'),join(home,'AppData','Roaming','Cursor')].some(p=>fs.existsSync(p)))
    sources.push({source,files:recent.length,events,errors,detected})
  }
  for(const {records,...info} of databases(home)){
    for(const row of records)rows.set(row.id,row)
    sources.push({...info,detected:info.detected||hasCommand(info.source==='T3 Code'?'t3':'opencode')})
  }
  for(const path of cache.keys()) if(!keep.has(path)) cache.delete(path)
  let prefs={}
  try{prefs=JSON.parse(fs.readFileSync(join(home,'.modelwatch','targets.json'),'utf8'))}catch{}
  const ordered=[...rows.values()].map(r=>applyPreference(r,prefs)).sort((a,b)=>b.time-a.time)
  return {sources,...enrich(ordered,join(home,'.modelwatch','claude')),updated:Date.now()}
}
