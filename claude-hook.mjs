import {appendEvents,hookEvent} from './claude-events.mjs'
try{
  let raw=''
  for await(const chunk of process.stdin.setEncoding('utf8')){
    if(raw.length<=262144)raw+=chunk
  }
  const event=raw.length<=262144&&hookEvent(JSON.parse(raw))
  if(event)appendEvents([event])
}catch{ /* A monitoring error must not block a switch. */ }
console.log('{}')
