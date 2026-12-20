// One positional index per page. Each recording is separated by an unused token,
// so neither exact searches nor proximity windows can span two sources.
function buildQuoteIndex(){
 const records=corpus.concat(packedRecords);
 const {dictionary,posts,recordAt,idAt,chars,size}=positionalData(records);
 const punctuation=dictionary.get('');
 const common=new Set('the that this then she and her for from is are its he you our was who out just but can about with not have has had would could should like actually now like well you know really something been very into what when your all one how they these that his their there'.split(' '));
 const cache=new Map();
 function alternatives(word){
  if(cache.has(word))return cache.get(word);
  const id=dictionary.get(word),others=[];
  if(id)others.push(id);
  if(word.length>=4&&!common.has(word)){
   for(const candidate of variants(word,dictionary)){
    const key=dictionary.get(candidate);
    if(key&&key!==id)others.push(key)
   }
  }
  if(cache.size>40000)cache.clear();
  cache.set(word,others);return others
 }
 const normalizeContractions=q=>norm(q.toLowerCase().replace(/\b(it|that|there|what|here|he|she|everything|how|where|who)['’]s\b/g,'$1 is').replace(/\b(you|we|they)['’]re\b/g,'$1 are').replace(/\bi['’]m\b/g,'i am').replace(/\b(let)['’]s\b/g,'$1 us'));
 function rank(input,scope,exact,limit,src){
  const z=norm(input);if(!z)return [];
  const words=z.split(' '),results=new Map(),cap=Math.max(30,limit*3);
  const matchesSource=src?new Set(vids.filter(v=>inSource(v,src))):null;
  const keep=(i,j,base,type)=>{
   const rec=recordAt(i);
   if(!rec||j>rec.lastToken||i<rec.startToken||(matchesSource&&!matchesSource.has(rec.v)))return;
   if(!inGroup(rec.v,scope))return;
   if(rec.packed){
    const a=i-rec.startToken,b=j-rec.startToken,span=speakerAt(rec.v,a,b);
    if(!groupMap.has(scope)&&!nameMatches(span?speakerPilot.names[span[2]]:'',scope,span?.[3]))return;
    const phrase=norm(surface(rec,a,b)),time=packedTime(rec,a,false);
    let score=base+(span?(isInferred(span[3])?1:2):0);
    if(type!=='exact'&&/\b(no|not|never|isnt|wasnt|dont|didnt|cant)\b/.test(phrase)&&!/(^| )(no|not|never|isnt|wasnt|dont|didnt|cant)( |$)/.test(z))score-=12;
    const prev=results.get(i);
    if(!prev||prev.score<score)results.set(i,{rec,phrase,type,score,time,i,j});
    return
   }
   const row=atOffset(rec,chars[i]),end=atOffset(rec,chars[j]),time=rec.rows[row][0]/1000;
   let speaker=rec.name||rec.rows[row][3]||'';
   if(!rec.name&&speaker)for(let r=row+1;r<=end;r++)if(rec.rows[r][3]!==speaker||rec.rows[r][5]!==rec.rows[row][5]){speaker='';break}
   if(!groupMap.has(scope)&&!nameMatches(speaker,scope,speaker?rec.rows[row][4]:undefined))return;
   let score=base+(rec.asset?6:0)+(speaker?2:0);
   const phrase=rec.text.slice(chars[i]+1,chars[j+1]||-1);
   if(type!=='exact'){
    if(/\b(no|not|never|isnt|wasnt|dont|didnt|cant)\b/.test(phrase)&&!/(^| )(no|not|never|isnt|wasnt|dont|didnt|cant)( |$)/.test(z))score-=12;
    const message=rec.rows.slice(row,end+1).map(r=>r[2]).join(' ');
    if(/>>|[.?!]\s+[-–—]\s/.test(message)||rec.rows[end][3]!==rec.rows[row][3])score-=9
   }
   const old=results.get(i);
   if(!old||old.score<score)results.set(i,{rec,pos:chars[i],phrase,type,score,time,i,j})
  };
  function contiguous(tokens,loose,score,type){
   if(!tokens.length)return;
   const groups=tokens.map(w=>loose?alternatives(w):dictionary.has(w)?[dictionary.get(w)]:[]);
   if(groups.some(g=>!g.length))return;
   let anchor=0,freq=Infinity;
   groups.forEach((a,k)=>{const count=a.reduce((s,id)=>s+posts[id].length,0);if(count<freq){anchor=k;freq=count}});
   let count=0;
   for(const key of groups[anchor]){
   positions:for(const p of posts[key]){
     let i=p,j=p,changes=Number(key!==dictionary.get(tokens[anchor]));
     for(let k=anchor-1;k>=0;k--){
      let id;do{id=idAt(--i)}while(id===punctuation);
      if(!groups[k].includes(id))continue positions;
      if(id!==dictionary.get(tokens[k]))changes++
     }
     for(let k=anchor+1;k<tokens.length;k++){
      let id;do{id=idAt(++j)}while(id===punctuation);
      if(!groups[k].includes(id))continue positions;
      if(id!==dictionary.get(tokens[k]))changes++
     }
     if(loose&&!changes)continue;
     if(changes>Math.max(2,Math.ceil(tokens.length*.4)))continue;
     keep(i,j,score-changes*2,type);
     if(++count>=cap&&results.size>=cap&&freq>5000)break positions
    }
   }
  }
  contiguous(words,false,120,'exact');
  if(!exact&&words.length<=160&&results.size<limit*2){
   const expanded=normalizeContractions(input);
   if(expanded!==z)contiguous(expanded.split(' '),false,106,'near');
   contiguous(words,true,104,'near');
   const terms=[...new Set(words.filter(w=>w.length>2&&!common.has(w)))];
   if(terms.length>=2&&terms.length<=30&&results.size<limit*2){
    const tokenGroups=terms.map(alternatives);
    if(tokenGroups.every(a=>a.length)){
     const frequency=a=>a.reduce((s,id)=>s+posts[id].length,0);
     const anchor=tokenGroups.reduce((a,b)=>frequency(a)<frequency(b)?a:b);
     const matchIds=new Map();
     tokenGroups.forEach((a,g)=>a.forEach(id=>{if(!matchIds.has(id))matchIds.set(id,g)}));
     const width=words.length+7;
     let kept=0;
     for(const key of anchor){
      for(const p of posts[key]){
       const rec=recordAt(p);
       if(!inGroup(rec.v,scope)||(matchesSource&&!matchesSource.has(rec.v)))continue;
       const lo=Math.max(p-width,rec.startToken),hi=Math.min(p+width,rec.lastToken);
       const closest=new Int32Array(terms.length);
       let count=0;
       for(let k=lo;k<=hi;k++){
        const g=matchIds.get(idAt(k));if(g===undefined)continue;
        if(!closest[g])count++;
        if(!closest[g]||Math.abs(k-p)<Math.abs(closest[g]-p))closest[g]=k
       }
       if(count!==terms.length)continue;
       let i=Math.min(...closest),j=Math.max(...closest);
       if(j-i>=width)continue;
       let misses=0,swaps=0;
       for(let g=0;g<terms.length;g++){
        if(idAt(closest[g])!==dictionary.get(terms[g]))misses++;
        if(g>0&&closest[g]<closest[g-1])swaps++
       }
       if(misses>Math.max(1,Math.floor(terms.length*.6)))continue;
       keep(i,j,91-2*(j-i+1-terms.length)-misses*3-swaps*12,'near');
       if(++kept>=cap&&results.size>=cap)break
      }
     }
    }
   }
   // Separate clauses are independent partial results, never a fabricated quote.
   if(![...results.values()].some(x=>x.score>=96)&&words.length>=4){
    let clauses=input.split(/[,;.!?…|\n]+/).map(x=>x.trim().replace(/^(?:(?:oh|um|uh|like|yeah|well)\s+)+/i,'')).filter(Boolean);
    if(clauses.length===1&&words.length>=6){
     const split=words.findIndex((w,i)=>i>=3&&i<=words.length-3&&/^(this|that|its|we|you|they)$/.test(w));
     if(split>0)clauses=[words.slice(0,split).join(' '),words.slice(split).join(' ')]
    }
    if(clauses.length>1){
     for(const clause of clauses){
      const tokens=norm(clause).split(' ');
      if(tokens.length<2||!tokens.some(w=>w.length>2&&!common.has(w)))continue;
      contiguous(tokens,false,86,'partial');
      const uncontracted=normalizeContractions(clause).replace(/^its /,'it is ');
      if(uncontracted!==norm(clause))contiguous(uncontracted.split(' '),false,86,'partial')
     }
    }
    if(!results.size){
     const len=Math.min(6,Math.max(3,Math.ceil(words.length*.55)));
     for(let i=0;i<=words.length-len;i++){
      const chunk=words.slice(i,i+len);
      if(chunk.filter(w=>w.length>2&&!common.has(w)).length>=2)contiguous(chunk,false,53,'partial')
     }
    }
   }
  }
  const choices=[],seen=new Map();
  for(const h of [...results.values()].sort((a,b)=>b.score-a.score||a.i-b.i)){
   const prev=seen.get(h.rec.v)||[];
   if(prev.some(x=>x.rec===h.rec?x.i<=h.i&&x.j>=h.j&&x.type!==h.type:Math.abs(h.time-x.time)<2.5&&x.phrase===h.phrase))continue;
   prev.push(h);seen.set(h.rec.v,prev);choices.push(h);if(choices.length>=limit)break
  }
  return choices
 }
 // Materialize just the relevant caption rows during large exports.
 function compact(h,q){
  const {rec,pos,phrase}=h,first=atOffset(rec,pos),end=atOffset(rec,pos+phrase.length-1);
  const base=rec.offsets[first],key='@temporary';
  const mini={v:rec.v,asset:rec.asset,name:rec.name,id:key,rows:rec.rows.slice(first,end+1),offsets:rec.offsets.slice(first,end+1).map(o=>o-base),text:rec.text.slice(base,pos+phrase.length+1)};
  const clip=locate(mini,pos-base,phrase,q);wordCache.delete(key);
  delete clip.from;delete clip.to;delete clip.context;
  clip.track=rec.id;clip.kind=h.type;
  return clip
 }
 function search(q,{scope='',exact=false,limit=50,source='',brief=false}={}){
  const ranked=rank(q,scope,exact,limit*2,source),out=[],bySource=new Map();
  for(const h of ranked){
   const c=h.rec.packed?packedClip(h.rec,h.i-h.rec.startToken,h.j-h.rec.startToken,q,h.type,brief):brief?compact(h,q):locate(h.rec,h.pos,h.phrase,q);c.kind=h.type;
   const prev=bySource.get(c.v)||[];
   if(c.kind==='near'&&prev.some(x=>x.kind!=='near'&&x.a-.65<=c.a&&x.b+.65>=c.b))continue;
   if(prev.some(x=>x.track!==c.track&&Math.abs(x.a-c.a)<2.5&&norm(x.q)===norm(c.q)))continue;
   prev.push(c);bySource.set(c.v,prev);out.push(c);if(out.length>=limit)break
  }
  return out
 }
 return {search,size:size-records.length-1}
}
let quoteEngine;
function quoteSearch(query,options){
 if(!quoteEngine)quoteEngine=buildQuoteIndex();
 return quoteEngine.search(query,options)
}
