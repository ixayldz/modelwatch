import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {existsSync,statSync} from 'node:fs'
import {digest,model} from './claude-events.mjs'
import {compare} from './comparison.mjs'

const openCode=`
  WITH recent AS (SELECT rowid AS seq,id,session_id,time_created,data
      FROM message ORDER BY rowid DESC LIMIT 1500)
  SELECT a.id,a.session_id AS session,a.time_created AS time,s.parent_id IS NOT NULL AS child,
    json_extract(u.data,'$.model.modelID') AS expected,
    json_extract(a.data,'$.modelID') AS reported,
    json_extract(a.data,'$.tokens.total') AS tokens
  FROM recent a
  LEFT JOIN message u ON u.id=json_extract(a.data,'$.parentID')
    AND u.session_id=a.session_id AND json_extract(u.data,'$.role')='user'
  LEFT JOIN session s ON s.id=a.session_id
  WHERE json_extract(a.data,'$.role')='assistant'
  AND coalesce(json_extract(a.data,'$.summary'),0)=0
  ORDER BY a.seq DESC LIMIT 500`

const t3=`
  SELECT t.provider_turn_id AS id,t.thread_id AS session,
    coalesce(t.completed_at,t.started_at,r.requested_at) AS time,
    n.parent_node_id IS NOT NULL AS child,
    CASE WHEN n.parent_node_id IS NULL THEN json_extract(r.payload_json,'$.modelSelection.model') END AS expected,
    json_extract(t.payload_json,'$.model') AS reported
  FROM orchestration_v2_projection_provider_turns t
  JOIN orchestration_v2_projection_nodes n ON n.node_id=t.node_id AND n.thread_id=t.thread_id
  JOIN orchestration_v2_projection_runs r ON r.run_id=n.run_id AND r.thread_id=t.thread_id
  ORDER BY t.rowid DESC LIMIT 500`

const cache=new Map()
export function readDatabase(source,path){
  const version=[path,path+'-wal'].map(p=>{
    const s=statSync(p,{throwIfNoEntry:false})
    return s?.size+':'+s?.mtimeMs
  }).join('/')
  if(cache.get(path)?.version===version)return cache.get(path).rows
  const db=new DatabaseSync(path,{readOnly:true})
  try{
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=150')
    const rows=[]
    for(const item of db.prepare(source==='OpenCode'?openCode:t3).all()){
      const time=typeof item.time==='number'?item.time:Date.parse(item.time)
      if(!Number.isSafeInteger(time)||time<=0||!item.id)continue
      const child=!!item.child
      const reported=model(item.reported),expected=model(item.expected)
      if(!expected&&!reported)continue
      rows.push({id:digest(source+':'+item.id),source,group:digest(source+':'+item.session),
        time,child,expected,reported,tokens:Number.isSafeInteger(item.tokens)?item.tokens:null,
        status:compare(expected,reported)})
    }
    cache.set(path,{version,rows})
    return rows
  }finally{db.close()}
}

export function databases(home,env=process.env){
  const t3Home=env.T3CODE_HOME||join(home,'.t3')
  const paths={
    OpenCode:env.OPENCODE_DB||join(env.XDG_DATA_HOME||join(home,'.local','share'),'opencode','opencode.db'),
    'T3 Code':env.MODELWATCH_T3_DB||join(t3Home,'userdata','statev2.sqlite')
  }
  return Object.entries(paths).map(([source,path])=>{
    const files=existsSync(path)?1:0
    const detected=!!files||(source==='T3 Code'&&existsSync(t3Home))
    try{return {source,files,detected,errors:0,records:files?readDatabase(source,path):[]}}
    catch{return {source,files,detected,errors:1,records:[]}}
  })
}
