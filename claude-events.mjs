import fs from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {createHash} from 'node:crypto'
import {createServer} from 'node:http'

export const directory=join(homedir(),'.modelwatch','claude')
export const digest=value=>createHash('sha256').update(value).digest('hex').slice(0,20)
export const model=x=>typeof x==='string'&&/^[\w.:/+@-]{1,120}(?:\[(?:1m|200k)\])?$/i.test(x)?x:null
const phases=['SessionStart','PreModelSwitch','PostModelSwitch']
const reasons=['command','picker','sdk','auto','resume','startup','clear','compact']
const kinds=['api_request','api_error','api_refusal']
const known=x=>typeof x==='string'&&/^[a-f0-9]{20}$/.test(x)
const integer=x=>Number.isSafeInteger(x)&&x>=0?x:null
const number=x=>x==null?null:integer(Number(x))

// Revalidate the on-disk format before exposing it to either UI.
function clean(e){
  if(!integer(e?.time)||e.time>Date.now()+60000)return null
  if(phases.includes(e.kind)&&known(e.session)&&model(e.to)){
    return {kind:e.kind,time:e.time,session:e.session,from:model(e.from),to:model(e.to),
      requested:model(e.requested),reason:reasons.includes(e.reason)?e.reason:'other',child:e.child===true}
  }
  if(kinds.includes(e.kind)&&known(e.id)){
    return {kind:e.kind,id:e.id,time:e.time,reported:model(e.reported),duration:integer(e.duration),
      input:integer(e.input),output:integer(e.output),fallback:e.kind==='api_refusal'&&e.fallback===true}
  }
  return null
}

export function hookEvent(r){
  if(!r?.session_id||!phases.includes(r.hook_event_name))return null
  return clean({kind:r.hook_event_name,session:digest('session:'+r.session_id),time:Date.now(),
    from:r.from_model,to:r.hook_event_name==='SessionStart'?r.model:r.to_model,
    requested:r.requested_model,reason:r.source,child:!!r.agent_id})
}

export function otlpEvents(data){
  const events=[]
  for(const resource of data.resourceLogs??[]){
    for(const scope of resource.scopeLogs??[]){
      for(const record of scope.logRecords??[]){
        const attributes=new Map()
        for(const {key,value:v} of record.attributes??[]){
          if(v)attributes.set(key,v.stringValue??v.intValue??v.doubleValue??v.boolValue)
        }
        const get=k=>attributes.get(k)
        const name=get('event.name')??record.eventName??record.body?.stringValue
        const kind=String(name).replace(/^claude_code\./,'')
        const request=get('request_id')
        if(!kinds.includes(kind)||typeof request!=='string'||!request)continue
        const stamp=Math.floor(Number(record.timeUnixNano)/1e6)
        const event=clean({kind,id:digest('request:'+request),time:stamp||Date.parse(get('event.timestamp'))||Date.now(),
          reported:get('model'),duration:number(get('duration_ms')),input:number(get('input_tokens')),
          output:number(get('output_tokens')),fallback:[true,'true'].includes(get('server_fallback_hop'))})
        if(event)events.push(event)
      }
    }
  }
  return events
}

export function appendEvents(events,dir=directory){
  if(!events.length)return
  const path=join(dir,'events.jsonl')
  const payload=events.map(e=>JSON.stringify(e)+'\n').join('')
  if(payload.length>2*1024*1024)throw new Error('Oversize batch')
  const write=(fs.statSync(path,{throwIfNoEntry:false})?.size??0)+payload.length>2*1024*1024?fs.writeFileSync:fs.appendFileSync
  write(path,payload,{mode:0o600})
}

export function enrich(rows,dir=directory){
  const path=join(dir,'events.jsonl')
  const switches=[],api=new Map()
  let unreadable=false
  try{
    if(fs.statSync(path).size>3*1024*1024)throw new Error('Oversize log')
    for(const line of fs.readFileSync(path,'utf8').split('\n')){
      if(!line)continue
      let e
      try{e=clean(JSON.parse(line))}catch{continue}
      if(!e||e.time<Date.now()-7*86400000)continue
      if(e.session)switches.push(e)
      else{
        const old=api.get(e.id)
        const item=old?.kind==='api_request'&&e.kind!=='api_request'?old:e
        api.set(e.id,{...item,fallback:!!old?.fallback||e.fallback})
      }
    }
  }catch(err){unreadable=err.code!=='ENOENT'}
  switches.sort((a,b)=>b.time-a.time)
  const matches=new Set()
  const enriched=rows.map(r=>{
    if(r.source!=='Claude')return r
    const telemetry=api.get(r.id)
    if(!telemetry)return r
    matches.add(r.id)
    return {...r,telemetry,disagrees:!!(r.reported&&telemetry.reported&&telemetry.reported!==r.reported)}
  })
  return {rows:enriched,claude:{switches:switches.slice(0,100),requests:api.size,matched:matches.size,
    events:[...api.values()].sort((a,b)=>b.time-a.time).slice(0,100),unreadable}}
}

export function collector(key,dir=directory,port=4783){
  const server=createServer({requestTimeout:5000},async(req,res)=>{
    if(req.method!=='POST'||req.url!=='/v1/logs'||req.headers.origin||
      req.headers['x-modelwatch']!==key||!key||req.headers.host!=='127.0.0.1:'+server.address().port||
      !/^application\/json\b/i.test(req.headers['content-type']||''))return res.writeHead(403).end()
    const chunks=[]
    let size=0
    try{
      for await(const chunk of req){
        size+=chunk.length
        if(size>4194304)return res.writeHead(413).end()
        chunks.push(chunk)
      }
      const events=otlpEvents(JSON.parse(Buffer.concat(chunks).toString()))
      appendEvents(events,dir)
      res.writeHead(200,{'Content-Type':'application/json'}).end('{}')
    }catch{res.writeHead(400).end()}
  })
  server.on('error',e=>console.error('ModelWatch OTLP:',e.code))
  server.listen(port,'127.0.0.1')
  return server
}

export function startCollector(){
  try{
    const key=fs.readFileSync(join(directory,'key'),'utf8').trim()
    if(/^[a-f0-9]{64}$/.test(key))return collector(key)
  }catch(e){if(e.code!=='ENOENT')console.error('ModelWatch OTLP:',e.code)}
}
