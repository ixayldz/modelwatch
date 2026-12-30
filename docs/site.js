const $=q=>document.querySelector(q)
const controls=[...document.querySelectorAll('.switch button')]
let mode=1,tr=(localStorage.getItem('lang')||navigator.language).startsWith('tr')
const notes=[
 ['Both fields say atlas-pro. The local names agree.','İki alanda da atlas-pro yazıyor. Yerel adlar eşleşiyor.'],
 ['The usage record says atlas-mini. Check for an alias or version change before drawing conclusions.','Kullanım kaydında atlas-mini yazıyor. Önce takma ad veya sürüm farkını kontrol et.'],
 ['Claude Code reports a model, but the selection is missing. This record stays unclassified.','Claude Code bir model bildiriyor ancak seçim bilgisi yok. Bu kayıt karşılaştırılamıyor.']
]
function draw(){
  controls.forEach((b,i)=>b.setAttribute('aria-pressed',i===mode))
  $('.machine').style.setProperty('--ink',['#70f6bb','#ffaf72','#bbc8ff'][mode])
  $('#sample').textContent=mode===2?'Claude Code / 14:10':'Codex / 14:08:36'
  $('#from').textContent=mode===2?'—':'atlas-pro'
  $('#field').textContent=mode===2?(tr?'Tur ayarı':'Turn setting'):'turn_context.model'
  $('#output').textContent=mode===2?'message.model':'token_usage_record.model'
  $('#to').textContent=['atlas-pro','atlas-mini','orion'][mode]
  $('#note').textContent=notes[mode][+tr]
  let svg=''
  for(let i=-24;i<=24;i++){
    const x=260+i*1.8, w=i*9.5
    const d=`M${x} 4 C${x} 46 ${260+w} 44 ${260+w} 118 S${x} 184 ${x} 232`
    const alt=mode===1&&i>0
    svg+=`<path d="${d}" stroke="${alt?'var(--ink)':mode===2?'#bbc8ff':'#70f6bb'}" fill="none" stroke-width="1.2" opacity="${.5+Math.abs(i)/50}" ${mode===2?'stroke-dasharray="3 6"':''}/>`
    if(i%4===0&&!matchMedia('(prefers-reduced-motion: reduce)').matches)svg+=`<circle r="2.6" fill="#fff"><animateMotion dur="3.8s" repeatCount="indefinite" begin="-${Math.abs(i)*.22}s" path="${d}"/></circle>`
  }
  $('#trace').innerHTML=svg
}
function language(){
  document.documentElement.lang=tr?'tr':'en'
  $('#lang').textContent=tr?'EN':'TR'
  for(const el of document.querySelectorAll('[data-tr]')){
    el.dataset.en??=el.textContent
    el.textContent=tr?el.dataset.tr:el.dataset.en
  }
  draw()
}
controls.forEach((el,i)=>el.onclick=()=>{mode=i;draw()})
$('#lang').onclick=()=>{tr=!tr;localStorage.setItem('lang',tr?'tr':'en');language()}
$('#copy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('code').textContent);$('#copy').textContent=tr?'Kopyalandı':'Copied'}
  catch{window.getSelection().selectAllChildren($('code'));$('#copy').textContent='Ctrl+C'}
  setTimeout(()=>$('#copy').textContent=tr?'Kopyala':'Copy',2000)
}
language()
