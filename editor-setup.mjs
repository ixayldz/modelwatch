import fs from 'node:fs'
import {homedir} from 'node:os'
import {join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'

export function setup(source,action,home=homedir()){
  if(!['Cursor','Antigravity'].includes(source)||!['install','remove'].includes(action))
    throw new Error('Use node editor-setup.mjs Cursor|Antigravity install|remove')
  const cursor=source==='Cursor',install=action==='install'
  const config=cursor?join(home,'.cursor','hooks.json'):join(home,'.gemini','config','hooks.json')
  const dir=join(home,'.modelwatch','editor-hooks')
  const script=join(dir,'editor-hook.mjs')
  const cmd=path=>'"'+process.execPath.replaceAll('\\','/')+'" "'+path.replaceAll('\\','/')+'"'
  const command=cmd(script)+' '+source
  const old=cmd(fileURLToPath(new URL('cursor-hook.mjs',import.meta.url)))
  if(!fs.existsSync(config)&&!install)return
  if(fs.existsSync(config)&&fs.lstatSync(config).isSymbolicLink())throw new Error('Symlinked settings')
  const raw=fs.existsSync(config)?fs.readFileSync(config,'utf8'):null
  const cfg=JSON.parse((raw??'{}').replace(/^\uFEFF/,''))
  if(!cfg||typeof cfg!=='object'||Array.isArray(cfg))throw new Error('Unsupported hook settings')
  if(cursor){
    cfg.version??=1
    cfg.hooks??={}
    if(cfg.version!==1||Array.isArray(cfg.hooks))throw new Error('Unsupported Cursor hooks')
    for(const type of ['beforeSubmitPrompt','afterAgentResponse']){
      const entries=cfg.hooks[type]??[]
      const keep=entries.filter(e=>![command,old].includes(e.command?.replaceAll('\\','/')))
      if(install)keep.push({command})
      if(keep.length)cfg.hooks[type]=keep
      else delete cfg.hooks[type]
    }
  }else{
    const hook=[{type:'command',command,timeout:4}]
    const managed={PreInvocation:hook,PostInvocation:hook}
    if(cfg.ModelWatch&&JSON.stringify(cfg.ModelWatch)!==JSON.stringify(managed))
      throw new Error('Existing ModelWatch hook was customized')
    if(install)cfg.ModelWatch=managed
    else delete cfg.ModelWatch
  }
  if(install){
    fs.mkdirSync(dir,{recursive:true,mode:0o700})
    for(const name of ['editor-hook.mjs','editor-events.mjs','claude-events.mjs','comparison.mjs'])
      fs.copyFileSync(new URL(name,import.meta.url),join(dir,name))
    fs.mkdirSync(dirname(config),{recursive:true})
  }
  const tmp=config+'.'+randomUUID()+'.tmp'
  if((fs.existsSync(config)?fs.readFileSync(config,'utf8'):null)!==raw)throw new Error('Concurrent settings update')
  fs.writeFileSync(tmp,JSON.stringify(cfg,null,2)+'\n',{flag:'wx',mode:0o600})
  fs.renameSync(tmp,config)
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  setup(process.argv[2],process.argv[3])
  console.log('ModelWatch editor settings updated. Restart the editor.')
}
