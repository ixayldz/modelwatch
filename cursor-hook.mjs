import {mkdirSync,appendFileSync,statSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'

export function normalizeCursor(event){
  if(event?.hook_event_name!=='afterAgentResponse'||typeof event.model!=='string'||
      !/^[\w.:/+@-]{1,120}$/.test(event.model))return null
  return {type:'afterAgentResponse',timestamp:new Date().toISOString(),id:randomUUID(),model:event.model}
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  if(process.argv.includes('--config')){
    const command='"'+process.execPath+'" "'+fileURLToPath(import.meta.url)+'"'
    console.log(JSON.stringify({version:1,hooks:{afterAgentResponse:[{command}]}},null,2))
  }else{
    try{
      let raw='',bytes=0
      for await(const chunk of process.stdin.setEncoding('utf8')){
        bytes+=chunk.length
        if(bytes<=4*1024*1024)raw+=chunk
      }
      const event=bytes<=4*1024*1024?normalizeCursor(JSON.parse(raw)):null
      if(event){
        const dir=join(homedir(),'.modelwatch','cursor')
        mkdirSync(dir,{recursive:true,mode:0o700})
        const file=join(dir,'events.jsonl')
        const write=(statSync(file,{throwIfNoEntry:false})?.size??0)>2*1024*1024?writeFileSync:appendFileSync
        write(file,JSON.stringify(event)+'\n',{mode:0o600})
      }
    }catch{ /* Monitoring must never interrupt the editor. */ }
    console.log('{}')
  }
}
