// Keep the original and expanded caption sources compressed on disk.
const db={},tracks={};
async function readCore(name){
 const path='./'+name+'.bin';
 for(let i=0;i<3;i++){
  try{
   const r=await fetch(path,{cache:i?'reload':'default'});
   if(!r.ok)throw Error('HTTP '+r.status);
   const buf=new Uint8Array(await r.arrayBuffer());
   if(buf[0]===31&&buf[1]===139){
    return await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
   }
   return JSON.parse(new TextDecoder().decode(buf))
  }catch(e){if(i===2)throw e}
 }
}
function loadModule(src){
 return new Promise((resolve,reject)=>{const tag=document.createElement('script');tag.src=src;tag.onload=resolve;tag.onerror=reject;document.body.append(tag)})
}
(async()=>{
 const note=document.getElementById('archiveState');
 note.hidden=false;note.textContent='Loading the library…';
 const menu=document.querySelector('nav');menu.inert=true;
 try{
  const [catalog,voices,...captions]=await Promise.all(['library','speaker-map','track0','track1','track2','track3'].map(readCore));
  installSpeakerMap(voices);
  Object.assign(db,catalog);Object.assign(tracks,...captions);
  await loadModule('northwood.js');await loadModule('workspace.js');menu.inert=false
 }catch(e){
  console.error(e);note.hidden=false;note.classList.add('action');note.textContent='Couldn’t load the library. Retry';note.onclick=()=>location.reload();
 }
})();
