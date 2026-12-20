// Ranges refer to the exact token positions in the published caption packs, inclusive.
// Deliberately keep a separate interview index. A guest is not necessarily the voice on a line.
const voiceEvidence={
 L:'Name printed in the transcript',S:'Speaker introduces themselves by name',
 Q:'Reply to a host who names the guest',C:'Guest’s company and first-person reply',
 B:'Reply to a question about the guest’s background',W:'Reply to a guest introduction',
 M:'Interview notes and surrounding dialogue',
 P:'Words matched to a named turn in the publisher’s transcript',
 A:'Words matched to a timed, credited transcript',
 T:'Credited presenter and opening of the talk',
 F:'First-person account of the speaker’s company',
 H:'First name and role in the introduction match the guest',
 D:'Reply to an interview question addressed to the featured guest',
 I:'Likely change of speaker after a question to the featured guest',
 R:'Recurring host introduction and show credits',
 E:'First-person account in a clip featuring this speaker'
};
const isInferred=key=>!!key&&!['L','S','P','A'].includes(key);
const voiceText=c=>c.n?(isInferred(c.basis)?'Likely '+c.n:c.n):'';
const voiceProvenance=c=>voiceEvidence[c.basis]||(c.n?'Existing speaker label':'Speaker unverified');
const speakerVids=new Map(),labeledVideos=[],allVoiceVideos=new Set();
function installSpeakerMap({clips,core}){
 Object.assign(speakerPilot,{clips,core});
 labeledVideos.push(...Object.keys(clips));
 for(const [v,spans] of Object.entries({...clips,...core})){
 for(const [,,j] of spans){
  const name=speakerPilot.names[j];
  if(!speakerVids.has(name))speakerVids.set(name,new Set());
  speakerVids.get(name).add(v)
  }
 }
}
function speakerAt(v,a,b=a){
 const ranges=speakerPilot.clips[v];
 if(!ranges)return null;
 let lo=0,hi=ranges.length;
 while(lo<hi){let mid=(lo+hi)>>>1;if(ranges[mid][0]<=a)lo=mid+1;else hi=mid}
 const span=ranges[lo-1];
 return span&&b<=span[1]?span:null
}
function identity(v,a,b){
 const span=speakerAt(v,a,b);
 return span?{n:speakerPilot.names[span[2]],basis:span[3]}:{n:''}
}
function knownIn(v){return allVoiceVideos.has(v)}
function nameMatches(n,filter,basis){
 if(!filter)return true;
 if(filter==='!')return !!n;
 if(filter==='?')return !n;
 if(filter==='=')return !!n&&!isInferred(basis);
 if(filter==='~')return !!n&&isInferred(basis);
 return n===filter
}
function registerCoreVoices(addName){
 for(const rec of corpus){
  const add=n=>{if(!n)return;addName?.(n);if(!speakerVids.has(n))speakerVids.set(n,new Set());speakerVids.get(n).add(rec.v)};
  if(rec.name)add(rec.name);else for(const row of rec.rows)if(row[3])add(row[3])
 }
}
function setupVoices(){
 for(const s of speakerPilot.names)names.add(s);
 registerCoreVoices(n=>names.add(n));
 for(const ids of speakerVids.values())for(const id of ids)allVoiceVideos.add(id);
 const arg=startParams.get('speaker');
 if(arg){
  const key=personKey(arg),alias=personAliases.get(key),find=k=>[...names].find(n=>personKey(n)===k);
  const name=find(key)||(alias&&find(alias))||({'named':'!','direct':'=','inferred':'~','unknown':'?'})[arg];
  if(name){lastVoice=name;if(!startParams.has('q'))lastSearch=''}
 }
}
function browseVoices(scope,source,limit,available){
 const list=[],more=[],seen=new Set();
 const store=c=>{if(!nameMatches(c.n,scope,c.basis))return;
  if(seen.has(c.v)){if(more.length<limit)more.push(c)}else{list.push(c);seen.add(c.v)}};
 const ids=speakerVids.get(scope)||((scope==='?')?vids:labeledVideos);
 for(const v of ids){
  if((available&&!available(v))||!inSource(v,source))continue;
  const r=lookup.get(v);if(!r?.packed||!r.tokens&&!r.indexOnly)continue;
  const wordCount=r.wordCount??r.tokens.length;
  const spans=speakerPilot.clips[v]||[];
  if(scope==='?'){
   let l=0;
   for(const [a,b] of spans){if(a-l>=6)break;l=b+1}
   if(l<wordCount)store(packedClip(r,l,Math.min(l+23,wordCount-1),'','passage',false))
  }else{
   let hit=false;
   for(const [l,h,k,basis] of spans){
    if(!nameMatches(speakerPilot.names[k],scope,basis))continue;
    if(hit&&more.length>=limit)break;
    store(packedClip(r,l,Math.min(h,l+32),'','passage',false));hit=true
   }
  }
  if(list.length>=limit)return list
 }
 // Use labeled primary transcripts and individually labeled excerpts, never the channel name.
 for(const r of corpus){
  if(!inSource(r.v,source)||r.id.endsWith('-alt')&&seen.has(r.v))continue;
  if(scope!=='!'&&scope!=='?'&&scope!=='='&&scope!=='~'&&!speakerVids.get(scope)?.has(r.v))continue;
  if(r.name&&!nameMatches(r.name,scope))continue;
  for(let j=0;j<r.rows.length;j++){
   const n=r.name||r.rows[j][3]||'';if(!nameMatches(n,scope,r.rows[j][4]))continue;
   const {words,starts}=trackWords(r);let a=starts[j],b=a;
   if(!words[a])continue;
   while(b+1<words.length&&b-a<31&&(r.name||words[b+1].n||'')===n&&words[b+1].span===words[a].span)b++;
   store({...clipFrom(r,a,b,''),kind:'passage'});break
  }
  if(list.length>=limit)break
 }
 return list.concat(more).slice(0,limit)
}
function focusVoice(n){
 const select=$('speaker');if(!select)return;
 select.value=n;
 if(personKey($('q').value)===personKey(n))$('q').value='';
 search()
}
const voiceModes=[['','All voices'],['!','All labeled passages'],['=','Direct labels only'],['~','Likely speakers only'],['?','Unverified speaker']];
function filterTitle(value){
 const filter=voiceModes.find(m=>m[0]===value);if(filter)return filter[1];
 const group=groupMap.get(value);
 return group?'With '+group.name:value
}
function refreshVoiceButton(){
 const btn=$('chooseVoice'),sel=$('speaker');if(!btn||!sel)return;
 const txt=filterTitle(sel.value);
 btn.querySelector('span').textContent=txt;btn.title=txt;btn.classList.toggle('chosen',!!sel.value);
 btn.setAttribute('aria-label','Filter by speaker, '+txt)
}
function installVoicePicker(){
 const select=$('speaker');if(!select||$('chooseVoice'))return;
 select.insertAdjacentHTML('afterend','<button id="chooseVoice" type="button" aria-haspopup="dialog"><span></span><svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>');
 select.hidden=true;
 $('chooseVoice').onclick=()=>openVoicePicker(select);
 refreshVoiceButton();
}
function openVoicePicker(sel){
 const d=document.createElement('dialog');d.id='voicePicker';
 d.setAttribute('aria-labelledby','voiceTitle');
 d.innerHTML='<div class="voiceHead"><h2 id="voiceTitle">Filter by speaker</h2><button type="button" id="dismissVoice" aria-label="Close speaker filter">×</button></div><input id="findVoice" type="search" placeholder="Search names and companies" aria-label="Search names and companies" autocomplete="off"><div id="voiceResults"></div><p>Direct labels use transcript credits, self-introductions or clip credits. Likely labels use interview context. Full interviews include other voices.</p>';
 document.body.appendChild(d);
 const field=$('findVoice'),rows=$('voiceResults'),current=sel.value;
 const options=[...names].filter(n=>n&&n!=='Title card').sort((a,b)=>a.localeCompare(b)).map(n=>({n,k:n,needle:personKey(n+' '+(personMap.get(personKey(n))?.roles.join(' ')||'')),note:(speakerVids.get(n)?.size||'')+(speakerVids.has(n)?(speakerVids.get(n).size===1?' video':' videos'):'')})),
 groups=[...personMap.values()].map(g=>({n:g.name,k:g.index,needle:personKey(g.name+' '+g.roles.join(' ')),note:g.ids.size+(g.ids.size===1?' video':' videos')}));
 const company=[...groupMap.values()].filter(g=>g.index.startsWith('#')).map(g=>({n:g.name,k:g.index,needle:personKey(g.name),note:g.ids.size+(g.ids.size===1?' video':' videos')}));
 const show=()=>{
  const term=personKey(field.value),matches=items=>items.filter(x=>term.split(' ').every(w=>x.needle.includes(w))).sort((a,b)=>Number(personKey(b.n).startsWith(term))-Number(personKey(a.n).startsWith(term)));
  rows.replaceChildren();let count=0;
  const add=(name,items)=>{
   if(!items.length)return;
   const group=document.createElement('section'),label=document.createElement('h3');label.textContent=name;group.append(label);rows.append(group);
   const draw=(from=0)=>{
    for(const x of items.slice(from,from+60)){
     const b=document.createElement('button');b.type='button';b.dataset.scope=x.k;b.setAttribute('aria-pressed',String(x.k===current));
     const text=document.createElement('span');text.textContent=x.n;const small=document.createElement('small');small.textContent=x.k===current?'Selected':x.note||'';
     b.append(text,small);group.append(b);count++;
     b.onclick=()=>{
      if(!Array.from(sel.options).some(o=>o.value===x.k))sel.add(new Option(x.n,x.k));
      sel.value=x.k;d.close();refreshVoiceButton();
      if(tab===1&&x.k&&personKey($('q').value)===personKey(x.n))$('q').value='';
      sel.dispatchEvent(new Event('change',{bubbles:true}))
     }
    }
    if(from+60<items.length){const more=document.createElement('button');more.textContent='Show more';more.onclick=()=>{more.remove();draw(from+60)};group.append(more)}
   };draw()
  };
  if(!term)add('Passages',voiceModes.map(([k,n])=>({n,k})));
  add('Spoken by',matches(options));add('Full interviews with',matches(groups));
  if(term)add('Company interviews',matches(company));
  if(!count){const msg=document.createElement('p');msg.textContent='No match. Try a first name or a company.';rows.append(msg)}
  rows.scrollTop=0
 };
 field.oninput=show;d.onclose=()=>{d.remove();$('chooseVoice')?.focus()};
 d.onclick=e=>{if(e.target===d){const b=d.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)d.close()}};
 $('dismissVoice').onclick=()=>d.close();
 d.onkeydown=e=>{
  const els=[...rows.querySelectorAll('button')],idx=els.indexOf(document.activeElement);
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();(els[idx+(e.key==='ArrowDown'?1:-1)]||field).focus()}
  if(e.key==='Enter'&&e.target===field&&field.value.trim()){e.preventDefault();els[0]?.click()}
 };
 show();d.showModal();field.focus()
}

const sourceModes=[['','All sources'],['a16z','a16z channels + speedrun']];
function selectSource(select,v){
 if(select.options.length>sourceModes.length)select.remove(sourceModes.length);
 if(packedVideos.has(v)||vids.includes(v))select.add(new Option(db[v].title,v));
 select.value=v
}
function refreshSourceButton(){
 const sel=$('source'),btn=$('chooseSource');
 const txt=sel.selectedOptions[0].text;
 if(!sel.value&&sel.options.length>sourceModes.length)sel.remove(sourceModes.length);
 btn.querySelector('span').textContent=txt;btn.title=txt;btn.classList.toggle('chosen',!!sel.value);
 btn.setAttribute('aria-label','Filter by source, '+txt)
}
function installSourcePicker(value){
 const select=$('source');
 for(const [v,title] of sourceModes)select.add(new Option(title,v));
 selectSource(select,value);
 select.insertAdjacentHTML('afterend','<button id="chooseSource" type="button" aria-haspopup="dialog"><span></span><svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>');
 $('chooseSource').onclick=()=>openSourcePicker(select);
 refreshSourceButton()
}
function openSourcePicker(select){
 const d=document.createElement('dialog');d.id='sourcePicker';d.setAttribute('aria-labelledby','sourceTitle');
 d.innerHTML='<div class="voiceHead"><h2 id="sourceTitle">Filter by source</h2><button type="button" id="dismissSource" aria-label="Close source filter">×</button></div><input id="findSource" type="search" placeholder="Search titles and channels" aria-label="Search titles and channels" autocomplete="off"><div id="sourceResults"></div>';
 document.body.append(d);
 const field=$('findSource'),rows=$('sourceResults'),current=select.value;
 let matches=[],page=0;
 const draw=()=>{
  rows.replaceChildren();
  const items=[...(!page&&!field.value.trim()?sourceModes:[]),...matches.slice(page*78,(page+1)*78).map(v=>[v,db[v].title])];
  for(const [v,title] of items){
   const b=document.createElement('button');b.type='button';b.setAttribute('aria-pressed',String(v===current));
   const name=document.createElement('span'),note=document.createElement('small');
   name.textContent=title;note.textContent=v===current?'Selected':db[v]?.channel||'';b.append(name,note);
   b.onclick=()=>{
    selectSource(select,v);d.close();select.dispatchEvent(new Event('change',{bubbles:true}))
   };
   rows.append(b)
  }
  if(!items.length){const empty=document.createElement('p');empty.textContent='No sources match. Try another title or channel.';rows.append(empty)}
  for(const [step,label] of [[-1,'Previous sources'],[1,'More sources']]){
   if(page+step<0||(page+step)*78>=matches.length)continue;
   const b=document.createElement('button');b.type='button';b.textContent=label;
   b.onclick=()=>{page+=step;draw();rows.querySelector('button')?.focus()};rows.append(b)
  }
  rows.scrollTop=0
 };
 const filter=()=>{
  const words=personKey(field.value).split(' ');
  matches=vids.filter(v=>words.every(w=>sourceText.get(v).includes(w)||v.toLowerCase().includes(w)));page=0;draw()
 };
 field.oninput=filter;d.onclose=()=>{d.remove();$('chooseSource')?.focus()};
 d.onclick=e=>{if(e.target===d){const b=d.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)d.close()}};
 $('dismissSource').onclick=()=>d.close();
 d.onkeydown=e=>{
  const els=[...rows.querySelectorAll('button')],idx=els.indexOf(document.activeElement);
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();(els[idx+(e.key==='ArrowDown'?1:-1)]||field).focus()}
  if(e.key==='Enter'&&e.target===field&&field.value.trim()){e.preventDefault();els[0]?.click()}
 };
 filter();d.showModal();field.focus()
}
