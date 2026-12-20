/* Search results navigate complete source transcripts. Clip time and text stay separate
   from the caption position when an excerpt has its own word-level recording. */
const glyph=(name,size=16)=>{
 const paths={
  prev:'M15 6l-6 6 6 6',next:'M9 6l6 6-6 6',find:'M17 17l4 4 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0',
  locate:'M12 2v4m0 12v4M2 12h4m12 0h4 M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M13 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  close:'M6 6l12 12M6 18L18 6',play:'M7 4l12 8-12 8z',list:'M4 6h16M4 12h16M4 18h16'
 };
 return '<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[name]+'"/></svg>'
};
const iconButton=(name,label,id)=>'<button type="button" class="iconBtn" id="'+id+'" aria-label="'+label+'" title="'+label+'">'+glyph(name)+'</button>';
const stamp=t=>clock(t).replace(/^00:/,'');
const startParams=new URLSearchParams(location.search);
let lastSearch=startParams.has('q')?startParams.get('q'):'now we actually have a chance of things working';
let lastExact=startParams.get('exact')==='1', lastVoice='', lastSource='',searchDelay,searchSequence=0;
function startLibrary(){
 const box=$('q');
 box.value=lastSearch;
 $('exact').checked=lastExact;$('speaker').value=lastVoice;
 installVoicePicker();
 installSourcePicker(lastSource);
 box.placeholder='Search quotes, people or companies';
 const wrap=document.createElement('div');wrap.className='queryBox';
 box.before(wrap);wrap.innerHTML=glyph('find',19);wrap.append(box);
 box.oninput=()=>{
  searchSequence++;
  clearTimeout(searchDelay);
  searchDelay=setTimeout(()=>{if(tab===1&&box.isConnected)search()},180)
 };
 box.onkeydown=e=>{if(e.key==='Enter'){clearTimeout(searchDelay);search()}};
 $('source').onchange=$('speaker').onchange=$('exact').onchange=()=>search();
 return search()
}
function hitType(c){
 if(c.kind==='partial')return 'Partial match';
 if(c.kind==='source')return 'Source match';
 if(!norm(lastSearch))return 'Passage';
 if(norm(c.q)===norm(lastSearch))return 'Exact';
 return 'Near match'
}
function hitButton(c,i){
 const src=db[c.v],label=voiceText(c)||src.channel||'YouTube';
 return '<button class="sourceHit" data-hit="'+i+'" aria-controls="reader" title="'+esc(src.title)+'"><span class="sourceMeta"><span>'+esc(label===src.title?src.channel:label)+'</span><time>'+stamp(c.a)+'</time></span><span class="hitTitle">'+esc(src.title)+'</span></button>'
}
function refreshStoredBatchHits(){
 if($('q').value!==lastSearch)return;
 librarySearch(50,selected,undefined,true)
}
async function librarySearch(limit=50,keep=-1,savedPick,preserveSelection=false){
 clearTimeout(searchDelay);
 refreshVoiceButton();
 refreshSourceButton();
 const sequence=++searchSequence;
 lastSearch=$('q').value;lastExact=$('exact').checked;lastVoice=$('speaker').value;lastSource=$('source').value;
 const stored=storedBatchHits(),symbolsOnly=Boolean(lastSearch.trim()&&!personKey(lastSearch));
 const remote=archiveSearchable;
 let matches;
 try{
  matches=savedPick?[savedPick]:stored;
  if(!matches){
   const found=symbolsOnly?[]:searchArchive(lastSearch,{scope:lastVoice,exact:lastExact,limit:limit+1,source:lastSource},true);
   matches=remote&&!symbolsOnly?await found:found
  }
 }catch(e){
  if(sequence===searchSequence){if(remote&&!archiveSearchable)return librarySearch(limit,keep,savedPick,preserveSelection);else toast(e.message)}
  return
 }
 if(sequence!==searchSequence)return;
 const results=$('results'),reader=$('reader'),panel=$('panel');
 const current=preserveSelection&&$('hitList')?hits[selected]:null;
 const retained=current&&stored?stored.findIndex(c=>c.track===current.track&&c.v===current.v&&c.a===current.a&&c.b===current.b&&c.q===current.q):-1;
 if(retained<0){
  reader.readerResize?.disconnect();
  document.body.classList.remove('showReview','chooseHit')
 }
 hits=matches;
 const more=!stored&&hits.length>limit;if(more)hits.pop();
 const count=hits.length,anyExact=hits.some(h=>hitType(h)==='Exact');
 const noun=hits.length&&hits.every(h=>h.kind==='source')?'video':lastSearch.trim()?(anyExact||hits.some(h=>h.kind==='partial'||h.kind==='source')?'result':'near match'):'passage';
 const summary=(more?'Top ':'')+count+' '+noun+(count===1?'':noun==='near match'?'es':'s');
 $('modeHint').textContent=lastExact?'Exact words in order': 'Fuzzy search';
 document.body.classList.toggle('noResults',!count);
 if(!count){
  reviewSequence++;
  results.replaceChildren();panel.replaceChildren();
  syncBatchSearch(stored);
  refreshCutTarget();
  reader.innerHTML='<div class="notFound"><h2>'+(lastExact?'No exact matches':'No results')+'</h2><p></p><div class="row"></div></div>';
  if(symbolsOnly){
   reader.querySelector('h2').textContent='No searchable words';
   reader.querySelector('p').textContent='Enter letters or numbers to search, or clear the query to browse.';
   return
  }
  if(archiveFault){reader.querySelector('h2').textContent='Archive partially loaded';reader.querySelector('p').textContent='Retry the missing transcripts before ruling out this phrase.';return}if(!archiveReady&&!archiveFault){
   reader.querySelector('h2').textContent='Searching the full archive…';
   reader.querySelector('p').textContent='The rest of the transcripts are loading. Results will appear here automatically.';
   return
  }
  reader.querySelector('p').textContent=lastExact?'Try nearby words and spelling variations, or shorten your phrase.':'Try a shorter phrase or search all voices and sources.';
  if(lastExact){let b=document.createElement('button');b.textContent='Show near matches';b.className='primary';b.onclick=()=>{$('exact').checked=false;search()};reader.querySelector('.row').append(b)}
  if(lastSource||lastVoice){let b=document.createElement('button');b.textContent='Clear filters';b.onclick=()=>{$('source').value=$('speaker').value='';search()};reader.querySelector('.row').append(b)}
  return
 }
 const prevScroll=keep>=0?$('hitList')?.scrollTop:0;
 results.innerHTML='<div class="resultNav"><button id="toggleResults" aria-expanded="false" aria-controls="hitList">'+glyph('list')+'<span></span></button><span id="position"></span>'+iconButton('prev','Previous result','previousHit')+iconButton('next','Next result','nextHit')+'</div><div id="hitList" aria-label="Matching interviews">'+hits.map(hitButton).join('')+(more?'<button id="moreHits">Show more</button>':'')+'</div>';
 $('toggleResults').querySelector('span').textContent=summary;
 $('toggleResults').onclick=()=>$('toggleResults').setAttribute('aria-expanded',document.body.classList.toggle('chooseHit'));
 $('hitList').onclick=e=>{const btn=e.target.closest('[data-hit]');if(btn)openHit(Number(btn.dataset.hit))};
 $('previousHit').onclick=()=>openHit(selected-1);
 $('nextHit').onclick=()=>{if(selected+1===hits.length&&more)librarySearch(limit+50,selected+1);else openHit(selected+1)};
 if(more)$('moreHits').onclick=()=>librarySearch(limit+50,selected);
 if(prevScroll)$('hitList').scrollTop=prevScroll;
 if(retained>=0)openHit(retained,false);
 else openHit(keep<0?0:Math.min(keep,count-1));
 syncBatchSearch(stored,savedPick)
}
function openHit(i,render=true){
 if(!hits[i])return;
 if(render)document.body.classList.remove('chooseHit');
 $('toggleResults').setAttribute('aria-expanded',String(document.body.classList.contains('chooseHit')));
 $('previousHit').disabled=!i;$('nextHit').disabled=i===hits.length-1&&!$('moreHits');
 $('position').textContent=(i+1)+' / '+hits.length;
 const list=$('hitList'),button=list.querySelector('[data-hit="'+i+'"]');
 list.querySelector('[aria-current]')?.removeAttribute('aria-current');
 button.setAttribute('aria-current','true');
 if(button.offsetTop<list.scrollTop||button.offsetTop+button.offsetHeight>list.scrollTop+list.clientHeight)
  list.scrollTop=button.offsetTop-list.clientHeight*.35;
 if(render)show(hits[i],i);else selected=i
}
// A clip's word index is relative to its media. Find the corresponding wording
// closest to the source time, even if the same quote is repeated in the intro.
function inTranscript(c,rec){
 if(hasSelectionRange(c,rec,trackWords(rec).words))return [c.from,c.to,true];
 const phrase=norm(c.q);
 let pos=-1,bestTime=Infinity,nearest=-1;
 if(phrase)while((pos=rec.text.indexOf(' '+phrase+' ',pos+1))!==-1){
  const distance=Math.abs(rec.rows[atOffset(rec,pos)][0]/1000-c.a);
  if(distance<bestTime){nearest=pos;bestTime=distance}
 }
 if(nearest>=0&&bestTime<30){
  const h=locate(rec,nearest,phrase,c.beat);
  return [h.from,h.to,true]
 }
 const [,first,last]=selectionFor({...c,track:rec.id,from:null,to:null});
 return [first,last,false]
}
function readerSource(c){
 const original=lookup.get(c.v),alt=lookup.get(c.v+'-alt');
 if(!original)return lookup.get(c.track);
 if(c.track===alt?.id&&alt)return alt;
 if(alt&&original.rows.at(-1)[0]/1000+20<c.a)return alt;
 if(alt&&c.track!==original.id&&!inTranscript(c,original)[2]&&inTranscript(c,alt)[2])return alt;
 return original
}
function paragraphs(rec){
 const {words}=trackWords(rec);
 let start=0,parts=[];
 for(let i=0;i<words.length;i++){
  const w=words[i],next=words[i+1],len=i-start+1;
  if(!next||w.n!==next.n||w.basis!==next.basis||next.w==='>>'||next.a-w.b>3||len>=72||(len>=28&&/[.!?…]["’”']?$/.test(w.w))||(len>=48&&/[,;:]$/.test(w.w))){
   parts.push({start,end:i,time:words[start].a,name:words[start].n,basis:words[start].basis});start=i+1
  }
 }
 return parts
}
function displayReader(c,idx,choose){
 const host=$('reader'),rec=readerSource(c),{words}=trackWords(rec);
 if(host.readerResize)host.readerResize.disconnect();
 const parts=paragraphs(rec),data=db[c.v],origin=inTranscript(c,rec);
 let cur=origin,found=[],findIndex=-1,needle='',lastItem=c,findTimer;
 host.innerHTML='<div id="readerHeader"><div class="readerTop"><div class="sourceLabel">Full transcript</div><button id="showCurrent" title="Jump to highlighted words">'+glyph('locate',15)+'<span>Selection</span></button>'+iconButton('find','Find in this transcript','findToggle')+'</div><h2 id="interviewTitle"></h2><div class="byline"></div><div id="findBar" hidden><input type="search" aria-label="Find in this transcript" id="findText" placeholder="Find in this transcript"><span role="status" id="findInfo"></span>'+iconButton('prev','Previous occurrence','findPrev')+iconButton('next','Next occurrence','findNext')+iconButton('close','Close find','findClose')+'</div></div><div id="conversation" tabindex="0" role="region" aria-labelledby="interviewTitle"></div>';
 $('interviewTitle').textContent=data.title;
 const byline=host.querySelector('.byline'),context=[data.channel,groupMap.has(lastVoice)&&!c.n?'Interview match · check speaker':''].filter(Boolean).join('  ·  ');
 const replacingLine=document.createElement('span');replacingLine.id='replacingLine';
 replacingLine.textContent=swap>=0?'Replacing line '+(swap+1)+'  ·  ':'';
 byline.append(context?context+'  ·  ':'',replacingLine,(origin[2]?hitType(c)+' at ':'Closest caption at ')+stamp(c.a));
 const scroller=$('conversation');
 // Each paragraph is retained, including all text before and after the active range.
 const frag=document.createDocumentFragment();
 for(const [partIndex,part] of parts.entries()){
  const row=document.createElement('div');row.className='turn';
  const time=document.createElement('a');time.className='turnTime';time.target='_blank';time.rel='noopener';time.href=url(c.v,part.time);time.textContent=stamp(part.time);time.title='Open source at '+time.textContent;
  const p=document.createElement('p');p.dataset.first=part.start;
  part.text=words.slice(part.start,part.end+1).map(w=>w.w).join(' ');
  p.textContent=part.text;part.p=p;part.row=row;
  if(part.name&&(part.name!==parts[partIndex-1]?.name||part.basis!==parts[partIndex-1]?.basis)){const name=document.createElement('strong');name.textContent=voiceText({n:part.name,basis:part.basis});name.title=voiceProvenance({n:part.name,basis:part.basis});row.append(name)}
  if(!part.name&&parts[partIndex-1]?.name){
   const marker=document.createElement('strong');marker.className='unassignedTurn';marker.textContent='Speaker unverified';row.append(marker)
  }
  row.append(time,p);frag.append(row)
 }
 scroller.append(frag);
 let marked=[];
 function paint(){
  for(const part of marked){part.p.textContent=part.text;part.row.classList.remove('reading')}
  marked=[];
  const spans=[{a:cur[0],b:cur[1],kind:'selection'}];
  if(findIndex>=0)spans.push({a:found[findIndex].from,b:found[findIndex].to,kind:'occurrence'});
  for(const part of parts){
   if(!spans.some(x=>x.b>=part.start&&x.a<=part.end))continue;
   part.p.replaceChildren();marked.push(part);
   const wrds=words.slice(part.start,part.end+1);
   let last=null,node;
   wrds.forEach((w,i)=>{
    const id=part.start+i,kind=spans.filter(x=>x.a<=id&&x.b>=id).map(x=>x.kind).join(' ');
    if(kind!==last){
     if(i)part.p.append(' ');
     node=kind?document.createElement('mark'):document.createTextNode('');
     if(kind){node.className=kind;if(kind.includes('selection'))part.row.classList.add('reading')}
     part.p.append(node);last=kind
    }else node.textContent+=' ';
    node.textContent+=w.w
   })
  }
 }
 function center(selector='mark.selection'){
  const mark=scroller.querySelector(selector);if(!mark)return;
  const box=mark.getBoundingClientRect(),container=scroller.getBoundingClientRect();
  scroller.scrollTop+=box.top-container.top+Math.min(box.height,container.height*.4)/2-container.height*.46;
 }
 function reveal(){
  const m=scroller.querySelector('mark.selection');if(!m)return;
  const box=m.getBoundingClientRect(),container=scroller.getBoundingClientRect();
  if(box.bottom>container.bottom-10||box.top<container.top+10)center()
 }
 function gotoOccurrence(i){
  if(!found.length)return;
  findIndex=(i+found.length)%found.length;
  $('findInfo').textContent=(findIndex+1)+' / '+found.length;
  paint();center('mark.occurrence')
 }
 function findHere(){
  if(!host.contains(scroller))return;
  needle=norm($('findText').value);found=[];findIndex=-1;
  if(needle){
   let pos=-1;
   while((pos=rec.text.indexOf(' '+needle+' ',pos+1))!==-1)found.push(locate(rec,pos,needle,needle))
  }
  $('findInfo').textContent=needle?'0 / 0':'';
  $('findPrev').disabled=$('findNext').disabled=!found.length;
  if(!found.length){paint();return}
  let start=found.findIndex(h=>h.from>=cur[0]);gotoOccurrence(start===-1?0:start)
 }
 function hideFind(){
  clearTimeout(findTimer);$('findBar').hidden=true;$('findText').value='';found=[];findIndex=-1;paint();center()
 }
 $('findToggle').onclick=()=>{if(!$('findBar').hidden){hideFind();return}$('findBar').hidden=false;$('findText').focus({preventScroll:true});findHere();reveal()};
 $('findClose').onclick=hideFind;
 $('findText').oninput=()=>{clearTimeout(findTimer);findTimer=setTimeout(findHere,100)};
 $('findText').onkeydown=e=>{if(e.key==='Escape')hideFind();if(e.key==='Enter'){e.preventDefault();if(norm(e.target.value)!==needle)findHere();else gotoOccurrence(findIndex+(e.shiftKey?-1:1))}};
 $('findPrev').onclick=()=>gotoOccurrence(findIndex-1);$('findNext').onclick=()=>gotoOccurrence(findIndex+1);
 $('showCurrent').onclick=()=>{hideFind();scroller.focus({preventScroll:true})};
 function wordIndex(node,offset,isEnd){
  const p=(node.nodeType===1?node:node.parentElement)?.closest('p[data-first]');if(!p||!scroller.contains(p))return null;
  const r=document.createRange();r.setStart(p,0);r.setEnd(node,offset);
  const n=r.toString().length,s=p.textContent;
  const prefix=s.slice(0,n);
  const delta=isEnd?(prefix.trim()?prefix.trim().split(/\s+/).length-1:0):(prefix.match(/\s+/g)||[]).length;
  return +p.dataset.first+delta
 }
 let lastDrag=-Infinity;
 function selectRange(){
  const selection=window.getSelection();if(!selection.rangeCount||selection.isCollapsed)return;
  const r=selection.getRangeAt(0);
  let a=wordIndex(r.startContainer,r.startOffset,false),b=wordIndex(r.endContainer,r.endOffset,true);
  if(a===null||b===null||a>b)return;
  lastDrag=performance.now();selection.removeAllRanges();choose(rec,a,b)
 }
 scroller.addEventListener('mouseup',selectRange);
 scroller.addEventListener('keyup',e=>{if(e.key==='Enter')selectRange()});
 scroller.addEventListener('click',e=>{
  if(performance.now()-lastDrag<160||e.target.closest('a')||!window.getSelection().isCollapsed||e.detail!==1)return;
  const caret=document.caretPositionFromPoint?.(e.clientX,e.clientY);
  const r=caret?null:document.caretRangeFromPoint?.(e.clientX,e.clientY);
  if(!caret&&!r)return;
  const id=wordIndex(caret?caret.offsetNode:r.startContainer,caret?caret.offset:r.startOffset,false);
  if(id==null||!words[id])return;
  if(id<cur[0]-35||id>cur[1]+35)choose(rec,id,id);
  else if(id<cur[0]||id<=cur[1]&&id-cur[0]<cur[1]-id)choose(rec,id,cur[1]);
  else choose(rec,cur[0],id)
 });
 paint();center();
 let prevWidth=scroller.clientWidth,prevHeight=scroller.clientHeight;
 host.readerResize=new ResizeObserver(()=>{
  if(!scroller.isConnected){host.readerResize.disconnect();return}
  if(scroller.clientWidth!==prevWidth||scroller.clientHeight!==prevHeight){
   prevWidth=scroller.clientWidth;prevHeight=scroller.clientHeight;
   center(findIndex>=0?'mark.occurrence':'mark.selection')
  }
 });host.readerResize.observe(scroller);
 return item=>{
  if(lastItem===item)return;
  lastItem=item;cur=inTranscript(item,rec);paint();reveal()
 }
}
