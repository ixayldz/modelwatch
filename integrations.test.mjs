import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {readDatabase} from './database-readers.mjs'
import {normalizeEditor,editorRows} from './editor-events.mjs'
import {setup} from './editor-setup.mjs'
import {latestAlert,applyPreference} from './comparison.mjs'
import {parse} from './monitor.mjs'

function home(t){
  const root=fs.mkdtempSync(join(tmpdir(),'mw-reader-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  return root
}
test('OpenCode only links the parent in the same session and excludes summary tasks',t=>{
  const path=join(home(t),'opencode.db'),db=new DatabaseSync(path)
  db.exec(`CREATE TABLE session(id TEXT PRIMARY KEY,parent_id TEXT);
    CREATE TABLE message(id TEXT PRIMARY KEY,session_id TEXT,time_created INTEGER,data TEXT);
    INSERT INTO session VALUES ('a',null),('b','a')`)
  const put=db.prepare('INSERT INTO message VALUES(?,?,?,?)')
  put.run('u','a',10,JSON.stringify({role:'user',model:{modelID:'opus'}}))
  const a={role:'assistant',parentID:'u',modelID:'sonnet'}
  put.run('r','a',20,JSON.stringify(a))
  put.run('other','b',30,JSON.stringify(a))
  put.run('summary','a',40,JSON.stringify({...a,summary:true}))
  db.close()
  const rows=readDatabase('OpenCode',path)
  assert.deepEqual(rows.map(x=>x.status),['unknown','diff'])
  assert.equal(rows[0].child,true)
  assert.equal(latestAlert(rows,50).reported,'sonnet')
})
test('T3 Code V2 uses the run selection and provider turn, never the current thread setting',t=>{
  const path=join(home(t),'statev2.sqlite'),db=new DatabaseSync(path)
  db.exec(`CREATE TABLE orchestration_v2_projection_runs(run_id,thread_id,requested_at,payload_json);
    CREATE TABLE orchestration_v2_projection_nodes(node_id,thread_id,run_id,parent_node_id);
    CREATE TABLE orchestration_v2_projection_provider_turns(provider_turn_id,thread_id,node_id,started_at,completed_at,payload_json);
    INSERT INTO orchestration_v2_projection_runs VALUES ('r','t','2026-01-01','{"modelSelection":{"model":"astra"}}');
    INSERT INTO orchestration_v2_projection_nodes VALUES ('n','t','r',NULL),('s','t','r','n');
    INSERT INTO orchestration_v2_projection_provider_turns VALUES
      ('p','t','n',NULL,NULL,'{"model":"luna"}'),
      ('q','t','s',NULL,NULL,'{"model":"opus"}'),
      ('v','t','n',NULL,NULL,'{}')`)
  db.close()
  const rows=readDatabase('T3 Code',path)
  assert.deepEqual(rows.map(x=>x.status),['unknown','unknown','diff'])
  assert.equal(rows[2].expected,'astra')
  assert.equal(rows[1].child,true)
})
for(const source of ['Cursor','Antigravity']){
  test(source+' pairs only the same invocation without retaining input text',()=>{
    const make=(before,model,id)=>JSON.stringify(normalizeEditor(source,{
      modelName:model,model,hookEventName:before?'PreInvocation':'PostInvocation',
      hook_event_name:before?'beforeSubmitPrompt':'afterAgentResponse',conversationId:'private',
      invocationNum:id,initialNumSteps:20,generation_id:String(id),conversation_id:'private',prompt:'private'
    }))
    const lines=[make(true,'opus',1),make(false,'sonnet',2),make(false,'sonnet',1)]
    assert.ok(!lines.join('').includes('private'))
    assert.deepEqual(editorRows(source,lines).map(r=>r.status),['unknown','diff'])
    assert.equal(editorRows(source,[make(true,'auto',1),make(false,'opus',1)])[0].status,'unknown')
  })
  test(source+' connection is idempotent and preserves other hooks',t=>{
    const root=home(t)
    const folder=source==='Cursor'?join(root,'.cursor'):join(root,'.gemini','config')
    fs.mkdirSync(folder,{recursive:true})
    const path=join(folder,'hooks.json')
    const settings=source==='Cursor'?{version:1,hooks:{stop:[{command:'user'}]}}:{other:{Stop:[{command:'user'}]}}
    fs.writeFileSync(path,JSON.stringify(settings))
    setup(source,'install',root)
    const initial=fs.readFileSync(path,'utf8')
    setup(source,'install',root)
    assert.equal(fs.readFileSync(path,'utf8'),initial)
    setup(source,'remove',root)
    assert.deepEqual(JSON.parse(fs.readFileSync(path)),settings)
  })
}
test('Pinned targets apply only to new main agent records and do not replace the original evidence',()=>{
  const prefs={Claude:{model:'opus',since:100}}
  const row={id:'a',source:'Claude',time:101,expected:'sonnet',reported:'sonnet',status:'same'}
  const result=applyPreference(row,prefs)
  assert.equal(result.expected,'sonnet')
  assert.equal(result.status,'diff')
  assert.equal(latestAlert([result],105).expected,'opus')
  assert.equal(latestAlert([result],90000000),null)
  for(const change of [{time:99},{child:true},{reported:'auto'}])
    assert.equal(applyPreference({...row,...change},prefs).status,'same')
})
test('Astra and Luna labels on the same Codex turn trigger a visible warning',()=>{
  const rows=parse('Codex','x',['turn_context','token_usage_record'].map((type,i)=>JSON.stringify({
    type,timestamp:new Date().toISOString(),payload:{turn_id:'t',model:i?'luna':'astra'}})))
  assert.equal(latestAlert(rows,Date.now()).reported,'luna')
})
