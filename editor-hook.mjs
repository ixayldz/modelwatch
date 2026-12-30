import {normalizeEditor} from './editor-events.mjs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import fs from 'node:fs'

const source=process.argv[2]
let response={}
try{
  let raw=''
  for await(const part of process.stdin.setEncoding('utf8'))if(raw.length<=4194304)raw+=part
  if(raw.length<=4194304&&['Cursor','Antigravity'].includes(source)){
    const e=JSON.parse(raw)
    if(e.hook_event_name==='beforeSubmitPrompt')response={continue:true}
    const event=normalizeEditor(source,e)
    if(event){
      const dir=join(homedir(),'.modelwatch',source.toLowerCase())
      fs.mkdirSync(dir,{recursive:true,mode:0o700})
      const path=join(dir,'events.jsonl')
      const write=(fs.statSync(path,{throwIfNoEntry:false})?.size??0)>2097152?fs.writeFileSync:fs.appendFileSync
      write(path,JSON.stringify(event)+'\n',{mode:0o600})
    }
  }
}catch{}
console.log(JSON.stringify(response))
