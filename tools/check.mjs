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
assert.equal(checkedCaptions.size,repairedCaptions.size);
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
const workspace=text('workspace.js');
const reader=text('reader.js');
const variants=workspace.slice(workspace.indexOf('function variants('),workspace.indexOf('function nearby('));
ctx.recovered=checkedCaptions.get('m6FQpm_kV4o');
ctx.gary=checkedCaptions.get('blcSjQ6Lu8M');
evaluate(`
  const nearCache=new Map(),corpus=[],vids=[example.v,gary.v];
  const norm=s=>s.toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ').trim();
  const inSource=(v,src)=>!src||v===src;
  const lookup=new Map([[recovered.v,recovered]]),wordCache=new Map(),assetFor=()=>null;
  ${variants}
  ${workspace.slice(workspace.indexOf('function atOffset('),workspace.indexOf('function clipFrom('))}
  ${workspace.slice(workspace.indexOf('function sameSavedPassage('),workspace.indexOf('// Some static hosts'))}
  ${reader.slice(reader.indexOf('function inTranscript('),reader.indexOf('function readerSource('))}
  packedRecords.push(example,chesky,gary);surfacePools.push(pool,cheskyPool,gary.pool);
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

const scriptContext=createContext({assert});
runInContext(`
 const fields=Object.fromEntries(['results','panel','scriptEmpty','findTakes','scriptStale','scriptStatus','refreshTakes'].map(id=>[id,{replaceChildren(){}}]));
 const $=id=>fields[id],document={body:{classList:{remove(){}}}};
 const localStorage=new Map();
 localStorage.getItem=key=>localStorage.get(key);
 localStorage.setItem=(key,value)=>localStorage.set(key,value);
 const cut=[],calls=[];
 let hits=[],tab=2,selected=-1,swap=-1;
 const save=()=>{},toast=()=>{};
 fields.results.querySelector=()=>({contains:()=>false});
 function esc(s){return s.replaceAll('<','&lt;').replaceAll('>','&gt;')}
 function norm(s){return s.replace(/[^a-z]/gi,'')}
 function match(q,speaker,exact){
  calls.push([q,speaker,exact]);
  return q==='No match'?[]:[{v:'example',track:'example',q:'A saved take',a:1,b:2,from:30,to:32,kind:'exact'}]
 }
 function card(){return '<article></article>'}
 function show(){}
 ${workspace.slice(workspace.indexOf('function add('),workspace.indexOf('function move('))}
 ${workspace.slice(workspace.indexOf('function sameSavedPassage('),workspace.indexOf('function hasSelectionRange('))}
 ${workspace.slice(workspace.indexOf('const scriptStorageKey='),workspace.indexOf('function go(t)'))}
 assert.equal(scriptState.text,'');
 updateScriptStatus();
 assert.equal(fields.scriptEmpty.hidden,false);
 assert.equal(fields.findTakes.disabled,true);
 script();
 assert.equal(scriptState.submitted,null);
 scriptState.text='An <example>\\r\\n\\nNo match';
 scriptState.speaker='=';
 scriptState.exact=true;
 script();
 assert.deepEqual(calls,[['An <example>','=',true],['No match','=',true]]);
 assert.match(fields.results.innerHTML,/1 of 2 beats matched/);
 assert.match(fields.results.innerHTML,/An &lt;example&gt;/);
 assert.equal(fields.scriptStale.hidden,true);
 scriptState.text='Edited draft';
 scriptState.exact=false;
 saveScriptState();
 scriptState=readScriptState();
 updateScriptStatus();
 renderScriptResults();
 assert.deepEqual(calls.slice(2),calls.slice(0,2));
 assert.equal(fields.scriptStatus.textContent,'Draft changed — find takes again');
 cut.push({...hits[0],a:1.25});
 assert.match(scriptAddAction(0),/Added.*Undo/);
 cut.pop();
 assert.match(scriptAddAction(0),/\\+ Add/);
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
`,scriptContext);
console.log('Script Lab draft, submitted filters, beat summary and added-state checks passed.');

const savedClip = {v:'missing',q:'A saved quote',a:4,b:7,t:4,beat:'Opening'};
const availableClip = {...savedClip,v:'available'};
const panel = {};
let reviewed, exported;
const saved = createContext({
  cut:[savedClip,availableClip],tab:0,selected:0,db:{available:{title:'Available interview',channel:'Available channel'}},
  document:{querySelectorAll:()=>[],createElement:()=>({click(){}})},
  $:()=>panel,renderSelection:c=>{reviewed=c},
  esc:String,clock:String,voiceText:()=>'',voiceProvenance:()=>null,isInferred:()=>false,url:v=>'https://www.youtube.com/watch?v='+v,
  Blob:class {constructor([body]) {exported=JSON.parse(body)}},
  URL:{createObjectURL:()=>''},setTimeout:()=>{}
});
for (const [start,end] of [['function show(', 'function pick('], ['function download(', 'const assets=']]) {
  runInContext(workspace.slice(workspace.indexOf(start),workspace.indexOf(end)),saved);
}
const cards=runInContext("cut.map(card).join('')",saved);
assert.match(cards,/Source unavailable.*A saved quote/);
assert.match(cards,/Available channel/);
runInContext('show(cut[0],0)',saved);
assert.match(panel.innerHTML,/Source unavailable/);
assert.equal(reviewed,undefined);
runInContext('show(cut[1],1)',saved);
assert.equal(reviewed,availableClip);
runInContext('show(undefined,0)',saved);
assert.match(panel.innerHTML,/Audition/);
runInContext('download()',saved);
assert.deepEqual(exported.map(({video_id,title,url,words,start,end})=>({video_id,title,url,words,start,end})),[
  {video_id:'missing',title:'Source unavailable',url:null,words:'A saved quote',start:4,end:7},
  {video_id:'available',title:'Available interview',url:'https://www.youtube.com/watch?v=available',words:'A saved quote',start:4,end:7}
]);
runInContext('cut=[]; download()',saved);
assert.deepEqual(exported,[]);
console.log('Validated rendering and exporting saved cuts with unavailable sources.');
