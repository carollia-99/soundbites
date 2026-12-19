// Some static hosts return the entire MP4 without byte-range support.
// Buffer only the short preview excerpts so native seek and resume work there too.
const previewSources=new Map();
async function previewSource(video,path,isCurrent=()=>video.isConnected){
 let src=previewSources.get(path);
 if(!src){
  try{
   const response=await fetch(path);
   if(!response.ok)throw new Error('Could not load preview');
   const data=await response.blob();
   if(!isCurrent())return;
   src=previewSources.get(path)||URL.createObjectURL(data)
  }catch{if(isCurrent())video.src=path;return}
 }
 previewSources.delete(path);previewSources.set(path,src);
 if(previewSources.size>4){
  const oldest=previewSources.keys().next().value;
  URL.revokeObjectURL(previewSources.get(oldest));previewSources.delete(oldest)
 }
 video.src=src
}
