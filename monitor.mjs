import fs from 'node:fs'
import {join,basename} from 'node:path'
import {homedir} from 'node:os'
import {createHash} from 'node:crypto'

const hash = x => createHash('sha256').update(x).digest('hex').slice(0,12)
const model = x => typeof x==='string' && /^[\w.:/+@-]{1,120}$/.test(x) ? x : null
const count = x => Number.isSafeInteger(x) && x>=0 ? x : null

export function parse(source,file,lines) {
  const rows=new Map(), turns=new Map()
  let child=/[\\/]subagents[\\/]/.test(file), session=null
  const group=hash(basename(file))
  for(const line of lines){
    if(!line) continue
    let r
    try {r=JSON.parse(line)} catch {continue}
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
      if(r.type!=='assistant'||!m?.id||m.model==='<synthetic>') continue
      const id=hash(source+m.id), u=m.usage
      const parts=[u?.input_tokens,u?.output_tokens,u?.cache_read_input_tokens??0,u?.cache_creation_input_tokens??0]
      rows.set(id,{id,time,source,group,child:child||!!r.isSidechain,expected:null,
        reported:model(m.model),tokens:parts.every(x=>count(x)!==null)?parts.reduce((a,b)=>a+b):null})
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
  return [...rows.values()].map(r=>({...r,status:!r.expected||!r.reported?'unknown':
    r.expected===r.reported?'same':'diff'}))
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
    const lines=chunk(start,stat.size-start).split('\n')
    if(start){
      lines.shift()
      if(source==='Codex') lines.unshift(chunk(0,65536).split('\n')[0])
    }
    const rows=parse(source,path,lines)
    cache.set(path,{version,rows})
    return rows
  } finally {fs.closeSync(fd)}
}

export function scan(){
  const keep=new Set(), rows=new Map(), sources=[]
  for(const [source,dir] of [['Codex',join(process.env.CODEX_HOME||join(homedir(),'.codex'),'sessions')],['Claude',join(homedir(),'.claude','projects')]]){
    const files=[]
    let errors=0
    function walk(folder,depth){
      try{
        for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
          const path=join(folder,entry.name)
          if(entry.isDirectory() && depth>0) walk(path,depth-1)
          if(entry.isFile() && path.endsWith('.jsonl')){
            try {files.push({path,stat:fs.statSync(path)})} catch {errors++}
          }
        }
      } catch {errors++}
    }
    walk(dir,3)
    const recent=files.sort((a,b)=>b.stat.mtimeMs-a.stat.mtimeMs).slice(0,16)
    for(const {path,stat} of recent){
      keep.add(path)
      try{
        for(const row of read(source,path,stat)) if(!rows.has(row.id)) rows.set(row.id,row)
      }catch{errors++}
    }
    sources.push({source,files:recent.length,errors})
  }
  for(const path of cache.keys()) if(!keep.has(path)) cache.delete(path)
  return {sources,rows:[...rows.values()].sort((a,b)=>b.time-a.time),updated:Date.now()}
}
