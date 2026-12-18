// No requests leave the browser when matching a list. A short task budget allows
// the progress bar, cancellation and input events to run during long jobs.
const kindNames={exact:'Exact',near:'Near match',partial:'Partial',none:'No match'};
function toSelect(c){
 const r=assetFor(c);
 return {kind:c.kind||'near',words:c.q,speaker:c.n||null,speaker_basis:voiceProvenance(c),speaker_inferred:isInferred(c.basis),basis:c.basis||null,title:db[c.v].title,channel:db[c.v].channel,video_id:c.v,start:c.a,end:c.b,source:url(c.v,c.a),track:c.track||c.v,excerpt:r?new URL(r.src,location.href).href:null,excerpt_start:r?+(c.a-r.origin).toFixed(3):null,excerpt_end:r?+(c.b-r.origin).toFixed(3):null,timing:'estimated'}
}
async function searchMany(queries,{limit=5,exact=false,source='',scope='',onProgress,signal}={}){
 if(!Array.isArray(queries)||!queries.every(s=>typeof s==='string'))throw new TypeError('Expected an array of quotes');
 if(!Number.isInteger(limit)||limit<1||limit>100)throw new Error('Choose 1–100 matches per quote.');
 if(!(await archiveLoading))throw Error("Some transcripts could not load. Reload before running a complete batch.");
 const rows=[];
 let t=performance.now();
 for(let i=0;i<queries.length;i++){
  if(signal?.aborted)throw new DOMException('Stopped','AbortError');
  const query=queries[i].trim();
  const matches=quoteSearch(query,{scope,source,limit,exact,brief:true}).map(toSelect);
  rows.push({line:i+1,query,matches,pick:null});
  if(performance.now()-t>25){
   onProgress?.(rows.length,queries.length);await new Promise(r=>setTimeout(r,0));t=performance.now()
  }
 }
 onProgress?.(rows.length,queries.length);return rows
}
window.Soundbites=Object.freeze({searchMany,get ready(){return archiveLoading},search:(q,options)=>quoteSearch(q,{...options,brief:true}).map(toSelect)});
let quoteQueue=[],queueIndex=-1,batchActive=false,job=null,batchExact=false,batchLimit=5;
let dialogPage=0,subset='all',filterText='',workingText='',batchStorage;
function persistQueue(){
 if(!batchStorage)return;
 const tx=batchStorage.transaction('session','readwrite');
 tx.objectStore('session').put({quoteQueue,queueIndex,batchExact,batchLimit},'quotes');
 tx.onabort=()=>toast('Browser storage unavailable. Export to keep your batch.')
}
function initBatch(){
 const nav=document.querySelector('nav');
 const open=document.createElement('button');open.textContent='Batch search';open.id='batchOpen';open.onclick=()=>showBatch();nav.append(open);
 document.body.insertAdjacentHTML('beforeend','<dialog id="batchDialog" aria-labelledby="batchHead"></dialog>');
 $('bar').after(Object.assign(document.createElement('section'),{id:'queueNav',hidden:true}));
 $('batchDialog').oncancel=e=>{if(job)e.preventDefault()};
 try{
  const request=indexedDB.open('soundbites-batch',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('session');
  request.onsuccess=()=>{
   batchStorage=request.result;
   const req=batchStorage.transaction('session').objectStore('session').get('quotes');
   req.onsuccess=()=>{
    if(quoteQueue.length||!req.result||job||$('batchDialog').open)return;
    ({quoteQueue,queueIndex,batchExact,batchLimit}=req.result);
    if(quoteQueue.length)open.textContent='Batch search · '+quoteQueue.length.toLocaleString()
   }
  }
 }catch{}
}
function showBatch(input=!quoteQueue.length){
 if(job)return;
 const dialog=$('batchDialog');
 if(!dialog.open)dialog.showModal();
 dialog.innerHTML='<div class="dialogTop"><h2 id="batchHead">'+(input?'Batch search':'Review quotes')+'</h2>'+iconButton('close','Close batch search','closeBatch')+'</div><div id="batchBody"></div>';
 $('closeBatch').onclick=()=>dialog.close();
 if(input)batchForm();else batchReview()
}
function batchForm(){
 $('batchBody').innerHTML='<p>Paste one quote per line or open a text file. Each quote searches all '+archive.stats.total.toLocaleString()+' videos.</p><textarea id="bulk" aria-label="Quotes, one per line" placeholder="Now we actually have a chance of things working.&#10;It’s the new year, this is amazing.&#10;What kind of world do you want to live in?" rows="9"></textarea>'+
 '<div class="batchLine"><button id="importText">Open .txt</button><input type="file" hidden id="fileQuotes" accept="text/plain,.txt"><span id="nQuotes"></span><span class="push"></span><label><input id="bulkExact" type="checkbox"> Exact only</label><select aria-label="Results per quote" id="bulkLimit"><option value="1">Top match</option><option value="3">Top 3</option><option value="5" selected>Top 5</option><option value="10">Top 10</option></select></div>'+
 '<div id="batchNotice" role="status"></div><div id="batchFoot" class="batchLine">'+(quoteQueue.length?'<button id="cancelEdit">Back to results</button>':'')+'<button id="runBatch" class="primary push">Search quotes</button></div>';
 const lines=()=>$('bulk').value.split(/\r?\n|\r/).map(x=>x.trim()).filter(Boolean);
 const count=()=>{const n=lines().length;$('nQuotes').textContent=n.toLocaleString()+(n===1?' quote':' quotes');$('runBatch').disabled=!n;workingText=$('bulk').value};
 $('bulk').value=workingText;$('bulk').oninput=count;count();
 $('bulk').focus();
 if(quoteQueue.length){
  $('cancelEdit').onclick=()=>showBatch(false);
  $('batchNotice').textContent='Running a new batch replaces the previous results and picks in this browser. Export them first if you need a copy.'
 }
 $('importText').onclick=()=>$('fileQuotes').click();
 $('fileQuotes').onchange=async e=>{let f=e.target.files[0];if(f){$('bulk').value=await f.text();count()}};
 $('runBatch').onclick=async()=>{
  const list=lines(),limit=+$('bulkLimit').value,exact=$('bulkExact').checked;
  if(!list.length)return;
  job=new AbortController();$('closeBatch').disabled=true;
  $('batchBody').innerHTML='<p id="batchStatus" role="status">Searching transcripts…</p><progress id="batchProgress"></progress><div class="batchLine"><button class="push" id="stopBatch">Stop</button></div>';
  $('stopBatch').onclick=()=>job.abort();
  const start=performance.now();
  try{
   await new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)));
   const rows=await searchMany(list,{limit,exact,signal:job.signal,onProgress:(n,total)=>{
    $('batchStatus').textContent='Searched '+n.toLocaleString()+' of '+total.toLocaleString()+' quotes';
    $('batchProgress').value=n/total
   }});
   quoteQueue=rows;batchLimit=limit;batchExact=exact;queueIndex=0;
   dialogPage=0;subset='all';filterText='';workingText='';
   $('batchOpen').textContent='Batch search · '+rows.length.toLocaleString();persistQueue();
   const elapsed=(performance.now()-start)/1000;
   job=null;showBatch(false);$('batchTotals').dataset.seconds=elapsed.toFixed(3)
  }catch(e){
   job=null;showBatch(true);
   $('batchNotice').textContent=e.name==='AbortError'?'Search stopped. Your input is preserved.':'Could not finish this batch. '+e.message
  }
 }
}
function batchReview(){
 let total={exact:0,near:0,partial:0,none:0,picks:0};
 for(const r of quoteQueue){total[r.matches[0]?.kind||'none']++;if(r.pick)total.picks++}
 $('batchBody').innerHTML='<p id="batchTotals">'+quoteQueue.length.toLocaleString()+' quotes · '+total.exact+' exact · '+total.near+' near · '+total.partial+' partial · '+total.none+' unmatched</p>'+
 '<div class="batchLine"><input id="filterQuote" type="search" aria-label="Filter quotes" placeholder="Filter quotes"><select id="filterStatus" aria-label="Match quality"><option value="all">All quotes</option><option value="exact">Exact</option><option value="near">Near match</option><option value="partial">Partial</option><option value="none">No match</option><option value="picks">Picks ('+total.picks+')</option></select></div><div id="batchList"></div>'+
 '<div class="batchLine pages">'+iconButton('prev','Previous page','pagePrev')+'<span id="pageCount"></span>'+iconButton('next','Next page','pageNext')+'<button id="newBatch" class="push">New batch</button></div>'+
 '<div class="batchLine exports"><button id="addPicks"'+(total.picks?'':' hidden')+'>Add picks to cut</button><button id="csvPicks">Picks CSV</button><button id="exportMatches">All results JSON</button><button id="openQuote" class="primary push">Review quote</button></div>';
 $('filterQuote').value=filterText;$('filterStatus').value=subset;
 const paint=()=>{
  const visible=quoteQueue.filter(r=>(subset==='all'||(subset==='picks'?r.pick:(r.matches[0]?.kind||'none')===subset))&&r.query.toLowerCase().includes(filterText.toLowerCase()));
  const pages=Math.ceil(visible.length/40);
  dialogPage=Math.min(dialogPage,Math.max(0,pages-1));
  $('batchList').innerHTML=visible.slice(dialogPage*40,dialogPage*40+40).map(r=>{
   let kind=r.matches[0]?.kind||'none';
   return '<button data-line="'+(r.line-1)+'" '+(queueIndex===r.line-1?'aria-current="true"':'')+'><span>'+r.line+'</span><span>'+esc(r.query)+'</span><small>'+ (r.pick?'Picked':kindNames[kind])+'</small></button>'
  }).join('')||'<p>No quotes match this filter.</p>';
  $('batchList').scrollTop=0;$('pagePrev').disabled=!dialogPage;$('pageNext').disabled=dialogPage+1>=pages;
  $('pageCount').textContent=visible.length?'Page '+(dialogPage+1)+' of '+pages:'0 quotes';
  $('openQuote').disabled=!visible.length;
  $('openQuote').onclick=()=>openQuote(visible.some(r=>r.line===queueIndex+1)?queueIndex:visible[dialogPage*40].line-1);
 };
 $('batchList').onclick=e=>{const row=e.target.closest('[data-line]');if(row)openQuote(+row.dataset.line)};
 $('filterQuote').oninput=e=>{filterText=e.target.value;dialogPage=0;paint()};
 $('filterStatus').onchange=e=>{subset=e.target.value;dialogPage=0;paint()};
 $('pageNext').onclick=()=>{dialogPage++;paint()};$('pagePrev').onclick=()=>{dialogPage--;paint()};
 $('newBatch').onclick=()=>showBatch(true);
 $('addPicks').onclick=()=>{
  const picks=quoteQueue.filter(x=>x.pick).map(toClip);
  if(!picks.length||!confirm('Append '+picks.length+' saved '+(picks.length===1?'pick':'picks')+' to cut '+(draft+1)+' in quote order? Your existing clips will stay in place.'))return;
  const originalLength=cut.length;
  const next=cut.concat(picks);
  try{localStorage.setItem('soundbites2027_'+draft,JSON.stringify(next))}
  catch{alert('The browser could not save these clips. Export your picks as CSV to keep them.');return}
  cut=next;selected=originalLength;$('batchDialog').close();go(0)
 };
 $('exportMatches').onclick=()=>exportResults(false);$('csvPicks').disabled=!total.picks;$('csvPicks').onclick=()=>exportResults(true);
 paint()
}
function exportResults(picks){
 const rows=quoteQueue.filter(r=>r.pick);
 const cell=v=>{let value=String(v??'');return '"'+(/^[\s]*[=+@-]/.test(value)?"'":"")+value.replaceAll('"','""')+'"'};
 const csv=['line,query,match,words,speaker,title,start_seconds,end_seconds,source,excerpt,excerpt_start,excerpt_end,timing,speaker_basis,speaker_inferred',...rows.map(({line,query,pick:c})=>[line,query,c.kind,c.words,c.speaker,c.title,c.start,c.end,c.source,c.excerpt,c.excerpt_start,c.excerpt_end,c.timing,c.speaker_basis,c.speaker_inferred].map(cell).join(','))].join('\r\n');
 const blob=new Blob([picks?csv:JSON.stringify(quoteQueue,null,2)],{type:picks?'text/csv;charset=utf-8':'application/json'});
 const a=document.createElement('a');a.download=picks?'Soundbites picks.csv':'Soundbites results.json';a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
function toClip(row){
 const m=row.pick,asset=assets.find(r=>r.v===m.video_id&&r.origin<=m.start&&m.end<=r.end);
 return {v:m.video_id,q:m.words,n:m.speaker||'',basis:m.basis||undefined,t:asset?.t??m.start,a:m.start,b:m.end,beat:row.query,track:m.track||m.video_id,raw:!asset,kind:m.kind}
}
function openQuote(i){
 if(!quoteQueue[i])return;
 $('batchDialog').close();queueIndex=i;batchActive=true;
 lastVoice=lastSource='';lastSearch=quoteQueue[i].query;lastExact=batchExact;
 if(tab!==1)go(1);else{$('q').value=lastSearch;$('exact').checked=batchExact;$('speaker').value='';$('source').value='';librarySearch()}
 updateQueueBar()
}
function updateQueueBar(){
 const bar=$('queueNav');
 const enabled=batchActive&&tab===1&&!!quoteQueue[queueIndex];bar.hidden=!enabled;
 document.body.classList.toggle('reviewBatch',enabled);
 if(!enabled)return;
 bar.innerHTML='<button id="allQuotes">All quotes</button>'+iconButton('prev','Previous quote','prevQ')+'<span>Quote '+(queueIndex+1)+' of '+quoteQueue.length.toLocaleString()+'</span>'+iconButton('next','Next quote','nextQ')+'<span id="pickInfo"></span><button id="exitQueue" class="push">Exit batch</button>';
 $('prevQ').disabled=queueIndex===0;$('nextQ').disabled=queueIndex===quoteQueue.length-1;
 $('allQuotes').onclick=()=>showBatch(false);
 $('prevQ').onclick=()=>openQuote(queueIndex-1);$('nextQ').onclick=()=>openQuote(queueIndex+1);
 $('exitQueue').onclick=()=>{batchActive=false;updateQueueBar();search()};
 pickStatus()
}
function pickStatus(){
 if(!$('pickInfo'))return;
 const line=quoteQueue[queueIndex],pick=line.pick;
 $('pickInfo').textContent=pick?'Pick saved · '+stamp(pick.start):'';
 if(pick){
  const view=document.createElement('button');view.textContent='Review pick';view.onclick=()=>{
   if(!document.getElementById('hitList')){openQuote(queueIndex);if(!$('hitList'))return}
   const saved=toClip(line);
   let pos=hits.findIndex(c=>c.v===saved.v&&c.a===saved.a&&c.b===saved.b);
   if(pos<0){hits.unshift(saved);$('hitList').innerHTML=hits.map(hitButton).join('');pos=0}
   openHit(pos)
  };$('pickInfo').append(view);
  const b=document.createElement('button');b.textContent='Remove pick';
  b.onclick=()=>{line.pick=null;persistQueue();pickStatus()};$('pickInfo').append(b)
 }
 if($('savePick'))$('savePick').textContent=pick?'Replace pick':'Save pick'
}
function addPickButton(read){
 if(!batchActive||!quoteQueue[queueIndex]||tab!==1)return;
 const b=document.createElement('button');b.id='savePick';b.className='primary';
 $('commit').classList.remove('primary');$('commit').before(b);
 b.onclick=()=>{
  const row=quoteQueue[queueIndex],c=read();
  row.pick=toSelect({...c,kind:norm(c.q)===norm(row.query)?'exact':c.kind==='partial'?'partial':'near'});
  persistQueue();pickStatus();toast('Saved pick for quote '+row.line)
 };
 pickStatus()
}
