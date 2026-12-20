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
const ctx = createContext({TextDecoder, performance, setTimeout, window:{}, db, tracks, bank, speakerPilot, spans, archive});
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
const workspace=text('workspace.js');
const variants=workspace.slice(workspace.indexOf('function variants('),workspace.indexOf('function nearby('));
const selection=workspace.slice(workspace.indexOf('function selectionFor('),workspace.indexOf('// Some static hosts'));
const clipTiming=workspace.slice(workspace.indexOf('function atOffset('),workspace.indexOf('function scopeOK('));
evaluate(`
  const nearCache=new Map(),corpus=[],vids=[example.v],lookup=new Map(),wordCache=new Map(),assets=[];
  const norm=s=>s.toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ').trim();
  const inSource=(v,src)=>!src||v===src;
  ${variants}
  ${selection}
  {const pool=[];${clipTiming}
   Object.assign(globalThis,{atOffset,trackWords,locate})
  }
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
evaluate(text('batch.js'));
evaluate(`
 archiveLoading=Promise.resolve(true);
 for(const rec of [example,chesky])db[rec.v]??={title:rec.v,channel:''};
 const assetFor=()=>null,url=()=>null;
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
const reader=text('reader.js');
const searchResults=reader.slice(reader.indexOf('function hitType('),reader.indexOf('// A clip'));
assert.equal(evaluate(`
 (() => {
  const elements=new Map(),activeButton={setAttribute(){},removeAttribute(){}};
  const $=id=>{if(!elements.has(id))elements.set(id,{value:'',querySelector:()=>activeButton,setAttribute(){}});return elements.get(id)};
  const document={body:{classList:{remove(){},toggle(){},contains(){return false}}}};
  const iconButton=()=>'',glyph=()=>'',esc=s=>s,stamp=()=>'',voiceText=()=>'';
  const refreshVoiceButton=()=>{},syncBatchSearch=()=>{},clearTimeout=()=>{};
  let searchDelay,selected=0,trimmedEnd=1.5;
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
console.log(`Validated ${bounds.size} videos, ${archive.parts.length} caption packs and ${fragments} speaker ranges. Exact search, typo matching and boundary checks passed.`);
