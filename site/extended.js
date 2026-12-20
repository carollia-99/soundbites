// The hot search path reads numeric word IDs and posting lists. Only opened
// interviews get expanded into caption rows, strings and per-word timestamps.
const packedRecords=[],surfacePools=[],loadedText=new Map();
let archiveReady=false,archiveFault=false,archiveSearchable=false,archiveLoading;
function expandedRows(rec){
 if(loadedText.has(rec.v))return loadedText.get(rec.v);
 const rows=[],offsets=[],text=[],{cues,tokens,pool}=rec;
 let offset=0;
 for(let i=0;i<cues.length;i+=3){
  const parts=[];
  for(let j=cues[i+2],end=cues[i+5]??tokens.length;j<end;j++)parts.push(pool.words[tokens[j]]);
  const s=parts.join(' '),part=norm(s);
  rows.push([cues[i],cues[i+1],s]);offsets.push(offset);
  if(part){text.push(part);offset+=part.length+1}
 }
 const obj={rows,offsets,text:' '+text.join(' ')+' '};
 if(loadedText.size>=7)loadedText.delete(loadedText.keys().next().value);
 loadedText.set(rec.v,obj);return obj
}
function cueAt(r,index){
 const list=r.cues;let a=0,b=list.length/3;
 while(a+1<b){const mid=(a+b)>>>1;if(list[mid*3+2]<=index)a=mid;else b=mid}
 return 3*a
}
function packedTime(r,k,end){
 const i=cueAt(r,k),x=r.cues,start=x[i],span=Math.max(1,Math.min(x[i+1],(x[i+3]??Infinity)-start));
 return (start+span*(k-x[i+2]+(end?1:0))/((x[i+5]??r.wordCount??r.tokens.length)-x[i+2]))/1000
}
function surface(r,from,to){
 const out=[];for(let k=from;k<=to;k++)out.push(r.pool.words[r.tokens[k]]);
 return out.join(' ')
}
function packedClip(rec,from,to,beat,kind,brief){
 if(rec.indexOnly)return {v:rec.v,from,to,beat,kind,brief,...identity(rec.v,from,to)};
 const a=+packedTime(rec,from,false).toFixed(3),b=+Math.max(packedTime(rec,to,true),a+.05).toFixed(3);
 const out={v:rec.v,track:rec.id,q:surface(rec,from,to),beat,...identity(rec.v,from,to),t:a,a,b,kind,raw:true};
 if(!brief)Object.assign(out,{from,to,context:surface(rec,Math.max(0,from-16),Math.min(rec.tokens.length-1,to+16))});
 return out
}
function readPart(bytes,part){
 const vocabLength=new DataView(bytes.buffer,bytes.byteOffset).getUint32(0,true);
 const pool={words:JSON.parse(new TextDecoder().decode(bytes.subarray(4,vocabLength+4)))};
 let p=vocabLength+4;
 function next(){
  let n=bytes[p++];if(n<128)return n;
  let val=n&127,shift=7;
  do{n=bytes[p++];val|=(n&127)<<shift;shift+=7}while(n>127);
  return val
 }
 const items=[];
 for(const [v,,,rows,words] of part.docs){
  const cues=new Uint32Array(rows*3),tokens=pool.words.length<=65536?new Uint16Array(words):new Uint32Array(words);
  let t=0,n=0;
  for(let i=0;i<cues.length;i+=3){t+=next();cues[i]=t;cues[i+1]=next();cues[i+2]=n;n+=next()}
  if(n!==words)throw Error('Invalid captions for '+v);
  for(let i=0;i<words;i++)tokens[i]=next();
  const rec={v,id:v,tokens,cues,pool,packed:true,name:'',get rows(){return expandedRows(this).rows},get offsets(){return expandedRows(this).offsets},get text(){return expandedRows(this).text}};
  items.push(rec)
 }
 if(p!==bytes.length)throw Error('Incomplete file '+part.file);
 return {items,pool}
}
function positionalData(records,index){
 const dictionary=new Map(),posts=[[]],coreLength=corpus.reduce((sum,r)=>sum+r.text.split(' ').length,1);
 function add(word){
  let id=dictionary.get(word);
  if(!id){id=dictionary.size+1;dictionary.set(word,id)}
  return id
 }
 const primary=new Uint32Array(coreLength),chars=new Uint32Array(coreLength);
 let size=1;
 for(const r of corpus){
  r.startToken=size;
  for(let p=0,next;(next=r.text.indexOf(' ',p+1))>=0;p=next){
   if(next===p+1)continue;
   primary[size]=add(r.text.slice(p+1,next));chars[size++]=p
  }
  r.lastToken=size-1;size++
 }
 const cutoff=size;
 for(const pool of surfacePools){
  const normalized=new Uint32Array(pool.words.length);
  for(let i=0;i<normalized.length;i++)normalized[i]=add(norm(pool.words[i]));
  pool.normalized=normalized
 }
 for(const r of packedRecords){r.startToken=size;size+=r.wordCount??r.tokens.length;r.lastToken=size-1;size++}
 const blocks=new Uint32Array((size>>>7)+2);
 let cursor=0;
 for(let i=0;i<blocks.length;i++){
  while(cursor+1<records.length&&records[cursor+1].startToken<=i*128)cursor++;
  blocks[i]=cursor
 }
 function recordAt(i){
  if(i<1||i>=size)return null;
  let index=blocks[i>>>7];
  while(index+1<records.length&&i>=records[index+1].startToken)index++;
  return records[index]
 }
 function idAt(i){
  if(i<cutoff)return primary[i]||0;
  const r=recordAt(i);return r&&i<=r.lastToken?r.pool.normalized[r.tokens[i-r.startToken]]:0
 }
 const counts=new Uint32Array(dictionary.size+1),all=new Uint32Array(index?cutoff:size);
 for(let i=1;i<cutoff;i++)counts[primary[i]]++;
 for(const r of index?[]:packedRecords){
  const table=r.pool.normalized,t=r.tokens;
  for(let i=0;i<t.length;i++)counts[table[t[i]]]++
 }
 let offset=0;
 for(let i=1;i<counts.length;i++){
  const start=offset;offset+=counts[i];counts[i]=start;posts[i]=all.subarray(start,offset)
 }
 for(let i=1;i<cutoff;i++)if(primary[i])all[counts[primary[i]]++]=i;
 for(const r of index?[]:packedRecords){
  const table=r.pool.normalized,t=r.tokens,base=r.startToken;
  for(let i=0;i<t.length;i++)all[counts[table[t[i]]]++]=base+i
 }
 if(index)index.install(add,cutoff);
 return {dictionary,posts,recordAt,idAt,chars,size,cutoff}
}
const personMap=new Map(),groupMap=new Map(),sourceText=new Map(),packedVideos=new Set(),missingPackedVideos=new Set();
const personKey=s=>norm(s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'')).replace(/\bbridget mendler\b/g,'bridgit mendler');
const personAliases=new Map([
 ['luana lopes','luana lopes lara'],
 ['premal shah','premal s shah'],
 ['seung yoon','seung yoon lee']
]);
function initDirectory(){
 for(const [name,roles,ids] of archive.people){
  const key=personKey(name),index='@'+key;
  if(!ids.length)continue;
  const item={name,roles,ids:new Set(ids),index};
  personMap.set(key,item);groupMap.set(index,item)
 }
 for(const [company,ids] of archive.firms){
  const key=personKey(company),index='#'+key;
  if(ids.length)groupMap.set(index,{name:company,ids:new Set(ids),index})
 }
 for(const part of archive.parts)for(const [v,title,channel] of part.docs){
  db[v]={title,channel,rows:[['',0,'']]};vids.push(v);packedVideos.add(v)
 }
 for(const v of vids)sourceText.set(v,personKey(db[v].title+' '+db[v].channel));
 const person=personKey(startParams.get('person')||''),co=personKey(startParams.get('company')||'');
 const idx=person?'@'+(personAliases.get(person)||person):co?'#'+co:'';
 if(idx&&groupMap.has(idx)){lastVoice=idx;if(!startParams.has('q'))lastSearch=''}
 else if(person||co)lastSearch=startParams.get('person')||startParams.get('company');
 setupVoices();
 if(startParams.has('v')&&vids.includes(startParams.get('v'))){lastSource=startParams.get('v');if(!startParams.has('q'))lastSearch=''}
}
function filterOptions(){
 let s='<optgroup label="Interviews by person">';
 for(const {name,roles,ids,index} of personMap.values())s+='<option value="'+esc(index)+'">'+esc(name+' · '+roles[0]+' ('+ids.size+')')+'</option>';
 s+='</optgroup>';
 if(lastVoice.startsWith('#'))s+='<option value="'+esc(lastVoice)+'">'+esc(groupMap.get(lastVoice).name)+' · Company</option>';
 return s
}
function inGroup(v,scope){
 return !groupMap.has(scope)||groupMap.get(scope).ids.has(v)
}
function explore(v,query,scope){
 const rec=lookup.get(v);if(!rec)return null;
 if(v==='aONcyzqAUNw')return {...clipFrom(lookup.get('mendler.mp4'),0,8,query),kind:'source'};
 if(rec.packed){
  if(!rec.tokens&&!rec.indexOnly)return null;
  const span=speakerPilot.clips[v]?.find(a=>speakerPilot.names[a[2]]===groupMap.get(scope)?.name||personKey(speakerPilot.names[a[2]])===personKey(query));
  return span?packedClip(rec,span[0],Math.min(span[0]+26,span[1]),query,'source',false):packedClip(rec,0,Math.min(16,(rec.wordCount??rec.tokens.length)-1),query,'source',false)
 }
 const first=speakerPilot.core[v]?.find(a=>speakerPilot.names[a[2]]===groupMap.get(scope)?.name||personKey(speakerPilot.names[a[2]])===personKey(query));
 if(first){
  const {words,starts}=trackWords(rec),l=starts[first[0]],h=(starts[first[1]+1]??words.length)-1;
  return {...clipFrom(rec,l,Math.min(h,l+26),query),kind:'source'}
 }
 let passage=rec.rows[0],q=passage[2];
 return {v,n:passage[3]||'',basis:passage[4],q,beat:query,t:passage[0]/1000,a:passage[0]/1000,b:(passage[0]+passage[1])/1000,track:v,raw:true,kind:'source'}
}
function browseMatches(q,scope,source,limit,metadata=false,browseScope=scope,available){
 const clean=personKey(q),person=personMap.get(clean),firm=groupMap.get('#'+clean),group=groupMap.get(scope);
 let list=person?.ids||firm?.ids||group?.ids||vids;
 if(!group&&scope&&scope!=='?')return [];
 const found=[];
 for(const v of list){
  if(available&&!available(v))continue;
  if(!inGroup(v,scope)||!inSource(v,source)||(metadata&&clean&&!person&&!firm&&!sourceText.get(v)?.includes(clean)))continue;
  const c=explore(v,q,browseScope);if(c&&(scope!=='?'||!c.n))found.push(c);
  if(found.length>=limit)break
 }
 return found
}
function loadProgress(n,total,failed=false){
 const message=failed?'Some transcripts failed to load. Retry':archiveReady?vids.length.toLocaleString()+' videos':n===total?'Preparing search…':'Loading search index…';
 $('stats').textContent=message;
 $('archiveState').textContent=archiveReady?'':failed?message:'Core library results only · Full '+vids.length.toLocaleString()+'-video archive loading · '+message;
 $('archiveState').hidden=archiveReady;
 if(failed){$('archiveState').classList.add('action');$('archiveState').onclick=()=>location.reload()}
}
let indexWorker,requestId=0;
const requests=new Map(),openTranscripts=new Map();
function archiveRequest(type,data,{onProgress,signal}={}){
 return new Promise((resolve,reject)=>{
  if(signal?.aborted)throw new DOMException('Stopped','AbortError');
  if(!indexWorker)throw Error('The archive is unavailable. Reload to retry.');
  const id=++requestId;
  const abort=()=>{
   indexWorker?.postMessage({type:'abort',id});
   finish(reject,new DOMException('Stopped','AbortError'))
  };
  const finish=(callback,value)=>{
   signal?.removeEventListener('abort',abort);requests.delete(id);callback(value)
  };
  requests.set(id,{onProgress,resolve:value=>finish(resolve,value),reject:error=>finish(reject,error)});
  signal?.addEventListener('abort',abort,{once:true});
  try{indexWorker.postMessage({id,type,data})}catch(e){finish(reject,e)}
 })
}
function searchArchive(q,options,browse=false,browseScope=options.scope){
 if(archiveSearchable)return archiveRequest('search',{q,options,browse,browseScope});
 return browse?match(q,options.scope,options.exact,options.limit,options.source,browseScope):quoteSearch(q,options)
}
function getTranscript(v){
 const cached=openTranscripts.get(v);
 if(cached)return cached;
 return archiveRequest('transcript',v).then(result=>{
  if(!result)throw Error('Transcript not available');
  return {v,id:v,packed:true,name:'',...result}
 })
}
function rememberTranscript(rec){
 const v=rec.v;
 openTranscripts.delete(v);openTranscripts.set(v,rec);lookup.set(v,rec);
 if(openTranscripts.size>7){
  const oldest=openTranscripts.keys().next().value;
  openTranscripts.delete(oldest);lookup.delete(oldest);wordCache.delete(oldest)
 }
}
async function loadArchive(){
 const total=archive.parts.length;
 loadProgress(0,total);
 indexWorker=new Worker('index-worker.js');
 indexWorker.onmessage=({data:{id,result,error,progress}})=>{
  const request=requests.get(id);
  if(error)request?.reject(Error(error));
  else if(progress)request?.onProgress?.(...progress);
  else request?.resolve(result)
 };
 const unavailable=()=>{
  indexWorker?.terminate();indexWorker=null;
  for(const request of requests.values())request.reject(Error('The archive worker stopped.'));
  archiveSearchable=archiveReady=false;archiveFault=true;loadProgress(0,total,true)
 };
 indexWorker.onerror=indexWorker.onmessageerror=unavailable;
 try{
  const result=await archiveRequest('init',{
   parts:archive.parts,speakerPilot,corpus,vids,
   sources:vids.map(v=>[v,db[v].channel]),personMap,groupMap,sourceText,pool,assets
  },{onProgress:loadProgress});
  archiveFault=result.fault;
  archiveReady=!archiveFault;
  const missing=new Set(result.missing);
  for(const part of archive.parts)if(missing.has(part.file)){
   for(const [v] of part.docs)missingPackedVideos.add(v)
  }
  archiveSearchable=true
 }catch(e){unavailable();throw e}
 loadProgress(total,total,archiveFault);
 if(tab===1&&batchActive){
  if(batchWaitingForTracks)refreshStoredBatchHits()
 }else if(tab===1){
  const playing=document.querySelector('#panel video');
  if(!hits.length||((!playing||playing.paused&&!('loading' in playing.dataset))&&!document.querySelector('#panel iframe')&&selected===0&&!document.body.classList.contains('handEdited')))librarySearch();
  else if(hits.length&&archiveReady){
   const state=$('archiveState');state.hidden=false;state.textContent='All videos are ready. Refresh these results';state.classList.add('action');
   state.onclick=()=>{state.hidden=true;search()};
  }
 }else if(tab===2)renderScriptResults();
 return archiveReady
}
