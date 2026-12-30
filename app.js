const $=id=>document.getElementById(id)
const labels={same:'Eşleşti',diff:'Farklı',unknown:'Karşılaştırılamadı'}
const clock=t=>new Date(t).toLocaleTimeString('tr-TR')
const date=t=>new Date(t).toLocaleDateString('tr-TR',{day:'2-digit',month:'2-digit'})
let data, filtered=[], limit=40
let alerts=false, lastCheck=0
$('notify').onclick=async()=>{
  if(alerts){
    alerts=false
    $('notify').textContent='Bildirim aç'
    $('notice').textContent=''
    return
  }
  alerts=true
  lastCheck=Date.now()
  $('notify').textContent='Bildirim kapat'
  let desktop=false
  try{ desktop=await Notification.requestPermission()==='granted' }catch{}
  $('notice').textContent='Yeni ana ajan farkları '+(desktop?'masaüstünde ve ':'')+'bu sekmede gösterilecek.'
}
function checkAlerts(){
  if(!alerts)return
  const changes=data.rows.filter(r=>!r.child&&r.status==='diff'&&r.time>lastCheck&&r.time<=data.updated)
  lastCheck=Math.max(lastCheck,data.updated)
  if(!changes.length)return
  const r=changes[0]
  const body=clock(r.time)+' · '+r.source+' · Tur ayarı '+r.expected+' · Kayıt '+r.reported
  $('notice').textContent=body
  try{if(Notification.permission==='granted')new Notification('ModelWatch · Model adları farklı',{body})}catch{}
}
function render(){
  if(!data)return
  $('storage').textContent=data.history?'SQLite geçmişi açık · Son 7 gün · En yeni 20.000 kayıt':'Bellek modu · Kalıcı geçmiş kapalı'
  const span=+$('period').value*3600000, start=data.updated-span
  const bins=Array.from({length:48},()=>({same:0,diff:0,unknown:0,total:0}))
  const counts={same:0,diff:0,unknown:0,total:0}
  filtered=data.rows.filter(r=>{
    if(r.time<start||r.time>data.updated)return false
    if($('role').value!=='all' && r.child!==($('role').value==='child'))return false
    if($('source').value && r.source!==$('source').value)return false
    if(![r.expected,r.reported].join(' ').toLowerCase().includes($('search').value.trim().toLowerCase()))return false
    const bin=bins[Math.min(47,Math.floor((r.time-start)*48/span))]
    bin[r.status]++
    bin.total++
    counts[r.status]++
    counts.total++
    return !$('status').value||r.status===$('status').value
  })
  $('stats').innerHTML=Object.entries({total:'Toplam kayıt',...labels}).map(([k,v])=>
    `<article><small>${v}</small><b class="${k}">${counts[k]}</b></article>`).join('')
  $('coverage').textContent=(counts.same+counts.diff)+' / '+counts.total+' kayıtta iki alan da mevcut'
  const peak=Math.max(1,...bins.map(b=>b.total))
  const tick=i=>span>86400000?date(start+i*span/48):clock(start+i*span/48).slice(0,5)
  $('bars').innerHTML=bins.map((b,i)=>`<div title="${tick(i)} · ${b.total} kayıt" style="height:${100*b.total/peak}%">${Object.keys(labels).map(k=>`<i class="${k}" style="height:${100*b[k]/(b.total||1)}%"></i>`).join('')}</div>`).join('')
  $('ticks').innerHTML=[0,12,24,36,48].map(i=>'<span>'+tick(i)+'</span>').join('')
  $('total').textContent=filtered.length
  $('list').innerHTML=filtered.slice(0,limit).map((r,i)=>`<tr><td><small>${date(r.time)}</small> ${clock(r.time)}</td><td>${r.source}${r.child?' · Alt ajan':''}</td><td>${r.expected||'—'}</td><td>${r.reported||'—'}</td><td>${r.tokens?.toLocaleString('tr-TR')??'—'}</td><td><button class="${r.status}" data-row="${i}">● ${labels[r.status]} ›</button></td></tr>`).join('')||'<tr><td colspan="6">Bu filtrelerle kayıt bulunamadı.</td></tr>'
  $('more').hidden=filtered.length<=limit
  $('sources').textContent=data.sources.map(s=>s.source+' · '+s.files+' dosya'+(s.errors?' · '+s.errors+' erişim hatası':'')).join('   /   ')+'  —  Kapsam ve sınırlar'
}
$('list').onclick=e=>{
  const r=filtered[e.target.dataset.row]
  if(!r)return
  $('info').innerHTML=`<h2 class="${r.status}">${labels[r.status]}</h2>
  <p>${r.source} · ${r.child?'Alt ajan':'Ana ajan'} · ${new Date(r.time).toLocaleString('tr-TR')}</p>
  <p>Dosya kodu ${r.group} · Kayıt ${r.id}</p><hr>
  <p>${r.source==='Codex'?'turn_context.model':'Tur ayarı'}</p><b>${r.expected||'Bilgi yok'}</b>
  <p>${({Codex:'token_usage_record.model',Claude:'message.model',Gemini:'gemini.model',Cursor:'afterAgentResponse.model',Antigravity:'transcript.model'})[r.source]}</p><b>${r.reported||'Bilgi yok'}</b>
  <p>${r.status==='unknown'?'İki model adı birlikte bulunamadı.':r.status==='same'?'Yerel kayıtlardaki iki model adı aynı.':'Model adları farklı. Sürüm ve takma ad farklarını kontrol et.'} Sunucuda çalışan model bağımsız olarak doğrulanamadı.</p>`
  $('detail').showModal()
}
$('more').onclick=()=>{limit+=40;render()}
for(const el of document.querySelectorAll('select,input'))el.oninput=()=>{limit=40;render()}
$('export').onclick=()=>{
  if(!data)return
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify({...data,rows:filtered},null,2)],{type:'application/json'}))
  a.download='modelwatch.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
async function refresh(){
  try{
    data=await (await fetch('/data',{headers:{'X-Monitor':'1'}})).json()
    checkAlerts()
    render()
    $('live').className='same space'
    $('live').textContent='● Yerel izleme · '+clock(data.updated)
  }catch{
    $('live').className='diff space'
    $('live').textContent='Bağlantı kesildi · Veriler güncel değil'
  }finally{setTimeout(refresh,5000)}
}
refresh()
