import test from 'node:test'
import assert from 'node:assert/strict'
import {parse} from './monitor.mjs'
import {openHistory} from './history.mjs'
const line=(type,model,turn_id='t')=>JSON.stringify({timestamp:'2026-12-30T10:00:00Z',type,payload:{turn_id,model}})
const context=line('turn_context','astra')
const usage=line('token_usage_record','luna')
test('Farklı adlar yalnızca aynı turda karşılaştırılır',()=>{
  assert.equal(parse('Codex','a',[context,usage])[0].status,'diff')
  const rows=parse('Codex','a',[context,line('token_usage_record','luna','b')])
  assert.deepEqual(rows.map(r=>r.status),['unknown','unknown'])
})
test('Alt ajan ve eksik satır',()=>{
  const [r]=parse('Codex','a',['{"type":"session_meta","payload":{"parent_thread_id":"p"}}',context,line('token_usage_record','astra'),'{'])
  assert.equal(r.child,true)
  assert.equal(r.status,'same')
})
test('Claude tekrarları birleşir ve içerik taşınmaz',()=>{
  const msg=JSON.stringify({type:'assistant',timestamp:'2026-12-30',message:{id:'secret',content:'secret',model:'opus'}})
  const rows=parse('Claude',String.raw`D:\projects\session\subagents\a.jsonl`,[msg,msg])
  assert.equal(rows.length,1)
  assert.equal(rows[0].status,'unknown')
  assert.equal(rows[0].child,true)
  assert.ok(!JSON.stringify(rows).includes('secret'))
})
test('Geçersiz model adları gösterilmez',()=>{
  assert.equal(parse('Codex','a',[context,line('token_usage_record','<img>')])[0].reported,null)
})
test('Geçmiş kayıtları birleştirir, tur ayarını korur ve yedi günden sonra siler',()=>{
  const merge=openHistory(':memory:')
  const rows=parse('Codex','a',[context,usage])
  const now=rows[0].time
  assert.equal(merge(rows,now).length,1)
  assert.equal(merge(rows,now).length,1)
  assert.equal(merge(parse('Codex','a',[usage]),now)[0].status,'diff')
  assert.equal(merge([],now+8*86400000).length,0)
})
test('Bekleyen tur tamamlanınca tek kullanım satırı kalır',()=>{
  const merge=openHistory(':memory:')
  const [pending]=parse('Codex','a',[context])
  assert.equal(merge([pending],pending.time)[0].pending,true)
  assert.equal(merge([pending,...parse('Codex','a',[context,usage])],pending.time).length,1)
})
