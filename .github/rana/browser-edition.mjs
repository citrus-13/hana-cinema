// Browser-only CAM. The shared catalog stays usable by AVPlayer and TV clients.
// This function is embedded in the static page and must be self-contained.
export function ranaEdition(){
 const candidate={"url":"https://archive.org/download/wonderhoy-rips-chiikawa-the-movie-the-secret-of-mermaid-island-2026-1080p-cam-v-/%5BWonderhoyRips%5D%20Chiikawa%20the%20Movie%20-%20The%20Secret%20of%20Mermaid%20Island%20(2026)%20%5B1080p%20CAM%20V1.1%5D%5BH.264%5D%5BAAC%5D%5BDual%20JPN%2BVIE%5D%5BENG%20Sub%5D.mkv","provider":"cam-v11","label":"V1.1 · 抢先版（无中字，有水印）","state":"ok","ms":3992,"checkedAt":1798495130612,"width":1998,"height":1080,"bitrate":0}
 const previous="https://hd.kuktxu.com/play/eXD5mKle/index.m3u8"
 const id='16e121821af4baf23c78'
 function desktopChrome(nav){
  return /Chrome\/\d+/.test(nav.userAgent)&&!/(Android|Mobile|Edg\/|OPR\/|iPhone|iPad)/.test(nav.userAgent)
   && !nav.userAgentData?.mobile && (!nav.userAgentData?.brands||nav.userAgentData.brands.some(b=>b.brand==='Google Chrome'))
 }
 function offer(film,parts,nav){
  if(film.id!==id||film.year!=='2026'||film.kind!=='电影'||film.doubanId!=='37868459'||!desktopChrome(nav))return parts
  const ep=parts?.[0],old=ep?.lines?.[0]
  // Retire this temporary option automatically when the catalog gains an alternative.
  if(parts?.length!==1||ep?.key!=='1'||ep.lines?.length!==1||old?.provider!=='23'||old.url!==previous)return parts
  return [{...ep,lines:[{...candidate},{...old,label:'中文字幕 · 抢先版（有广告）'}]}]
 }
 const fallback=(from,to)=>from?.url===candidate.url&&to?.url===previous
 function position(film,seconds,from,to){
  if(film.id!==id||!Number.isFinite(seconds)||seconds<=0)return seconds
  // Approximate common timeline after the theater introduction. Never skip
  // the opening on first play or carry the bonus scene into the shorter cut.
  if(from==='23'&&to===candidate.provider)return Math.min(seconds+68,6004)
  if(from===candidate.provider&&to==='23')return Math.max(0,Math.min(seconds-68,5872))
  return seconds
 }
 // The player ages a result to unknown after one day. Retry the preferred cut
 // on first play while keeping real local failures and user markings authoritative.
 function prefer(line,other,marked){
  return fallback(line,other)&&!marked&&line.ad!=='confirmed'&&line.state!=='bad'
 }
 return {offer,fallback,position,prefer}
}
