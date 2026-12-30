import {digest,model} from './claude-events.mjs'
import {compare} from './comparison.mjs'
import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
import {join} from 'node:path'

export function normalizeEditor(source,e){
  const cursor=source==='Cursor'
  const kind=cursor?e?.hook_event_name:e?.hookEventName
  const before=kind===(cursor?'beforeSubmitPrompt':'PreInvocation')
  if(!before&&kind!==(cursor?'afterAgentResponse':'PostInvocation'))return null
  const name=model(cursor?e.model:e.modelName)
  if(!name)return null
  const conversation=cursor?e.conversation_id:e.conversationId
  const invocation=cursor?e.generation_id:
    Number.isInteger(e.invocationNum)&&Number.isInteger(e.initialNumSteps)?[e.initialNumSteps,e.invocationNum]:null
  const key=conversation&&invocation?digest(JSON.stringify([source,conversation,invocation])):null
  if(before&&!key)return null
  return {type:kind,model:name,timestamp:new Date().toISOString(),key,id:randomUUID(),
    child:cursor?!!(e.parent_conversation_id||e.subagent_id):!!(e.rootConversationId&&e.rootConversationId!==conversation)}
}

export function editorRows(source,lines){
  const pending=new Map(),results=new Map()
  const cursor=source==='Cursor'
  for(const line of lines){
    let e
    try{e=JSON.parse(line)}catch{continue}
    const name=model(e?.model),time=Date.parse(e?.timestamp)
    if(!name||!Number.isFinite(time))continue
    const key=typeof e.key==='string'&&/^[a-f0-9]{20}$/.test(e.key)?e.key:null
    if(e.type===(cursor?'beforeSubmitPrompt':'PreInvocation')){
      if(key)pending.set(key,{time,name,child:!!e.child})
      continue
    }
    if(e.type!==(cursor?'afterAgentResponse':'PostInvocation'))continue
    const pre=pending.get(key)
    const matched=pre&&time>=pre.time&&time-pre.time<3600000&&pre.child===!!e.child
    const expected=matched?pre.name:null
    const id=digest(source+':'+(matched?key+':'+pre.time:e.id||time))
    const old=results.get(id)
    const conflict=!!(old&&(old.conflict||old.reported!==name))
    results.set(id,{id,source,group:key??id,expected,reported:name,time,child:!!e.child,tokens:null,
      evidence:'hook',conflict,status:conflict?'unknown':compare(expected,name)})
  }
  return [...results.values()]
}

export function readEditor(source,home){
  const path=join(home,'.modelwatch',source.toLowerCase(),'events.jsonl')
  if(!fs.existsSync(path))return []
  if(fs.statSync(path).size>3*1024*1024)throw new Error('Oversized event file')
  return editorRows(source,fs.readFileSync(path,'utf8').split('\n'))
}
