import {model} from './claude-events.mjs'
export function compare(expected,reported){
  const missing=x=>!x||/^(auto|default|unknown|automatic|auto-select)$/i.test(x)
  if(missing(expected)||missing(reported))return 'unknown'
  return expected===reported?'same':'diff'
}

export function applyPreference(row,prefs){
  const pref=prefs?.[row.source]
  const target=model(pref?.model)
  if(row.child||row.conflict||!Number.isSafeInteger(pref?.since)||pref.since>row.time||
    compare(target,row.reported)==='unknown')return row
  const different=target!==row.reported
  return {...row,target,status:different?'diff':row.status}
}

export function latestAlert(rows,now){
  const incidents=rows.filter(r=>!r.child&&!r.conflict&&
    (r.status==='diff'||r.disagrees||r.telemetry?.fallback)&&r.time<=now&&r.time>=now-86400000)
  if(!incidents.length)return null
  const row=incidents[0]
  const pinned=row.target&&row.target!==row.reported
  return {id:row.id,time:row.time,source:row.source,count:incidents.length,
    expected:pinned?row.target:row.disagrees?row.reported:row.expected,
    reported:row.disagrees&&!pinned?row.telemetry.reported:row.reported,
    type:pinned?'target':row.disagrees?'telemetry':row.telemetry?.fallback?'fallback':'names'}
}
