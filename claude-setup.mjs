import fs from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {directory} from './claude-events.mjs'

const kinds=['SessionStart','PreModelSwitch','PostModelSwitch']
function profile(key,dir){
  const command='"'+process.execPath.replaceAll('\\','/')+'" "'+join(dir,'claude-hook.mjs').replaceAll('\\','/')+'"'
  return {command,env:{
    CLAUDE_CODE_ENABLE_TELEMETRY:'1', OTEL_LOGS_EXPORTER:'otlp',
    OTEL_METRICS_EXPORTER:'none',OTEL_TRACES_EXPORTER:'none',
    OTEL_EXPORTER_OTLP_LOGS_ENDPOINT:'http://127.0.0.1:4783/v1/logs',
    OTEL_EXPORTER_OTLP_LOGS_PROTOCOL:'http/json',OTEL_EXPORTER_OTLP_LOGS_HEADERS:'x-modelwatch='+key,
    OTEL_LOG_USER_PROMPTS:'0',OTEL_LOG_ASSISTANT_RESPONSES:'0',OTEL_LOG_TOOL_DETAILS:'0',
    OTEL_LOG_TOOL_CONTENT:'0',OTEL_LOG_RAW_API_BODIES:'0'
  }}
}

export function configure(action,dir=directory,config=process.env.CLAUDE_CONFIG_DIR||join(homedir(),'.claude')){
  if(!['install','remove','hooks'].includes(action))throw new Error('Use install, hooks or remove')
  const file=join(config,'settings.json'),state=join(dir,'managed.json'),secret=join(dir,'key')
  const original=fs.existsSync(file)?fs.readFileSync(file,'utf8'):'{}'
  const settings=JSON.parse(original.replace(/^\uFEFF/,''))
  const prior=fs.existsSync(state)?JSON.parse(fs.readFileSync(state,'utf8')):null
  const remove=action==='remove'
  if(remove&&!prior)return
  if(!remove&&settings.disableAllHooks)throw new Error('Claude hooks are disabled')
  const key=fs.existsSync(secret)?fs.readFileSync(secret,'utf8'):randomBytes(32).toString('hex')
  const {env,command}=profile(key,dir)
  const useOtel=action==='install'||prior?.otel
  if(!remove&&useOtel){
    for(const [name,value] of Object.entries({...settings.env,...process.env})){
      if(/^(OTEL_|CLAUDE_CODE_ENABLE_TELEMETRY)/.test(name)&&
        !(prior?.otel&&env[name]===value))throw new Error('Existing telemetry configuration: '+name+'. Use hooks only or merge manually.')
    }
  }
  const managed=prior??{emptyEnv:settings.env===undefined,emptyHooks:settings.hooks===undefined,
    present:kinds.filter(k=>settings.hooks?.[k]!==undefined)}
  settings.hooks??={}
  for(const kind of kinds){
    const groups=settings.hooks[kind]??[]
    if(!Array.isArray(groups))throw new Error('Unsupported hook format')
    settings.hooks[kind]=groups.filter(g=>!(g.hooks?.length===1&&g.hooks[0].command===(prior?.command??command)))
    if(!remove)settings.hooks[kind].push({hooks:[{type:'command',command,timeout:3}]})
    else if(!settings.hooks[kind].length&&!managed.present.includes(kind))delete settings.hooks[kind]
  }
  if(useOtel){
    settings.env??={}
    for(const [k,v] of Object.entries(env)){
      if(!remove)settings.env[k]=v
      else if(settings.env[k]===v)delete settings.env[k]
    }
  }
  if(remove){
    if(managed.emptyHooks&&!Object.keys(settings.hooks).length)delete settings.hooks
    if(managed.emptyEnv&&!Object.keys(settings.env??{}).length)delete settings.env
  }else{
    fs.mkdirSync(dir,{recursive:true,mode:0o700})
    fs.mkdirSync(config,{recursive:true,mode:0o700})
    for(const name of ['claude-hook.mjs','claude-events.mjs'])
      fs.copyFileSync(new URL(name,import.meta.url),join(dir,name))
    if(useOtel)fs.writeFileSync(secret,key,{mode:0o600})
    fs.writeFileSync(state,JSON.stringify({...managed,command,otel:!!useOtel}),{mode:0o600})
  }
  const temp=file+'.modelwatch-'+randomBytes(6).toString('hex')
  fs.writeFileSync(temp,JSON.stringify(settings,null,2)+'\n',{flag:'wx',mode:0o600})
  if(fs.existsSync(file)&&(fs.lstatSync(file).isSymbolicLink()||fs.readFileSync(file,'utf8')!==original))
    throw new Error('Settings changed or symlinked. No replacement made.')
  fs.renameSync(temp,file)
  if(remove){
    fs.unlinkSync(state)
    if(fs.existsSync(secret))fs.unlinkSync(secret)
  }
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  configure(process.argv[2])
  console.log('ModelWatch Claude setup complete. Restart Claude Code and ModelWatch.')
}
