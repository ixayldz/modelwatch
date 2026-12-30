import test from 'node:test'
import assert from 'node:assert/strict'
import {parse} from './monitor.mjs'
import {normalizeEditor} from './editor-events.mjs'
const normalizeCursor=e=>normalizeEditor('Cursor',e)
const timestamp='2026-12-30T10:00:00Z'
test('Gemini CLI JSON and JSONL isolate model messages',()=>{
  const item={timestamp,type:'gemini',model:'gemini-pro',tokens:{total:40}}
  for(const data of [item,{messages:[item,{...item,type:'user'}]}]){
    const rows=parse('Gemini','test',[JSON.stringify(data)])
    assert.equal(rows.length,1)
    assert.equal(rows[0].tokens,40)
    assert.equal(rows[0].status,'unknown')
  }
})
test('Antigravity steps from different transcripts do not collide',()=>{
  const step={source:'MODEL',model:'gemini-example',step_index:1,created_at:timestamp}
  const read=file=>parse('Antigravity',file,[JSON.stringify(step),JSON.stringify({...step,source:'USER'})])
  const rows=read('a/transcript.jsonl')
  assert.equal(rows.length,1)
  assert.notEqual(rows[0].id,read('b/transcript.jsonl')[0].id)
  assert.equal(rows[0].expected,null)
})
test('Cursor accepts only a reported model and discards message contents',()=>{
  const event={hook_event_name:'afterAgentResponse',model:'auto',text:'private'}
  const raw=JSON.stringify(normalizeCursor(event))
  assert.ok(!raw.includes('private'))
  assert.equal(parse('Cursor','test',[raw])[0].status,'unknown')
  assert.equal(normalizeCursor({...event,model:null}),null)
  assert.equal(normalizeCursor({...event,hook_event_name:'stop'}),null)
})
