import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import fs from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {parse} from './monitor.mjs'
import {configure} from './claude-setup.mjs'
import {appendEvents,hookEvent,collector,enrich} from './claude-events.mjs'

function fixture(t){
  const base=fs.mkdtempSync(join(tmpdir(),'modelwatch-test-'))
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  return base
}
const requestId='private-request',sessionId='private-session'
const line=(requestedModel,model,id='m1')=>JSON.stringify({
  type:'assistant',timestamp:new Date().toISOString(),requestId,sessionId,requestedModel,
  message:{id,model,content:'private-response'}
})
const read=(...lines)=>parse('Claude','test.jsonl',lines)
test('Claude joins fragments by requestId without treating missing fields as a match',()=>{
  const [r,...others]=read(line('opus','opus'),line(undefined,'opus','m2'))
  assert.equal(r.status,'same')
  assert.equal(others.length,0)
  assert.equal(read(line('opus','sonnet'))[0].status,'diff')
  assert.equal(read(line(undefined,'opus'))[0].status,'unknown')
  assert.equal(read(line('opus','opus'),line('opus','sonnet'))[0].status,'unknown')
  assert.doesNotMatch(JSON.stringify(r),/private-/)
})
test('Switches are separate from requests, including auto, resume and user actions',t=>{
  const dir=fixture(t)
  const events=['picker','auto','resume'].map(source=>hookEvent({session_id:sessionId,source,
    hook_event_name:'PostModelSwitch',from_model:'opus',to_model:'sonnet',prompt:'private-prompt'}))
  appendEvents(events,dir)
  const result=enrich(read(line('opus','opus')),dir)
  assert.equal(result.rows.length,1)
  assert.equal(result.rows[0].status,'same')
  assert.equal(result.claude.switches.length,3)
  assert.ok(result.claude.switches.every(e=>e.session===result.rows[0].session))
  assert.doesNotMatch(JSON.stringify(result),/private-/)
})
test('HTTP OTLP rejects unauthenticated writes, joins fallback and keeps only model metadata',async t=>{
  const dir=fixture(t),server=collector('test-key',dir,0)
  t.after(()=>server.close())
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port+'/v1/logs'
  function log(name,fields){
    const attributes=Object.entries({'event.name':name,request_id:requestId,prompt:'private-prompt',...fields})
      .map(([key,v])=>({key,value:{[typeof v==='boolean'?'boolValue':'stringValue']:v}}))
    return {attributes}
  }
  const logRecords=[log('api_request',{model:'sonnet',duration_ms:'260',input_tokens:'40'}),
    log('api_refusal',{server_fallback_hop:true}),log('tool_result',{})]
  const body=JSON.stringify({resourceLogs:[{scopeLogs:[{logRecords}]}]})
  const headers={'content-type':'application/json'}
  assert.equal((await fetch(url,{method:'POST',headers,body})).status,403)
  headers['x-modelwatch']='test-key'
  assert.equal((await fetch(url,{method:'POST',headers,body})).status,200)
  const result=enrich(read(line('opus','opus')),dir)
  assert.equal(result.claude.matched,1)
  assert.equal(result.claude.requests,1)
  assert.equal(result.rows[0].disagrees,true)
  assert.equal(result.rows[0].telemetry.duration,260)
  assert.equal(result.rows[0].telemetry.fallback,true)
  assert.doesNotMatch(fs.readFileSync(join(dir,'events.jsonl'),'utf8'),/private-|tool_result/)
})
test('Installer preserves unrelated settings, supports repeat installation and removal',t=>{
  const home=fixture(t),dir=join(home,'.modelwatch','claude')
  const file=join(home,'settings.json')
  const original={env:{OTHER:'untouched'},hooks:{SessionStart:[{hooks:[{command:'existing'}]}]}}
  fs.writeFileSync(file,JSON.stringify(original))
  configure('hooks',dir,home)
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).env,original.env)
  configure('install',dir,home)
  configure('install',dir,home)
  const config=JSON.parse(fs.readFileSync(file))
  assert.equal(config.hooks.SessionStart.length,2)
  assert.equal(config.env.OTEL_EXPORTER_OTLP_LOGS_PROTOCOL,'http/json')
  for(const hook_event_name of ['SessionStart','PreModelSwitch','PostModelSwitch']){
    const input=JSON.stringify({hook_event_name,session_id:sessionId,model:'opus',from_model:'opus',to_model:'sonnet'})
    const run=spawnSync(process.execPath,[join(dir,'claude-hook.mjs')],{
      env:{...process.env,HOME:home,USERPROFILE:home},input,encoding:'utf8'})
    assert.equal(run.stdout.trim(),'{}')
  }
  assert.equal(enrich([],dir).claude.switches.length,3)
  configure('remove',dir,home)
  assert.deepEqual(JSON.parse(fs.readFileSync(file)),original)
})
test('Installer never redirects an existing telemetry destination',t=>{
  const home=fixture(t),file=join(home,'settings.json')
  const original=JSON.stringify({env:{OTEL_EXPORTER_OTLP_ENDPOINT:'https://example.org'}})
  fs.writeFileSync(file,original)
  assert.throws(()=>configure('install',join(home,'test'),home),/Existing telemetry/)
  assert.equal(fs.readFileSync(file,'utf8'),original)
})
