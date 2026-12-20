const norm=s=>s.toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const wordCache=new Map(),nearCache=new Map();
function variants(w,dictionary=vocabulary){
 if(nearCache.has(w))return nearCache.get(w);
 const out=new Set([w]);
 if(w.length>=4&&w.length<=35&&/^[a-z]+$/.test(w)){
  const add=s=>{if(dictionary.has(s))out.add(s)};
  for(let i=0;i<=w.length;i++){
   let a=w.slice(0,i),b=w.slice(i);
   if(b)add(a+b.slice(1));
   if(b.length>1)add(a+b[1]+b[0]+b.slice(2));
   for(const c of 'abcdefghijklmnopqrstuvwxyz'){add(a+c+b);if(b)add(a+c+b.slice(1))}
  }
 }
 nearCache.set(w,out);return out
}

function atOffset(rec,x){
 let lo=0,hi=rec.offsets.length;
 while(lo+1<hi){const m=(lo+hi)>>1;if(rec.offsets[m]<=x)lo=m;else hi=m}
 return lo
}
function trackWords(rec){
 if(wordCache.has(rec.id))return wordCache.get(rec.id);
 let words=[],starts=[];
 rec.rows.forEach(([t,d,p,n,basis,spanId],i)=>{
  starts.push(words.length);
  const tokens=(p.match(/\S+/g)||[]).flatMap(s=>norm(s).includes(' ')?s.split(/[^a-zA-Z0-9’']+/).filter(Boolean):[s]),span=Math.max(1,Math.min(d,(rec.rows[i+1]?.[0]??Infinity)-t));
  tokens.forEach((w,j)=>{
   let a=(t+span*j/tokens.length)/1000,b=(t+span*(j+1)/tokens.length)/1000;
   words.push({w,a,b,n:n||'',key:norm(w),...(rec.packed?identity(rec.v,words.length,words.length):basis?{basis,span:spanId}:{})})
  })
 });
 const o={words,starts};wordCache.set(rec.id,o);if(wordCache.size>5)wordCache.delete(wordCache.keys().next().value);return o
}
function clipFrom(rec,from,to,beat){
 const {words}=trackWords(rec),a=words[from],b=words[to],v=rec.v;
 const q=words.slice(from,to+1).map(w=>w.w).join(' '),start=+a.a.toFixed(3),end=+Math.max(b.b,a.a+.05).toFixed(3);
 const near=pool.find(c=>c.v===v&&Math.abs(c.a-start)<2.5&&norm(c.q)===norm(q));
 const ref=rec.asset||assets.find(r=>r.v===v&&r.origin<=start&&r.end>=end);
 let n=near?.n||a.n||rec.name||'';
 if(n&&!near&&!rec.name&&!rec.packed&&words.slice(from,to+1).some(w=>w.n!==n||w.span!==a.span))n='';
 return {v,n,...(rec.packed?identity(rec.v,from,to):n&&a.basis&&!near?{basis:a.basis}:{}),t:ref?.t??start,a:start,b:end,q,beat,raw:!ref,track:rec.id,from,to,context:words.slice(Math.max(0,from-16),to+17).map(w=>w.w).join(' ')}
}
function locate(rec,pos,phrase,beat){
 let i=atOffset(rec,pos),{words,starts}=trackWords(rec),j=starts[i],skip=rec.text.slice(rec.offsets[i]+1,pos+1).trim().split(/\s+/).filter(Boolean).length;
 while(j<words.length-1&&(skip>0||!words[j].key)){if(words[j].key)skip-=words[j].key.split(' ').length;j++}
 let k=j,count=phrase.split(' ').length;
 while(k<words.length-1&&(count-=words[k].key?words[k].key.split(' ').length:0)>0)k++;
 return clipFrom(rec,j,k,beat)
}

function inSource(v,src){return !src||(src==='a16z'?/^(a16z|speedrun)/i.test(db[v].channel):v===src)}
function match(q,scope='',exact=false,limit=30,source='',browseScope=scope,request){
 const key=personKey(q),isGroup=groupMap.has(scope);
 const available=request?.available;
 if(!key){
  if(isGroup||!scope)return browseMatches('',scope,source,limit,false,browseScope,available);
  return browseVoices(scope,source,limit,available)
 }
 if(!exact&&!scope&&!source&&(personMap.has(key)||(key.includes(' ')&&groupMap.has('#'+key)))){
  const directory=browseMatches(q,scope,source,limit,false,browseScope,available);
  if(directory.length)return directory
 }
 const fallback=matches=>matches.length||exact?matches:browseMatches(q,scope,source,limit,true,browseScope,available);
 const matches=quoteSearch(q,{scope,exact,limit,source},request);
 return matches instanceof Promise?matches.then(fallback):fallback(matches)
}

// One positional index per page. Each recording is separated by an unused token,
// so neither exact searches nor proximity windows can span two sources.
function buildQuoteIndex(index){
 const records=corpus.concat(packedRecords);
 const {dictionary,posts:basePosts,recordAt,idAt:baseIdAt,chars,size,cutoff}=positionalData(records,index);
 const punctuation=dictionary.get('');
 const negation=/\b(no|not|never|isnt|wasnt|dont|didnt|cant)\b/;
 const negatives=index?[...dictionary].filter(([word])=>negation.test(word)).map(([,id])=>id):[];
 function lowerBound(p,start){
  let l=0,r=p.length;
  while(l<r){const m=(l+r)>>>1;if(p[m]<start)l=m+1;else r=m}
  return l
 }
 function contains(posts,id,start,end=start){
  const p=posts[id];return p&&p[lowerBound(p,start)]<=end
 }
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
 function* rank(input,scope,exact,limit,src,posts,available){
  const z=norm(input);if(!z)return [];
  const words=z.split(' '),results=new Map(),cap=Math.max(30,limit*3);
  const penalize=!negation.test(z);
  const matchesSource=src?new Set(vids.filter(v=>inSource(v,src))):null;
  const idAt=(i,ids,skipPunctuation=false)=>{
   if(!index||i<cutoff)return baseIdAt(i);
   if(skipPunctuation&&contains(posts,punctuation,i))return punctuation;
   return ids.find(id=>contains(posts,id,i))||0
  };
  const keep=(i,j,base,type)=>{
   const rec=recordAt(i);
   if(!rec||j>rec.lastToken||i<rec.startToken||(matchesSource&&!matchesSource.has(rec.v)))return;
   if(!inGroup(rec.v,scope))return;
   if(rec.packed){
    if(available&&!available(rec.v))return;
    const a=i-rec.startToken,b=j-rec.startToken,span=speakerAt(rec.v,a,b);
    if(!groupMap.has(scope)&&!nameMatches(span?speakerPilot.names[span[2]]:'',scope,span?.[3]))return;
    const phrase=index?'':norm(surface(rec,a,b)),time=index?0:packedTime(rec,a,false);
    let score=base+(span?(isInferred(span[3])?1:2):0);
    if(type!=='exact'&&penalize&&(index?negatives.some(id=>contains(posts,id,i,j)):negation.test(phrase)))score-=12;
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
    if(penalize&&negation.test(phrase))score-=12;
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
      let id;do{id=idAt(--i,groups[k],true)}while(id===punctuation);
      if(!groups[k].includes(id))continue positions;
      if(id!==dictionary.get(tokens[k]))changes++
     }
     for(let k=anchor+1;k<tokens.length;k++){
      let id;do{id=idAt(++j,groups[k],true)}while(id===punctuation);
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
  if(index)yield [...words.map(w=>dictionary.get(w)),...(words.length>1?[punctuation]:[])];
  contiguous(words,false,120,'exact');
  if(!exact&&words.length<=160&&results.size<limit*2){
   const expanded=normalizeContractions(input);
   if(index)yield [...words.flatMap(alternatives),...expanded.split(' ').map(w=>dictionary.get(w)),
    dictionary.get('it'),dictionary.get('is'),punctuation,...(penalize?negatives:[])];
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
     const groupIds=tokenGroups.map((ids,g)=>ids.filter(id=>matchIds.get(id)===g));
     const width=words.length+7;
     let kept=0;
     for(const key of anchor){
      for(const p of posts[key]){
       const rec=recordAt(p);
       if(!inGroup(rec.v,scope)||(matchesSource&&!matchesSource.has(rec.v)))continue;
       const lo=Math.max(p-width,rec.startToken),hi=Math.min(p+width,rec.lastToken);
       const closest=new Int32Array(terms.length);
       let count=0;
       if(index){
        for(let g=0;g<groupIds.length;g++){
         let best=Infinity,candidate=0;
         for(const id of groupIds[g]){
          const positions=posts[id],near=lowerBound(positions,p);
          for(let n=near-1;n<=near;n++){
           const k=positions[n],distance=Math.abs(k-p);
           if(k>=lo&&k<=hi&&(distance<best||distance===best&&k<candidate)){best=distance;candidate=k}
          }
         }
         if(candidate){closest[g]=candidate;count++}
        }
       }else for(let k=lo;k<=hi;k++){
        const g=matchIds.get(baseIdAt(k));if(g===undefined)continue;
        if(!closest[g])count++;
        if(!closest[g]||Math.abs(k-p)<Math.abs(closest[g]-p))closest[g]=k
       }
       if(count!==terms.length)continue;
       let i=Math.min(...closest),j=Math.max(...closest);
       if(j-i>=width)continue;
       let misses=0,swaps=0;
       for(let g=0;g<terms.length;g++){
        if(idAt(closest[g],tokenGroups[g])!==dictionary.get(terms[g]))misses++;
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
  const mini={v:rec.v,asset:rec.asset,name:rec.name,id:key,rows:rec.rows.slice(first,end+2),offsets:rec.offsets.slice(first,end+2).map(o=>o-base),text:rec.text.slice(base,pos+phrase.length+1)};
  const clip=locate(mini,pos-base,phrase,q);wordCache.delete(key);
  delete clip.from;delete clip.to;delete clip.context;
  clip.track=rec.id;clip.kind=h.type;
  return clip
 }
 function* clips(ranked,q,limit,brief){
  const out=[],bySource=new Map();
  for(let i=0;i<ranked.length;i++){
   const h=ranked[i];
   let c=h.rec.packed?packedClip(h.rec,h.i-h.rec.startToken,h.j-h.rec.startToken,q,h.type,brief):brief?compact(h,q):locate(h.rec,h.pos,h.phrase,q);
   if('brief' in c)c=yield {clip:c,i};
   c.kind=h.type;
   const prev=bySource.get(c.v)||[];
   if(c.kind==='near'&&prev.some(x=>x.kind!=='near'&&x.a-.65<=c.a&&x.b+.65>=c.b))continue;
   if(prev.some(x=>x.track!==c.track&&Math.abs(x.a-c.a)<2.5&&norm(x.q)===norm(c.q)))continue;
   prev.push(c);bySource.set(c.v,prev);out.push(c);if(out.length>=limit)break
  }
  return out
 }
 function search(q,{scope='',exact=false,limit=50,source='',brief=false}={},request){
  const posts=index?Object.create(basePosts):basePosts;
  const ranked=rank(q,scope,exact,limit*2,source,posts,request?.available);
  if(!index)return clips(ranked.next().value,q,limit,brief).next().value;
  return (async()=>{
   let step=ranked.next();
   while(!step.done){
    await index.prepare(step.value,posts);
    step=ranked.next()
   }
   const picks=clips(step.value,q,limit,brief);
   let prefetched=0;
   let pick=picks.next();
   while(!pick.done){
    if(pick.value.i>=prefetched){
     prefetched=pick.value.i+8;
     for(const {rec} of step.value.slice(pick.value.i,prefetched))if(rec.packed)request.prefetch(rec.v)
    }
    pick=picks.next(await request.materialize(pick.value.clip))
   }
   return pick.value
  })()
 }
 return {search,size:size-records.length-1}
}
let quoteEngine;
function quoteSearch(query,options,request){
 if(!quoteEngine)quoteEngine=buildQuoteIndex();
 return quoteEngine.search(query,options,request)
}
