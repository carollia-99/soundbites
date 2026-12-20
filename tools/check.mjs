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
console.log(`Validated ${bounds.size} videos, ${archive.parts.length} caption packs and ${fragments} speaker ranges. Exact search, typo matching and boundary checks passed.`);

const workerMessages=[];
let unavailable=false;
const worker = createContext({
  TextDecoder, Blob, Response, DecompressionStream, performance, setTimeout, console,
  fetch: async path => unavailable ? new Response(null,{status:404}) : new Response(read(path)),
  importScripts: (...files) => files.forEach(file=>runInContext(text(file),worker)),
  postMessage: message=>workerMessages.push(structuredClone(message))
});
worker.self=worker;
runInContext(text('index-worker.js'),worker);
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
await send('searchMany',{queries:[phrase,'zzqqzzqq'],options:{...options,brief:true}});
assert.deepEqual(reply().result.map(r=>r.matches.length),[1,0]);
await send('searchMany',{queries:[],options});
assert.deepEqual(reply().result,[]);
const abortedId=++id;
const pending=send('searchMany',{queries:[phrase],options},abortedId);
await send('abort',null,abortedId);
await pending;
assert.ok(!workerMessages.some(m=>m.id===abortedId),'Aborted jobs should not send a result');
unavailable=true;
await send('init',init);
assert.equal(reply().error,'HTTP 404');
console.log('Validated archive worker progress, search parity, transcript retrieval, batch cancellation and load failures.');

const workspace=text('workspace.js');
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
for (const [start,end] of [['let reviewSequence=', 'function pick('], ['function download(', 'const assets=']]) {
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
