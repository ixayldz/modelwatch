import {scan} from './monitor.mjs'
import {openHistory} from './history.mjs'
import {homedir} from 'node:os'
import {join} from 'node:path'

const history=process.argv.includes('--history')?openHistory(join(homedir(),'.modelwatch.sqlite')):null
function tick(){
  const {rows,updated,sources}=scan()
  const recent=(history?history(rows,updated):rows).filter(r=>!r.child && r.time<=updated)
  const latest=source=>recent.find(r=>r.source===source)??null
  const items=Object.fromEntries(sources.map(s=>[s.source,latest(s.source)]))
  console.log(JSON.stringify({...items,sources,latest:recent[0]??null,
    errors:sources.reduce((n,s)=>n+s.errors,0)}))
}
process.stdout.on('error',()=>process.exit(0))
tick()
if(!process.argv.includes('--once'))setInterval(tick,5000)
