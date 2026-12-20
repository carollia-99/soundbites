importScripts('speakers.js','quote-index.js','extended.js','search-data.js');

let speakerPilot,corpus,vids,db,pool,assets;
const lookup=new Map(),batches=new Map();
const partForVideo=new Map(),captionPacks=new Map();
const missingPacks=new Set(),unavailableCaption=Symbol();
let initialization;
const localParts=(async()=>{try{return await caches.open('soundbites-caption-index-v1')}catch{return null}})();

async function fetchPack(part){
 for(let attempt=0;attempt<3;attempt++){
  try{
   const cache=await localParts;
   const path='./transcripts/'+part.file+'.bin';
   const stored=cache&&!attempt?await cache.match(path).catch(()=>null):null;
   const response=stored||await fetch(path,{cache:attempt?'reload':'default'});
   if(!response.ok)throw Error('HTTP '+response.status);
   let bytes=new Uint8Array(await response.arrayBuffer());
   if(!stored&&cache&&bytes.length===part.bytes)cache.put(path,new Response(bytes)).catch(()=>{});
   if(bytes[0]===31&&bytes[1]===139){
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes=new Uint8Array(await new Response(stream).arrayBuffer())
   }
   return readPart(bytes,part)
  }catch(e){
   if(attempt===2)throw e;
   await new Promise(r=>setTimeout(r,500*(attempt+1)))
  }
 }
}

function getPack(v){
 const part=partForVideo.get(v);
 if(!part)return Promise.resolve();
 let pack=captionPacks.get(part.file);
 captionPacks.delete(part.file);
 if(!pack)pack=fetchPack(part).then(({items})=>new Map(items.map(rec=>[rec.v,rec]))).catch(e=>{
  if(captionPacks.get(part.file)===pack)captionPacks.delete(part.file);
  throw e
 });
 captionPacks.set(part.file,pack);
 if(captionPacks.size>12)captionPacks.delete(captionPacks.keys().next().value);
 return pack
}

async function materialize(c,failed){
 if(!('brief' in c))return c;
 const rec=await loadCaption(c.v,failed);
 if(!rec)throw unavailableCaption;
 return packedClip(rec,c.from,c.to,c.beat,c.kind,c.brief)
}

function omitPack(part){
 missingPacks.add(part.file);
 for(const [v] of part.docs){lookup.delete(v);partForVideo.delete(v)}
}

async function loadCaption(v,failed){
 const part=partForVideo.get(v);
 if(!part||failed?.has(part.file))return null;
 try{return (await getPack(v)).get(v)}
 catch{failed?.add(part.file);return null}
}

function requireAvailableCaptions(complete,failed){
 if(complete&&(missingPacks.size||failed.size))throw Error('Some transcripts could not load. Reload before running a complete batch.')
}

async function searchInWorker({q,options,browse,browseScope},complete=false,failed=new Set()){
 const request={
  available:v=>lookup.has(v)&&!failed.has(partForVideo.get(v)?.file),
  materialize:c=>materialize(c,failed),
  prefetch:v=>getPack(v).catch(()=>{})
 };
 while(true){
  requireAvailableCaptions(complete,failed);
  try{
   if(!browse)return await quoteSearch(q,options,request);
   const clips=await match(q,options.scope,options.exact,options.limit,options.source,browseScope,request);
   const result=[];
   for(let i=0;i<clips.length;i+=8){
    const group=await Promise.all(clips.slice(i,i+8).map(c=>request.materialize(c).catch(e=>{
     if(e!==unavailableCaption)throw e;
     return null
    })));
    if(group.includes(null))throw unavailableCaption;
    result.push(...group)
   }
   return result
  }catch(e){if(e!==unavailableCaption)throw e}
 }
}

async function initialize(data,progress){
 ({speakerPilot,corpus,vids,pool,assets}=data);
 db=Object.fromEntries(data.sources.map(([v,channel])=>[v,{channel}]));
 for(const [map,entries] of [[personMap,data.personMap],[groupMap,data.groupMap],[sourceText,data.sourceText]]){
  for(const [k,v] of entries)map.set(k,v)
 }
 installSpeakerMap(speakerPilot);
 for(const rec of corpus)lookup.set(rec.id,rec);
 registerCoreVoices();
 for(const part of data.parts){
  for(const [v,,,,wordCount] of part.docs){
   if(lookup.has(v))throw Error('Duplicate transcript '+v);
   const rec={v,id:v,packed:true,indexOnly:true,wordCount};
   lookup.set(v,rec);packedRecords.push(rec);partForVideo.set(v,part)
  }
 }
 const index=await loadSearchData(data.parts,progress);
 const missing=index.missing;
 for(const part of data.parts)if(missing.includes(part.file))omitPack(part);
 quoteEngine=buildQuoteIndex(index);
 return {fault:missing.length>0,missing}
}

async function searchManyInWorker({queries,options,complete},progress,job){
 const rows=[],failed=new Set();
 let t=performance.now();
 requireAvailableCaptions(complete,failed);
 for(const line of queries){
  if(job.aborted)return;
  const query=line.trim();
  const matches=await searchInWorker({q:query,options},complete,failed);
  rows.push({line:rows.length+1,query,matches,pick:null});
  if(performance.now()-t>25){
   progress(rows.length,queries.length);
   await new Promise(r=>setTimeout(r,0));t=performance.now()
  }
 }
 if(!job.aborted){requireAvailableCaptions(complete,failed);progress(rows.length,queries.length);return rows}
}

self.onmessage=async ({data:{id,type,data}})=>{
 if(type==='abort'){
  const job=batches.get(id);if(job)job.aborted=true;
  return
 }
 const progress=(...progress)=>postMessage({id,progress});
 const job={aborted:false};
 if(type==='searchMany')batches.set(id,job);
 try{
  if(type==='init')initialization=initialize(data,progress);
  if(!initialization)throw Error('Archive not initialized');
  const status=await initialization;
  let result;
  if(type==='init')result=status;
  else if(type==='search')result=await searchInWorker(data);
  else if(type==='transcript'){
   const rec=await loadCaption(data);
   result=rec?.packed?{...expandedRows(rec),cues:rec.cues,wordCount:rec.tokens.length}:null
  }else if(type==='searchMany'){
   result=await searchManyInWorker(data,progress,job)
  }
  if(!job.aborted)postMessage({id,result})
 }catch(e){postMessage({id,error:e.message})}
 finally{batches.delete(id)}
};
