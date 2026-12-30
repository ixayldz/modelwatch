import {scan} from './monitor.mjs'
import {latestAlert} from './comparison.mjs'
import {startCollector} from './claude-events.mjs'
if(!process.argv.includes('--once'))startCollector()
import {openHistory} from './history.mjs'
import {homedir} from 'node:os'
import {join} from 'node:path'

const history=process.argv.includes('--history')?openHistory(join(homedir(),'.modelwatch.sqlite')):null
function tick(){
  const {rows,updated,sources,claude}=scan()
  const recent=(history?history(rows,updated):rows).filter(r=>!r.child && r.time<=updated)
  const latest=source=>recent.find(r=>r.source===source)??null
  const items=Object.fromEntries(sources.map(s=>[s.source,latest(s.source)]))
  const main=recent.filter(r=>r.source==='Claude')
  const counts={total:main.length,diff:main.filter(r=>r.status==='diff').length,
    unknown:main.filter(r=>r.status==='unknown').length,children:rows.filter(r=>r.source==='Claude'&&r.child).length}
  const change=claude.switches.find(s=>!s.child&&s.kind!=='SessionStart')
  console.log(JSON.stringify({...items,sources,latest:recent[0]??null,counts,change,alert:latestAlert(recent,updated),
    errors:sources.reduce((n,s)=>n+s.errors,0)}))
}
process.stdout.on('error',()=>process.exit(0))
tick()
if(!process.argv.includes('--once'))setInterval(tick,5000)
