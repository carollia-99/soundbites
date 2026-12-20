// Exercise the real browser decoder and search implementation without a network or DOM.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createContext, runInContext, Script } from 'node:vm';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../site/', import.meta.url));
const read = name => readFileSync(join(root, name));
const text = name => read(name).toString('utf8');
const unpack = name => JSON.parse(gunzipSync(read(name + '.bin')));
const serial = name => JSON.parse(text(name).split(/^[^=]+=/)[1].trim().slice(0,-1));
const archive = serial('archive.js'), directory = serial('directory.js');
const speakerPilot = serial('speaker-data.js'), spans = unpack('speaker-map');
const db = unpack('library'), tracks = {}, bank = {};
for (let i=0; i<4; i++) Object.assign(tracks, unpack('track'+i));
const ctx = createContext({TextDecoder, performance, setTimeout, window:{}, db, tracks, bank, speakerPilot, spans, archive});
const evaluate = source => runInContext(source, ctx);
for (const file of readdirSync(root).filter(f=>f.endsWith('.js'))) new Script(text(file), {filename:file});
for (const file of ['northwood.js','speakers.js','extended.js','quote-index.js']) evaluate(text(file));
evaluate('installSpeakerMap(spans)');
const primary = new Set(Object.keys(tracks)), packed = new Set();
const bounds = new Map([...primary].map(id=>[id,tracks[id].length]));
const readPart = evaluate('readPart');
const repairedCaptions = new Map([
  ['ci5gsF4HZj0', [387, 397, 'thinking you were going to get here? The truth is that']],
  ['blcSjQ6Lu8M', [2329, 2339, 'when I was doing Q & A in the last 15']],
  ['_-gsg2VxqZI', [0, 10, 'GENERATION Z DEFINED FOR THOSE BORN AFTER 1995 MAKES UP ROUGHLY']],
  ['m6FQpm_kV4o', [0, 15, 'hello this is Joe Moriarty CEO of Raven360 and thank you for another edition of the']],
]);
const surface = evaluate('surface');
const checkedCaptions = new Map();
const hash = data => createHash('sha256').update(data).digest('hex').slice(0,16);
let words=0, rows=0, bytes=0, fragments=0;
for (const part of archive.parts) {
  assert.match(part.file, /^[0-9a-f]{16}$/);
  const data=read('transcripts/'+part.file+'.bin');
  assert.equal(data.length,part.bytes);
  assert.equal(hash(data),part.file,'A caption pack changed without a new filename');
  const {pool,items}=readPart(gunzipSync(data),part);
  let size=0;
  for (const rec of items) {
    assert.match(rec.v,/^[A-Za-z0-9_-]{11}$/);
    assert(!bounds.has(rec.v),'Duplicate video '+rec.v);
    for(const key of rec.tokens) assert(key<pool.words.length,'Invalid word ID in '+rec.v);
    if(repairedCaptions.has(rec.v)){
      const [from,to,quote]=repairedCaptions.get(rec.v);
      assert.equal(surface(rec,from,to),quote,rec.v);
      checkedCaptions.set(rec.v,rec);
    }
    packed.add(rec.v);bounds.set(rec.v,rec.tokens.length);
    rows+=rec.cues.length/3;size+=rec.tokens.length;
  }
  if(items.some(rec=>rec.v==='jHECsr9GCs8')){
    ctx.example=items.find(rec=>rec.v==='jHECsr9GCs8');
    ctx.examplePool=pool;
  }
  const chesky = items.find(rec => rec.v === 'IodbsQV8dFE');
  if (chesky) {
    ctx.chesky = chesky;
    ctx.cheskyPool = pool;
  }
  assert.equal(size,part.words);
  words+=size;bytes+=data.length;
}
assert.equal(archive.stats.total, bounds.size);
assert.equal(checkedCaptions.size,repairedCaptions.size);
assert.equal(archive.stats.extra, packed.size);
assert.equal(archive.stats.bytes, bytes);
assert.equal(archive.stats.extraRows, rows);
assert.equal(archive.stats.extraWords, words);
assert.deepEqual(directory.stats,archive.stats);
const searchCatalog=JSON.parse(gunzipSync(read('search/catalog.bin')));
assert.deepEqual(searchCatalog.parts,archive.parts.slice(0,searchCatalog.parts.length).map(part=>part.file));
const indexBytes=searchCatalog.shards.map(key=>{
  const compressed=read('search/'+key+'.bin');
  assert.equal(hash(compressed),key,'A search shard changed without a new filename');
  return gunzipSync(compressed).length
});
let indexedWords=0;
for(const [,count,shard,offset,length] of searchCatalog.terms){
  assert.ok(count>0&&offset>=0&&length>=count&&offset+length<=indexBytes[shard],'Invalid search posting');
  indexedWords+=count
}
for(const part of archive.parts.slice(searchCatalog.parts.length)){
  const data=gunzipSync(Buffer.from(part.search,'base64'));
  const terms=JSON.parse(data.subarray(4,4+data.readUInt32LE(0)));
  assert.equal(terms.reduce((sum,[,count])=>sum+count,0),part.words,'Invalid incremental search data');
  indexedWords+=part.words
}
assert.equal(indexedWords,words,'Search index must cover all caption words');
const people=new Map(archive.people.map(([name,,ids])=>[name,ids]));
const firms=new Map(archive.firms);
assert(!people.has('Luana Lopes'), 'Kalshi founder should have one directory entry');
assert(!people.has('Seung Yoon'), 'Story and Poseidon affiliations belong to Seung Yoon Lee');
assert(!people.has('Premal Shah'), 'The Ciitizen founder should not be indexed under the shared name');
assert(people.get('Premal S. Shah')?.includes('cU79gHVX-S0'));
assert(!people.get('Premal S. Shah')?.includes('NLxAbKMEIYo'));
assert(!firms.get('Ciitizen')?.includes('4mA13rG89Cg'));
assert(!firms.get('Odyssey')?.includes('qbdD5cwKjYU'));
assert(!people.get('Sam Altman')?.includes('j9gSYy4D5Mo'));
for (const n of ['Riyaz Faizullabhoy','Nassim Eddequiouaq']) assert(people.get(n)?.includes('UkiGrLfk58Y'));
assert(firms.get('Bastion')?.includes('UkiGrLfk58Y'));
for (const [id,name] of [['cU79gHVX-S0','Premal S. Shah'],['NLxAbKMEIYo','Premal Shah'],
                         ['cSnDmah5Hg0','Luana Lopes Lara']]) {
  assert(spans.clips[id]?.some(([, , k])=>speakerPilot.names[k]===name), `Missing ${name} label in ${id}`);
}
for(const [n,,,count] of directory.people) assert.equal(people.get(n)?.length,count,n);
for(const [n,count] of directory.companies) assert.equal(firms.get(n)?.length??0,count,n);
for(const ids of [...people.values(),...firms.values()]){
  assert.equal(new Set(ids).size,ids.length,'Duplicate interview link');
  for(const id of ids)assert(bounds.has(id),'Missing interview '+id);
}
const counts=speakerPilot.names.map(()=>0);
const basis = new Set(evaluate('Object.keys(voiceEvidence)'));
for(const [data,allowed] of [[spans.clips,packed],[spans.core,primary]]){
  for(const [id,ranges] of Object.entries(data)){
    assert(allowed.has(id),'Missing video '+id);
    let last=-1;
    for(const [a,b,k,why] of ranges){
      assert([a,b,k].every(Number.isInteger));
      assert(a>last && b>=a && b<bounds.get(id),'Out-of-bounds or overlapping ranges in '+id);
      assert(speakerPilot.names[k] && basis.has(why),'Unknown attribution in '+id);
      counts[k]++;last=b;fragments++;
    }
  }
}
assert.deepEqual(counts,speakerPilot.counts);
assert.equal(speakerPilot.videoCount,Object.keys(spans.clips).length+Object.keys(spans.core).length);
const workspace=text('workspace.js');
const reader=text('reader.js');
ctx.recovered=checkedCaptions.get('m6FQpm_kV4o');
ctx.gary=checkedCaptions.get('blcSjQ6Lu8M');
const selection=workspace.slice(workspace.indexOf('function sameSavedPassage('),workspace.indexOf('// Some static hosts'));
evaluate(`
  const corpus=[],vids=[example.v,chesky.v,gary.v],assets=[],pool=[];
  const lookup=new Map([[recovered.v,recovered]]),assetFor=()=>null;
  ${selection}
  ${reader.slice(reader.indexOf('function inTranscript('),reader.indexOf('function readerSource('))}
  packedRecords.push(example,chesky,gary);surfacePools.push(examplePool,cheskyPool,gary.pool);
`);
const stale = evaluate(`(() => {
  const from=20,to=26;
  const clip=packedClip(recovered,from,to,'','exact',false);
  const saved={...clip,from:from+20,to:to+20};
  return [selectionFor(saved).slice(1),inTranscript({...saved,q:'old caption text'},recovered)];
})()`);
assert.deepEqual(Array.from(stale[0]),[20,26]);
assert.ok(Math.abs(stale[1][0]-20)<=1, 'Reader should fall back to the saved time');
assert.equal(stale[1][2],false);
const repeated = evaluate(`(() => {
  const saved={v:recovered.v,track:recovered.id,from:3110,to:3111,a:536.451,b:536.669,q:'I think'};
  const words=trackWords(recovered).words;
  const live=packedClip(recovered,1562,1563,'','exact',false);
  return [surface(recovered,saved.from,saved.to),hasSelectionRange(saved,recovered,words),
    selectionFor(saved).slice(1),hasSelectionRange(live,recovered,words)];
})()`);
assert.equal(repeated[0],'I think');
assert.equal(repeated[1],false,'Identical wording at stale offsets must not override the saved time');
assert.deepEqual(Array.from(repeated[2]),[1562,1563]);
assert.equal(repeated[3],true);
const extendedRepeat = evaluate(`(() => {
  const clip=packedClip(recovered,129,129,'','exact',false);
  const edited={...clip,b:clip.b+.4};
  return {sameCue:cueAt(recovered,128)===cueAt(recovered,129),
    wording:surface(recovered,128,129),matches:hasSelectionRange(edited,recovered,trackWords(recovered).words),
    reader:()=>inTranscript(edited,recovered)};
})()`);
assert.equal(extendedRepeat.sameCue,true);
assert.equal(extendedRepeat.wording,'and and');
assert.equal(extendedRepeat.matches,true,'An out-point edit must not invalidate the selected repetition');
assert.deepEqual(Array.from(extendedRepeat.reader()),[129,129,true]);
const search=evaluate('quoteSearch');
for(const exact of [false,true]){
  const options={source:'blcSjQ6Lu8M',exact,limit:4};
  const hit=search('Q & A',options).find(result=>result.from===2333);
  assert.equal(hit?.q,'Q & A');
  assert.equal(hit?.to,2335);
  assert.equal(search('when I was doing Q & A in the last 15',options)[0]?.q,
    'when I was doing Q & A in the last 15');
}
const [leadership] = search('great leadership is not absence', {exact:true,limit:4});
assert.equal(leadership?.v, 'IodbsQV8dFE');
assert.equal(leadership.n, 'Brian Chesky');
assert.ok(Math.abs(leadership.a - 1203) < 2, 'Expected the Prof G quote near 20:03');
const phrase='at northwood we want to take space missions further faster';
const options={scope:'Bridgit Mendler',exact:true,limit:4};
const [hit]=search(phrase,options);
assert.equal(hit?.v,'jHECsr9GCs8');
assert.equal(hit.n,'Bridgit Mendler');
assert.equal(search(phrase,{...options,scope:'Erik Torenberg'}).length,0);
assert.equal(search(phrase.replace('northwood','northwod'),{...options,exact:false})[0]?.n,hit.n);
const span=evaluate('speakerAt')(hit.v,hit.from,hit.to);
assert.equal(evaluate('speakerAt')(hit.v,span[0],span[1]+1),null,'Attribution extended beyond its range');
evaluate(text('batch.js'));
evaluate(`
 archiveLoading=Promise.resolve(true);
 indexWorker={postMessage({id,data}){
  requests.get(id).resolve(data.queries.map((query,i)=>({line:i+1,query,matches:quoteSearch(query,data.options),pick:null})))
 }};
 for(const rec of [example,chesky])db[rec.v]??={title:rec.v,channel:''};
 const url=()=>null;
 let lastSearch='',lastExact=true,lastVoice='',lastSource='';
`);
ctx.batchQueries=[phrase,'qzxqzxqzx alphanumericnonword',phrase];
await evaluate(`
 (async()=>{
  quoteQueue=await searchMany(batchQueries,{limit:1,exact:true});
  queueIndex=0;batchActive=true;batchExact=true;lastSearch=batchQueries[0];
 })()
`);
assert.doesNotThrow(()=>evaluate('storedBatchHits().forEach(selectionFor)'), 'Saved archive quote opened during reload must not dispatch a missing track');
assert.equal(evaluate('storedBatchHits().length'),0);
assert.equal(evaluate('lookup.set(example.id,example);storedBatchHits().length'),1);
assert.equal(evaluate('storedBatchHits()[0].q===quoteQueue[0].matches[0].words'),true);
assert.equal(evaluate(`
 const candidate=storedBatchHits()[0];
 speakerAt(candidate.v,candidate.from,candidate.to)?.[3]===candidate.basis
`),true,'Stored packed match must retain the speaker span used by Apply times');
assert.equal(evaluate(`(() => {
 const candidate=storedBatchHits()[0],{v,id,cues,tokens}=example;
 const expanded={v,id,cues,wordCount:tokens.length,...expandedRows(example),packed:true};
 const range=packedBatchRange(expanded,candidate);
 return range.from===candidate.from&&range.to===candidate.to
})()`),true,'Opening an expanded worker transcript recovers the same packed word range');
assert.equal(evaluate('lastSearch+=" different";storedBatchHits()'),undefined);
assert.equal(evaluate('lastSearch=batchQueries[0];batchExpanded=true;storedBatchHits()'),undefined);
assert.equal(evaluate("batchExpanded=false;queueIndex=1;lastSearch=batchQueries[1];storedBatchHits().length"),0);
assert.deepEqual(Array.from(evaluate("subset='exact';filteredQueue().map(r=>r.line)")),[1,3]);
assert.deepEqual(Array.from(evaluate("filterText='not present';filteredQueue().map(r=>r.line)")),[]);
evaluate(`
 const overlap={v:'example',id:'overlap',name:'',rows:[[1000,3000,'overlap example'],[2000,1000,'next cue']],offsets:[0,16],text:' overlap example next cue '};
 corpus.push(overlap);
 quoteEngine=buildQuoteIndex();
`);
const overlapOptions={limit:1,exact:true};
assert.equal(search('overlap example',overlapOptions)[0].b,2);
assert.equal(search('overlap example',{...overlapOptions,brief:true})[0].b,2,'Compact clip must end before the next cue');
assert.equal(evaluate(`
 lookup.set(overlap.id,overlap);
 storedBatchHit({video_id:overlap.v,track:overlap.id,words:'overlap example',start:1,end:4},'overlap example').b
`),2,'Previously stored candidates must also respect the next cue');
const searchResults=reader.slice(reader.indexOf('function hitType('),reader.indexOf('// A clip'));
assert.equal(evaluate(`
 (() => {
  const elements=new Map(),activeButton={setAttribute(){},removeAttribute(){}};
  const $=id=>{if(!elements.has(id))elements.set(id,{value:'',querySelector:()=>activeButton,setAttribute(){}});return elements.get(id)};
  const document={body:{classList:{remove(){},toggle(){},contains(){return false}}}};
  const iconButton=()=>'',glyph=()=>'',esc=s=>s,stamp=()=>'',voiceText=()=>'';
  const refreshVoiceButton=()=>{},refreshSourceButton=()=>{},syncBatchSearch=()=>{},clearTimeout=()=>{};
  let searchDelay,searchSequence=0,selected=0,trimmedEnd=1.5;
  lastSearch='';
  $('hitList');
  const current={v:example.v,track:example.id,a:1,b:2,q:'current'};
  let hits=[current];
  const storedBatchHits=()=>[{...current,a:3,b:4},{...current}];
  const show=(c,i)=>{selected=i;trimmedEnd=c.b};
  ${searchResults}
  refreshStoredBatchHits();
  return [selected,trimmedEnd].join(',');
 })()
`),'1,1.5','Archive refresh must keep the selected candidate and unsaved trim when an earlier candidate loads');
console.log('Batch candidate limit, alternate search and queue filters passed.');

const cutUI=createContext({});
const checkCutUI=source=>runInContext(source,cutUI);
checkCutUI(`
  const elements=new Map();
  const $=id=>{if(!elements.has(id))elements.set(id,{removeAttribute(k){delete this[k]}});return elements.get(id)};
  let draft=4,cut=[],original=[];
  const movies={4:'',21:'film-22.mp4'},cutNames={4:'New cut',21:'New Year cut'},media=new Set();
  ${workspace.slice(workspace.indexOf('function renderExports('),workspace.indexOf('const assets='))}
  ${workspace.slice(workspace.indexOf('function isDraft('),workspace.indexOf('function startOf('))}
  renderExports();
`);
assert.equal(checkCutUI("$('editList').disabled && $('getFilm').hidden"),true);
checkCutUI("draft=21;cut=[{v:'example',t:0,a:0,b:2}];original=[{...cut[0]}];renderExports()");
assert.equal(checkCutUI("$('getFilm').href"),'film-22.mp4');
assert.equal(checkCutUI("$('editList').disabled || $('getFilm').hidden"),false);
checkCutUI("cut[0].b=1;renderExports()");
assert.match(checkCutUI("$('exportNote').textContent"),/preview-only/);
assert.equal(checkCutUI("$('getFilm').href"),'film-22.mp4');
console.log('Verified empty, original preset and edited cut export states.');

const heading={}, message={};
const controls={q:{},exact:{checked:false},speaker:{value:''},source:{value:''},modeHint:{},
  reader:{querySelector:selector=>selector==='h2'?heading:message},
  results:{replaceChildren(){}},panel:{replaceChildren(){}}
};
const searched=[];
const personKey=evaluate('personKey');
const libraryUI=createContext({
  URLSearchParams,location:{search:''},clearTimeout,personKey,archiveReady:false,archiveFault:false,archiveSearchable:false,reviewSequence:0,
  document:{body:{classList:{remove(){},toggle(){}}}},
  storedBatchHits(){},syncBatchSearch(){},
  $:id=>controls[id],refreshVoiceButton(){},refreshSourceButton(){},refreshCutTarget(){},searchArchive:q=>{searched.push(personKey(q));return []}
});
runInContext(text('reader.js'),libraryUI);
const librarySearch=runInContext('librarySearch',libraryUI);
controls.q.value='?![]{} 💡';
await librarySearch();
assert.equal(heading.textContent,'No searchable words');
assert.equal(searched.length,0,'Symbols must not run a browse search');
for(const query of ['','“product market fit”?!','ＣｈａｔＧＰＴ']){
  controls.q.value=query;
  await librarySearch();
  assert.equal(heading.textContent,'Searching the full archive…');
}
assert.deepEqual(searched,['','product market fit','chatgpt']);
const links=createContext({window:{},archive:{people:archive.people,firms:archive.firms,parts:[]},
  speakerPilot,vids:[],corpus:[],names:new Set(),norm:evaluate('norm')});
for(const file of ['speakers.js','extended.js']) runInContext(text(file),links);
for(const [params,filter,query] of [
  [{person:'Luana Lopes'},'@luana lopes lara',''],
  [{person:'Seung Yoon',q:'IP'},'@seung yoon lee','IP'],
  [{person:'Premal Shah'},'@premal s shah',''],
  [{speaker:'Luana Lopes'},'Luana Lopes Lara',''],
  [{speaker:'Premal Shah'},'Premal Shah',''],
  [{speaker:'direct'},'=',''],
  [{person:'Unknown Person'},'','Unknown Person']
]){
  links.startParams=new URLSearchParams(params);
  links.lastVoice='';links.lastSearch=params.q??'Default query';
  runInContext('initDirectory()',links);
  assert.deepEqual([links.lastVoice,links.lastSearch],[filter,query],JSON.stringify(params));
}
console.log(`Validated ${bounds.size} videos, ${archive.parts.length} caption packs and ${fragments} speaker ranges. Exact search, typo matching and boundary checks passed.`);

const workerMessages=[];
const workerFetches=[];
function makeWorker(unavailable=new Set(),fixtures=new Map(),reloaded=new Map()){
  const worker = createContext({
    TextDecoder, Blob, Response, DecompressionStream, atob, performance, setTimeout, console,
    fetch: async (path,{cache}={}) => {
      workerFetches.push(path);
      return unavailable.has(path) ? new Response(null,{status:404}) :
        new Response((cache==='reload'?reloaded.get(path):undefined)??fixtures.get(path)??read(path))
    },
    importScripts: (...files) => files.forEach(file=>runInContext(text(file),worker)),
    postMessage: message=>workerMessages.push(structuredClone(message))
  });
  worker.self=worker;
  runInContext(text('index-worker.js'),worker);
  return worker;
}
let worker=makeWorker();
let id=0;
const send=(type,data,key=++id)=>worker.onmessage({data:{id:key,type,data:structuredClone(data)}});
const reply=()=>workerMessages.at(-1);
const parts=archive.parts;
const docs=parts.flatMap(part=>part.docs);
const init={
  parts,speakerPilot:{...speakerPilot,...spans},corpus:[],vids:docs.map(([v])=>v),
  sources:docs.map(([v,,channel])=>[v,channel]),personMap:new Map(),groupMap:new Map(),
  sourceText:new Map(),pool:[],assets:[]
};
await send('search',{q:phrase,options});
assert.equal(reply().error,'Archive not initialized');
await send('init',init);
assert.ok(workerMessages.some(m=>m.progress?.[0]===parts.length));
assert.ok(!reply().error,reply().error);
assert.deepEqual(reply().result,{fault:false,missing:[]});
assert.ok(!workerFetches.some(path=>path.includes('/transcripts/')), 'Index readiness must not fetch caption packs');
await send('search',{q:phrase,options:{...options,source:hit.v},browse:true});
assert.deepEqual(reply().result,structuredClone(search(phrase,options)));
await send('search',{q:'',options:{scope:'Bridgit Mendler',source:hit.v,limit:2},browse:true});
assert.equal(reply().result[0]?.n,'Bridgit Mendler');
await send('transcript',hit.v);
const {rows:captionRows,offsets,text:transcript,wordCount}=reply().result;
assert.deepEqual({rows:captionRows,offsets,text:transcript},structuredClone(evaluate('expandedRows(example)')));
assert.equal(wordCount,ctx.example.tokens.length);
await send('transcript','not-a-video');
assert.equal(reply().result,null);
await send('searchMany',{queries:[phrase,'zzqqzzqq'],complete:true,options:{...options,brief:true}});
assert.deepEqual(reply().result.map(r=>r.matches.length),[1,0]);
await send('searchMany',{queries:[],options});
assert.deepEqual(reply().result,[]);
const abortedId=++id;
const pending=send('searchMany',{queries:[phrase],options},abortedId);
await send('abort',null,abortedId);
await pending;
assert.ok(!workerMessages.some(m=>m.id===abortedId),'Aborted jobs should not send a result');
const weeklyWord='parityweeklyaddition',weeklyVideo='test-video1';
const pack=(header,body)=>{
  const bytes=Buffer.from(JSON.stringify(header)),length=Buffer.alloc(4);
  length.writeUInt32LE(bytes.length);
  return gzipSync(Buffer.concat([length,bytes,Buffer.from(body)]))
};
const weeklyCaptions=pack([weeklyWord],[0,100,1,0]);
const weekly={file:'weekly',bytes:weeklyCaptions.length,docs:[[weeklyVideo,'Weekly import','Test channel',1,1]],
  search:pack([[weeklyWord,1]],[0]).toString('base64')};
const weeklyPath='./transcripts/weekly.bin';
worker=makeWorker(new Set(),new Map([[weeklyPath,weeklyCaptions]]));
await send('init',{...init,parts:[...parts,weekly],vids:[...init.vids,weeklyVideo],
  sources:[...init.sources,[weeklyVideo,'Test channel']]});
assert.equal(reply().result.fault,false);
assert.ok(!workerFetches.includes(weeklyPath));
await send('search',{q:weeklyWord,options:{exact:true}});
assert.deepEqual(reply().result.map(c=>[c.v,c.q,c.a,c.b]),[[weeklyVideo,weeklyWord,0,.1]]);
assert.ok(workerFetches.includes(weeklyPath));
const offlineVideo='test-video2',offline={...weekly,file:'offline',docs:[[offlineVideo,'Offline interview','Test channel',1,1]]};
const offlinePath='./transcripts/offline.bin';
const retrySpeaker='Retry Test Speaker',retrySpan=[[0,0,speakerPilot.names.length,'L']];
const partialInit={...init,parts:[...parts,offline,weekly],vids:[offlineVideo,weeklyVideo,...init.vids],
  speakerPilot:{...init.speakerPilot,names:[...speakerPilot.names,retrySpeaker],
    clips:{...spans.clips,[offlineVideo]:retrySpan,[weeklyVideo]:retrySpan}},
  sources:[...init.sources,[offlineVideo,'Test channel'],[weeklyVideo,'Test channel']]};
const partialSearch={q:weeklyWord,options:{exact:true,limit:1}};
for(const [type,request] of [
  ['search',partialSearch],
  ['search',{q:'',options:{limit:1},browse:true}],
  ['search',{q:'',options:{scope:retrySpeaker,limit:1},browse:true}],
  ['searchMany',{queries:[weeklyWord,weeklyWord],options:partialSearch.options}],
  ['searchMany',{queries:[weeklyWord],options:partialSearch.options,complete:true}],
]){
  const unavailable=new Set([offlinePath]);
  worker=makeWorker(unavailable,new Map([[offlinePath,weeklyCaptions],[weeklyPath,weeklyCaptions]]));
  await send('init',partialInit);
  assert.deepEqual(reply().result,{fault:false,missing:[]});
  const start=workerFetches.length;
  await send(type,request);
  if(request.complete)assert.equal(reply().error,'Some transcripts could not load. Reload before running a complete batch.');
  else for(const matches of type==='searchMany'?reply().result.map(row=>row.matches):[reply().result]){
    assert.deepEqual(matches.map(c=>c.v),[weeklyVideo]);
  }
  assert.equal(workerFetches.slice(start).filter(path=>path===offlinePath).length,3);
  unavailable.delete(offlinePath);
  await send(type,request);
  for(const matches of type==='searchMany'?reply().result.map(row=>row.matches):[reply().result]){
    assert.deepEqual(matches.map(c=>c.v),[offlineVideo]);
  }
}
const unavailable=new Set([offlinePath]);
worker=makeWorker(unavailable,new Map([[offlinePath,weeklyCaptions]]));
await send('init',partialInit);
await send('transcript',offlineVideo);
assert.equal(reply().result,null);
unavailable.delete(offlinePath);
const retryStart=workerFetches.length;
await send('transcript',offlineVideo);
assert.equal(reply().result.wordCount,1);
assert.deepEqual(workerFetches.slice(retryStart),[offlinePath]);
worker=makeWorker(new Set([offlinePath]),new Map([[weeklyPath,weeklyCaptions]]));
const fetchWithOfflinePack=worker.fetch;
worker.setTimeout=callback=>callback();
worker.fetch=async (path,options)=>{
  if(path===weeklyPath)await new Promise(resolve=>setImmediate(resolve));
  return fetchWithOfflinePack(path,options)
};
await send('init',{...partialInit,parts:[...parts,weekly,offline]});
assert.deepEqual(reply().result,{fault:false,missing:[]});
const prefetchStart=workerFetches.length;
await send('searchMany',{queries:[weeklyWord],options:{...partialSearch.options,brief:true},complete:true});
assert.equal(workerFetches.slice(prefetchStart).filter(path=>path===offlinePath).length,3);
assert.deepEqual(reply().result?.[0].matches.map(c=>c.v),[weeklyVideo],reply().error);
const rebuiltShard='rebuilt-weekly';
const rebuiltParts=[offline,weekly].map(({search,...part})=>part);
const catalogPath='./search/catalog.bin';
const weeklyCatalog=parts=>gzipSync(JSON.stringify({
  parts:parts.map(part=>part.file),shards:[rebuiltShard],terms:[[weeklyWord,parts.length,0,0,parts.length]],
}));
worker=makeWorker(new Set(),new Map([
  [catalogPath,weeklyCatalog(rebuiltParts.slice(0,1))],
  ['./search/'+rebuiltShard+'.bin',gzipSync(Buffer.from([0,2]))],
  ['./transcripts/offline.bin',weeklyCaptions],[weeklyPath,weeklyCaptions],
]),new Map([[catalogPath,weeklyCatalog(rebuiltParts)]]));
const fetchStart=workerFetches.length;
await send('init',{...partialInit,parts:rebuiltParts});
assert.deepEqual(reply().result,{fault:false,missing:[]});
assert.deepEqual(workerFetches.slice(fetchStart),[catalogPath,catalogPath]);
await send('search',{q:weeklyWord,options:{exact:true}});
assert.deepEqual(reply().result.map(c=>c.v),[offlineVideo,weeklyVideo]);
const missing={file:'missing-delta',docs:[['test-video1','Test video','Test channel',1,9]]};
worker=makeWorker();
await send('init',{...init,parts:[...parts,missing]});
assert.deepEqual(reply().result,{fault:true,missing:[missing.file]});
assert.ok(workerMessages.some(m=>m.id===id&&m.progress?.[0]===parts.length+1));
await send('search',{q:phrase,options:{...options,source:hit.v},browse:true});
assert.deepEqual(reply().result,structuredClone(search(phrase,options)));
await send('transcript',hit.v);
assert.equal(reply().result.wordCount,wordCount);
await send('transcript',missing.docs[0][0]);
assert.equal(reply().result,null);
await send('searchMany',{queries:[phrase],options});
assert.equal(reply().result[0].matches[0]?.v,hit.v);
await send('searchMany',{queries:[phrase],complete:true,options});
assert.equal(reply().error,'Some transcripts could not load. Reload before running a complete batch.');
console.log('Validated archive worker progress, search parity, transcript retrieval, batch cancellation and load failures.');

const scriptContext=createContext({assert});
await runInContext(`(async()=>{
 const fields=Object.fromEntries(['results','panel','scriptEmpty','findTakes','scriptStale','scriptStatus','refreshTakes'].map(id=>[id,{replaceChildren(){}}]));
 const $=id=>fields[id],document={body:{classList:{remove(){}}}};
 const localStorage=new Map();
 localStorage.getItem=key=>localStorage.get(key);
 localStorage.setItem=(key,value)=>localStorage.set(key,value);
 const cut=[],calls=[];
 let hits=[],searchSequence=0,reviewSequence=0,archiveSearchable=false,remoteReply;
 const errors=[],toast=message=>errors.push(message);
 let tab=2,selected=-1,swap=-1;
 const save=()=>{};
 fields.results.querySelector=()=>({contains:()=>false});
 function esc(s){return s.replaceAll('<','&lt;').replaceAll('>','&gt;')}
 function norm(s){return s.replace(/[^a-z]/gi,'')}
 function searchArchive(q,{scope,exact,limit},browse){
  assert.equal(limit,45);
  assert.equal(browse,true);
  calls.push([q,scope,exact]);
  const result=q==='No match'?[]:[{v:'example',track:'example',q:'A saved take',a:1,b:2,from:30,to:32,kind:'exact'}];
  return archiveSearchable?remoteReply(result):result
 }
 function card(){return '<article></article>'}
 function show(){}
 function refreshCutTarget(){}
 ${workspace.slice(workspace.indexOf('function add('),workspace.indexOf('function move('))}
 ${workspace.slice(workspace.indexOf('function sameSavedPassage('),workspace.indexOf('function hasSelectionRange('))}
 ${workspace.slice(workspace.indexOf('const scriptStorageKey='),workspace.indexOf('function go(t)'))}
 assert.equal(scriptState.text,'');
 updateScriptStatus();
 assert.equal(fields.scriptEmpty.hidden,false);
 assert.equal(fields.findTakes.disabled,true);
 await script();
 assert.equal(scriptState.submitted,null);
 scriptState.text='An <example>\\r\\n\\nNo match';
 scriptState.speaker='=';
 scriptState.exact=true;
 await script();
 assert.deepEqual(calls,[['An <example>','=',true],['No match','=',true]]);
 assert.match(fields.results.innerHTML,/1 of 2 beats matched/);
 assert.match(fields.results.innerHTML,/An &lt;example&gt;/);
 assert.equal(fields.scriptStale.hidden,true);
 scriptState.text='Edited draft';
 scriptState.exact=false;
 saveScriptState();
 scriptState=readScriptState();
 updateScriptStatus();
 await renderScriptResults();
 assert.deepEqual(calls.slice(2),calls.slice(0,2));
 assert.equal(fields.scriptStatus.textContent,'Draft changed — find takes again');
 cut.push({...hits[0],a:1.25});
 assert.match(scriptAddAction(0),/Added.*Undo/);
 cut.pop();
 assert.match(scriptAddAction(0),/\\+ Add/);
 archiveSearchable=true;
 remoteReply=async result=>result;
 await renderScriptResults();
 assert.match(fields.results.innerHTML,/An &lt;example&gt;/);
 remoteReply=async()=>{throw Error('Search failed')};
 await renderScriptResults();
 assert.deepEqual(errors,['Search failed']);
 assert.match(fields.results.innerHTML,/1 of 2 beats matched/);
 remoteReply=async()=>{archiveSearchable=false;throw Error('Worker stopped')};
 await renderScriptResults();
 assert.deepEqual(errors,['Search failed']);
 assert.match(fields.results.innerHTML,/1 of 2 beats matched/);
 const saved={...hits[0],q:'A saved take.',from:50,to:52,
   scriptKey:JSON.stringify([0,'An <example>','example','example',50,52])};
 for(const other of [
   {...saved,a:3,b:4},
   {...saved,b:3},
   {...saved,q:'Other wording'},
   {...saved,scriptKey:JSON.stringify([1,'An <example>','example','example',50,52])},
   {...saved,scriptKey:undefined}
 ]){
  cut.push(other);
  assert.match(scriptAddAction(0),/\\+ Add/);
  cut.pop();
 }
 cut.push(saved);
 assert.match(scriptAddAction(0),/Added.*Undo/);
 add(0);
 assert.deepEqual(cut,[saved]);
 undoScript(0);
 assert.equal(cut.length,0);
 assert.match(scriptAddAction(0),/\\+ Add/);
 localStorage.setItem(scriptStorageKey,'not JSON');
 assert.equal(readScriptState().submitted,null);
 assert.equal(readScriptState().text,'');
})()`,scriptContext);
console.log('Script Lab draft, submitted filters, beat summary and added-state checks passed.');

const embedCalls=[];
const createPreviewNode=()=>({children:[],append(...nodes){this.children.push(...nodes)}});
const previewContext=createContext({
  document:{createElement:createPreviewNode},media:new Map(),
  previewYouTube:(_area,item,bounded,title)=>embedCalls.push([item.v,bounded,title])
});
runInContext(`
 ${workspace.slice(workspace.indexOf('function scriptPreview('),workspace.indexOf('function renderSelection('))}
 const area=document.createElement('div');
 scriptPreview(area,{v:'example'},null);
 for(const button of area.children[0].children)button.onclick();
`,previewContext);
assert.deepEqual(embedCalls,[['example',true,'YouTube selection'],['example',false,'YouTube source']]);

const savedClip = {v:'missing',q:'A saved quote',a:4,b:7,t:4,beat:'Opening'};
const availableClip = {...savedClip,v:'available'};
const panel = {replaceChildren(){this.innerHTML=''}};
let reviewed, exported;
let reviewing=true;
const saved = createContext({
  cut:[savedClip,availableClip],tab:0,selected:0,db:{available:{title:'Available interview',channel:'Available channel'}},
  document:{body:{classList:{contains:()=>reviewing}},querySelectorAll:()=>[],createElement:()=>({click(){}})},
  $:()=>panel,packedVideos:new Set(),renderSelection:c=>{reviewed=c},
  refreshCutTarget:()=>{},
  esc:String,clock:String,voiceText:()=>'',voiceProvenance:()=>null,isInferred:()=>false,url:v=>'https://www.youtube.com/watch?v='+v,
  Blob:class {constructor([body]) {exported=JSON.parse(body)}},
  URL:{createObjectURL:()=>''},setTimeout:()=>{}
});
for (const [start,end] of [['let reviewSequence=', 'async function pick('], ['function download(', 'const assets=']]) {
  runInContext(workspace.slice(workspace.indexOf(start),workspace.indexOf(end)),saved);
}
const cards=runInContext("cut.map(card).join('')",saved);
assert.match(cards,/Source unavailable.*A saved quote/);
assert.match(cards,/Available channel/);
await runInContext('show(cut[0],0)',saved);
assert.match(panel.innerHTML,/Source unavailable/);
assert.equal(reviewed,undefined);
await runInContext('show(cut[1],1)',saved);
assert.equal(reviewed,availableClip);
reviewing=false;
await runInContext('show(cut[0],0)',saved);
assert.equal(panel.innerHTML,'');
runInContext('tab=2',saved);
await runInContext('show(undefined,0)',saved);
assert.match(panel.innerHTML,/Audition/);
runInContext('download()',saved);
assert.deepEqual(exported.map(({video_id,title,url,words,start,end})=>({video_id,title,url,words,start,end})),[
  {video_id:'missing',title:'Source unavailable',url:null,words:'A saved quote',start:4,end:7},
  {video_id:'available',title:'Available interview',url:'https://www.youtube.com/watch?v=available',words:'A saved quote',start:4,end:7}
]);
exported=undefined;
runInContext('cut=[]; download()',saved);
assert.equal(exported,undefined,'An empty cut must not trigger a download');
console.log('Validated rendering and exporting saved cuts with unavailable sources.');

const batch=text('batch.js'),batchContext=createContext({assert});
await runInContext(`(async()=>{
 const quoteQueue=[{query:'First quote'},{query:'Second quote'}];
 let tab=1,queueIndex=0,batchActive=true,batchExpanded=true,batchExact=true,reviewSequence=0;
 let lastVoice='',lastSource='',lastSearch='',lastExact=false;
 let searches=0,disconnected=0,finish,fail;
 const fields=Object.fromEntries(['results','reader','panel'].map(id=>[id,{
  content:'Previous quote',replaceChildren(){this.content=''}
 }]));
 Object.assign(fields,{batchDialog:{close(){}},q:{},exact:{},speaker:{},source:{}});
 fields.reader.readerResize={disconnect(){disconnected++}};
 const $=id=>fields[id];
 const window={scrollTo(){}};
 function updateQueueBar(){}
 function search(){
  searches++;
  for(const id of ['results','reader','panel'])assert.equal(fields[id].content,'');
  return new Promise((resolve,reject)=>{finish=resolve;fail=reject})
 }
 ${batch.slice(batch.indexOf('function openQuote('),batch.indexOf('function updateQueueBar('))}
 assert.equal(openQuote(quoteQueue.length),undefined);
 assert.equal(searches,0);
 assert.equal(fields.panel.content,'Previous quote');
 const pending=openQuote(1);
 assert.equal(queueIndex,1);
 assert.equal(fields.q.value,'Second quote');
 assert.equal(reviewSequence,1);
 assert.equal(disconnected,1);
 finish();
 await pending;
 const rejected=openQuote(0);
 fail(Error('Search failed'));
 await assert.rejects(rejected,/Search failed/);
 assert.equal(fields.panel.content,'');
})()`,batchContext);
console.log('Validated that quote navigation clears stale pick controls before searching.');

const timingUI=createContext({
 assetFor:()=>true,speakerAt:(_v,from,to)=>from===0&&to===1?[0,1]:null,
 packedTime:(_rec,_index,end)=>end?7:4
});
const checkTiming=source=>runInContext(source,timingUI);
checkTiming(`
 const fields={start:{valueAsNumber:4},end:{valueAsNumber:7},manual:{},commit:{}};
 const $=id=>fields[id],validateTimes=()=>fields.end.valueAsNumber>fields.start.valueAsNumber;
 const el={querySelector:()=>({focus(){}})},rec={},hits=[],idx=0,selected=1,tab=1,draw=()=>{};
 const left=0,right=1;
 let item={a:4,b:7},added;
 const add=i=>{added=hits[i]};
 ${workspace.slice(workspace.indexOf(' function applyTimes()'),workspace.indexOf(' if(tab===1){',workspace.indexOf(' function applyTimes()')))}
`);
checkTiming("fields.end.valueAsNumber=0;fields.commit.onclick()");
assert.equal(checkTiming('added'),undefined);
checkTiming("fields.end.valueAsNumber=6;fields.commit.onclick()");
assert.equal(checkTiming('added.b'),6,'Add to cut must use the corrected Out time without a separate Apply step');
assert.equal(checkTiming('hits[0]'),undefined,'Add to cut must use the live index after a batch refresh');
checkTiming("rec.packed=true;item={a:4,b:8,n:'Speaker',basis:'E'};fields.end.valueAsNumber=8;fields.manual.onclick()");
assert.equal(checkTiming('item.n'),'','Applying unchanged times past the speaker boundary must clear attribution');
checkTiming("item={a:4,b:8,n:'Speaker',basis:'E'};fields.commit.onclick()");
assert.equal(checkTiming('added.basis'),undefined,'Adding unchanged times past the speaker boundary must not export a speaker credit');
checkTiming("item={a:4,b:7,n:'Speaker',basis:'E',from:20,to:21};fields.end.valueAsNumber=7;fields.commit.onclick()");
assert.equal(checkTiming('added.basis'),'E','Retiming a stale saved clip must use the recovered speaker range');
console.log('Verified corrected trim times and attribution outside speaker boundaries.');

const undoUI=createContext({});
const checkUndo=source=>runInContext(source,undoUI);
checkUndo(`
 const take={beat:'Script take',scriptKey:'take'},other={beat:'Other clip'},hits=[{q:'Replacement'}];
 let lastAdded=take,cut=[take,{beat:'Target'},other],tab=1,swap=1,selected;
 const save=()=>{},viewCut=()=>{},refreshCutTarget=()=>{};
 const $=id=>id==='cutFeedback'?{querySelector:()=>({focus(){}})}:null;
 ${workspace.slice(workspace.indexOf('function undoAdd('),workspace.indexOf('function move('))}
 undoAdd();add(0);
`);
assert.equal(checkUndo('cut[0].q'), 'Replacement');
assert.equal(checkUndo('cut[1]===other'), true);
checkUndo('cut=[take,other];lastAdded=take;swap=0;undoAdd();add(0)');
assert.equal(checkUndo('swap'),-1);
assert.equal(checkUndo('cut[0]===other && cut[1].q==="Replacement"'),true);
console.log('Verified undo shifts or cancels the pending replacement.');
