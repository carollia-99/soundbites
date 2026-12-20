// Exercise the real browser decoder and search implementation without a network or DOM.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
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
const ctx = createContext({TextDecoder, window:{}, db, tracks, bank, speakerPilot, spans, archive});
const evaluate = source => runInContext(source, ctx);
for (const file of readdirSync(root).filter(f=>f.endsWith('.js'))) new Script(text(file), {filename:file});
for (const file of ['northwood.js','speakers.js','extended.js','quote-index.js']) evaluate(text(file));
evaluate('installSpeakerMap(spans)');
const primary = new Set(Object.keys(tracks)), packed = new Set();
const bounds = new Map([...primary].map(id=>[id,tracks[id].length]));
const readPart = evaluate('readPart');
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
    packed.add(rec.v);bounds.set(rec.v,rec.tokens.length);
    rows+=rec.cues.length/3;size+=rec.tokens.length;
  }
  if(items.some(rec=>rec.v==='jHECsr9GCs8')){
    ctx.example=items.find(rec=>rec.v==='jHECsr9GCs8');
    ctx.pool=pool;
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
assert.equal(archive.stats.extra, packed.size);
assert.equal(archive.stats.bytes, bytes);
assert.equal(archive.stats.extraRows, rows);
assert.equal(archive.stats.extraWords, words);
assert.deepEqual(directory.stats,archive.stats);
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
evaluate(`
  const corpus=[],vids=[example.v,chesky.v];
  packedRecords.push(example,chesky);surfacePools.push(pool,cheskyPool);
`);
const search=evaluate('quoteSearch');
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
function makeWorker(unavailable=new Set()){
  const worker = createContext({
    TextDecoder, Blob, Response, DecompressionStream, performance, setTimeout, console,
    fetch: async path => unavailable.has(path) ? new Response(null,{status:404}) : new Response(read(path)),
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
const parts=archive.parts.filter(part=>part.docs.some(([v])=>v===hit.v||v===leadership.v));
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
assert.deepEqual(reply().result,{fault:false});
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
const missing=parts.find(part=>!part.docs.some(([v])=>v===hit.v));
assert.ok(missing,'Partial-load fixture needs another pack besides the search example');
worker=makeWorker(new Set(['./transcripts/'+missing.file+'.bin']));
await send('init',init);
assert.deepEqual(reply().result,{fault:true});
assert.ok(workerMessages.some(m=>m.id===id&&m.progress?.[0]===parts.length));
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

const workspace=text('workspace.js');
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
 function esc(s){return s.replaceAll('<','&lt;').replaceAll('>','&gt;')}
 function norm(s){return s.replace(/[^a-z]/gi,'')}
 function searchArchive(q,{scope,exact,limit},browse){
  assert.equal(limit,45);
  assert.equal(browse,true);
  calls.push([q,scope,exact]);
  const result=q==='No match'?[]:[{v:'example',a:1,b:2,kind:'exact'}];
  return archiveSearchable?remoteReply(result):result
 }
 function card(){return '<article></article>'}
 function show(){}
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
 localStorage.setItem(scriptStorageKey,'not JSON');
 assert.equal(readScriptState().submitted,null);
 assert.equal(readScriptState().text,'');
})()`,scriptContext);
console.log('Script Lab draft, submitted filters, beat summary and added-state checks passed.');

const savedClip = {v:'missing',q:'A saved quote',a:4,b:7,t:4,beat:'Opening'};
const availableClip = {...savedClip,v:'available'};
const panel = {};
let reviewed, exported;
const saved = createContext({
  cut:[savedClip,availableClip],tab:0,selected:0,db:{available:{title:'Available interview',channel:'Available channel'}},
  document:{querySelectorAll:()=>[],createElement:()=>({click(){}})},
  $:()=>panel,packedVideos:new Set(),renderSelection:c=>{reviewed=c},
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
await runInContext('show(undefined,0)',saved);
assert.match(panel.innerHTML,/Audition/);
runInContext('download()',saved);
assert.deepEqual(exported.map(({video_id,title,url,words,start,end})=>({video_id,title,url,words,start,end})),[
  {video_id:'missing',title:'Source unavailable',url:null,words:'A saved quote',start:4,end:7},
  {video_id:'available',title:'Available interview',url:'https://www.youtube.com/watch?v=available',words:'A saved quote',start:4,end:7}
]);
runInContext('cut=[]; download()',saved);
assert.deepEqual(exported,[]);
console.log('Validated rendering and exporting saved cuts with unavailable sources.');

const batch=text('batch.js'),batchContext=createContext({assert});
await runInContext(`(async()=>{
 const quoteQueue=[{query:'First quote'},{query:'Second quote'}];
 let tab=1,queueIndex=0,batchActive=true,batchExact=true,reviewSequence=0;
 let lastVoice='',lastSource='',lastSearch='',lastExact=false;
 let searches=0,disconnected=0,finish,fail;
 const fields=Object.fromEntries(['results','reader','panel'].map(id=>[id,{
  content:'Previous quote',replaceChildren(){this.content=''}
 }]));
 Object.assign(fields,{batchDialog:{close(){}},q:{},exact:{},speaker:{},source:{}});
 fields.reader.readerResize={disconnect(){disconnected++}};
 const $=id=>fields[id];
 function updateQueueBar(){}
 function librarySearch(){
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
