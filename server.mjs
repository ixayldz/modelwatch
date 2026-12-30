import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {scan} from './monitor.mjs'
import {startCollector} from './claude-events.mjs'
startCollector()
import {homedir} from 'node:os'
import {join} from 'node:path'
const history=process.argv.includes('--history')
  ? (await import('./history.mjs')).openHistory(join(homedir(),'.modelwatch.sqlite'))
  : null
const host='127.0.0.1:4782'
let data
function update(){
  const snapshot=scan()
  if(history) snapshot.rows=history(snapshot.rows,snapshot.updated)
  data={...snapshot,history:!!history}
}
if(history){
  update()
  setInterval(update,5000)
}
createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  res.setHeader('X-Content-Type-Options','nosniff')
  const mime={'/':'text/html','/app.js':'text/javascript','/data':'application/json'}
  if(req.headers.host!==host || req.method!=='GET'||!Object.hasOwn(mime,req.url)||
    (req.url==='/data' && req.headers['x-monitor']!=='1')){
    res.writeHead(403).end()
    return
  }
  res.setHeader('Content-Type',mime[req.url]+'; charset=utf-8')
  if(req.url==='/data'){
    if(!data||(!history&&Date.now()-data.updated>4000)) update()
    res.end(JSON.stringify(data))
  }else res.end(readFileSync(new URL(req.url==='/'?'index.html':'app.js',import.meta.url)))
}).listen(4782,'127.0.0.1',()=>console.log('ModelWatch http://'+host))
