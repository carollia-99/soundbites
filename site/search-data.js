// Postings use archive-relative token offsets, including one gap per video.
function searchReader(bytes,offset=0){
 return {
  next(){
   let value=0,shift=0;
   while(offset<bytes.length&&shift<35){
    const byte=bytes[offset++];value|=(byte&127)<<shift;
    if(byte<128)return value;
    shift+=7
   }
   throw Error('Incomplete search index')
  },
  get offset(){return offset}
 }
}
async function fetchSearchBytes(name,cache='default'){
 const response=await fetch('./search/'+name+'.bin',{cache});
 if(!response.ok)throw Error('HTTP '+response.status+' loading '+name);
 return decompressSearch(response.body)
}
async function decompressSearch(body){
 const stream=body.pipeThrough(new DecompressionStream('gzip'));
 return new Uint8Array(await new Response(stream).arrayBuffer())
}
function decodePositions(reader,count,start){
 const positions=new Uint32Array(count);
 for(let i=0;i<count;i++){start+=reader.next();positions[i]=start}
 return positions
}
async function loadSearchData(parts,progress){
 const text=new TextDecoder();
 const readCatalog=async cache=>JSON.parse(text.decode(await fetchSearchBytes('catalog',cache)));
 let catalog;
 for(const cache of ['default','reload']){
  let candidate;
  try{candidate=await readCatalog(cache)}catch(e){if(!catalog)throw e;break}
  if(candidate.parts.length>parts.length||!candidate.parts.every((key,i)=>parts[i].file===key))continue;
  if(!catalog||candidate.parts.length>=catalog.parts.length)catalog=candidate;
  if(parts.slice(catalog.parts.length).every(part=>part.search))break
 }
 if(!catalog)throw Error('Search index does not match the caption manifest');
 let offset=0,total=0;
 const remaining=parts.slice(catalog.parts.length),deltas=[],missing=[];
 const span=part=>part.docs.reduce((n,doc)=>n+doc[4]+1,0);
 for(let i=0;i<catalog.parts.length;i++)offset+=span(parts[i]);
 for(const part of remaining){
  try{
   if(!part.search)throw Error('Missing search data');
   const bytes=await decompressSearch(new Blob([Uint8Array.from(atob(part.search),c=>c.charCodeAt(0))]).stream());
   const end=4+new DataView(bytes.buffer).getUint32(0,true);
   const entries=JSON.parse(text.decode(bytes.subarray(4,end))),reader=searchReader(bytes,end);
   const delta=entries.map(([word,count])=>[word,decodePositions(reader,count,offset)]);
   if(reader.offset!==bytes.length)throw Error('Unexpected search index data')
   deltas.push(delta)
  }catch{missing.push(part.file)}
  offset+=span(part);
  progress(catalog.parts.length+(++total),parts.length)
 }
 progress(parts.length,parts.length);
 const entries=[],shards=new Map();
 let cutoff;
 function install(add,start){
  cutoff=start;
  for(const [word,count,shard,offset,length] of catalog.terms){
   entries[add(word)]={base:{count,shard,offset,length},tail:[]}
  }
  for(const delta of deltas)for(const [word,positions] of delta){
   const id=add(word);
   (entries[id]??={tail:[]}).tail.push(positions)
  }
  catalog.terms=null;deltas.length=0
 }
 function readShard(shard){
  let pending=shards.get(shard);
  shards.delete(shard);
  if(!pending)pending=fetchSearchBytes(catalog.shards[shard]).catch(e=>{
   if(shards.get(shard)===pending)shards.delete(shard);
   throw e
  });
  shards.set(shard,pending);
  if(shards.size>32)shards.delete(shards.keys().next().value);
  return pending
 }
 async function prepare(ids,posts){
  const needed=[...new Set(ids)].filter(id=>entries[id]&&!Object.hasOwn(posts,id));
  for(let from=0;from<needed.length;from+=16)await Promise.all(needed.slice(from,from+16).map(async id=>{
   const {base,tail}=entries[id],items=[];
   if(posts[id]?.length)items.push(posts[id]);
   if(base){
    const shard=await readShard(base.shard);
    const reader=searchReader(shard.subarray(base.offset,base.offset+base.length));
    items.push(decodePositions(reader,base.count,cutoff))
   }
   const length=items.reduce((n,list)=>n+list.length,0)+tail.reduce((n,list)=>n+list.length,0);
   if(items.length===1&&!tail.length){posts[id]=items[0];return}
   const all=new Uint32Array(length);
   let start=0;
   for(const list of items){all.set(list,start);start+=list.length}
   for(const list of tail)for(const position of list)all[start++]=position+cutoff;
   posts[id]=all
  }))
 }
 return {install,prepare,missing}
}
