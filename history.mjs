import {DatabaseSync} from 'node:sqlite'

// Keep only normalized records. Never store original lines or source paths.
export function openHistory(path){
  const db=new DatabaseSync(path)
  db.exec(`CREATE TABLE IF NOT EXISTS records (
    id TEXT PRIMARY KEY, time INTEGER, turn TEXT, body TEXT
  );
  CREATE INDEX IF NOT EXISTS by_time ON records(time);
  CREATE INDEX IF NOT EXISTS by_turn ON records(turn);`)
  const save=db.prepare('INSERT OR REPLACE INTO records VALUES(?,?,?,?)')
  const purge=db.prepare('DELETE FROM records WHERE time < ?')
  const select=db.prepare('SELECT body FROM records ORDER BY time DESC LIMIT 20000')
  const find=db.prepare('SELECT body FROM records WHERE turn=? AND json_extract(body,\'$.expected\') IS NOT NULL LIMIT 1')
  return (rows,now)=>{
    const start=now-7*86400000
    db.exec('BEGIN')
    try{
      purge.run(start)
      for(const row of rows){
        if(row.pending || row.time<start || row.time>now) continue
        const record={...row}
        if(row.turn && !row.expected){
          const previous=find.get(row.turn)
          if(previous){
            record.expected=JSON.parse(previous.body).expected
            if(record.reported) record.status=record.expected===record.reported?'same':'diff'
          }
        }
        save.run(row.id,row.time,row.turn??null,JSON.stringify(record))
      }
      db.exec('COMMIT')
    }catch(e){db.exec('ROLLBACK');throw e}
    const results=select.all().map(r=>JSON.parse(r.body))
    const seen=new Set(results.map(r=>r.turn))
    return results.concat(rows.filter(r=>r.pending&&!seen.has(r.turn))).sort((a,b)=>b.time-a.time)
  }
}
