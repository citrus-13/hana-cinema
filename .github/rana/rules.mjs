import {episodeCuts} from './episode-cuts.mjs'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {compareLines} from './quality.mjs'

export const providers=JSON.parse(readFileSync(new URL('./providers.json',import.meta.url)))
export const charts=['movie','tv','fresh','showing','top250']
// Supplemental directories may only supply an independently screened
// second line for a known title. They cannot introduce new titles.
export const standbyProviders=JSON.parse(readFileSync(new URL('./standby-providers.json',import.meta.url)))
export const allProviders=[...providers,...standbyProviders]
export const isStandbyProvider=n=>standbyProviders.some(p=>String(p.line)===String(n))
const sourceHosts={
  ...Object.fromEntries(standbyProviders.map(p=>[p.line,p.hosts])),
  212:['mujizybf08.com'],
  8:['bfikuncdn.com'],12:['svip.ryiplay18.com','svip.ryiplay22.com','cdn1.ryplay1.com','cdn7.ryplay7.com','svip.ryplay14.com','cdn.ryplay10.com','cdn.ryplay11.com','cdn4.ryplay4.com','cdn9.ryplay9.com','svip.ryplay15.com','svip.ryplay16.com'],
  13:['play.ly166.com:65'],15:['vod1.maowushi.com','vod2.maowushi.com','vod.guoluche.com','vod.360zyx.vip'],
  41:['b2.bdzybf22.com','b3.bdzybf22.com','vod6.bdzybf11.com'],22:['hn.bfvvs.com'],23:['hd.kuktxu.com'],27:['play.maoyanplay.top'],
  25:['play.modujx10.com','play.modujx11.com','play.modujx12.com','play.modujx13.com','play.modujx15.com','play.modujx14.com','play.modujx16.com','play.modujx17.com'],
  10:['vod.ffzy-bofang.com']
}
export const segmentHosts=Object.fromEntries(standbyProviders.filter(p=>p.segments?.length).map(p=>[p.line,p.segments]))
export const allowedHosts=[...new Set(Object.values(sourceHosts).flat().map(x=>x.split(':')[0]).concat(['mujizybf00.com','mujizybf04.com','svs.gsfc.nasa.gov','images-assets.nasa.gov','video.blender.org','upload.wikimedia.org','distribution.bbb3d.renderfarming.net','tsb2.bdzybf22.com','tsb3.bdzybf22.com','kkzycdn.com','hnts.ymuuy.com','c.baisiweiting.com','bf.modujx10.com','bf.modujx11.com','bf.modujx13.com','bf.modujx14.com','bf.modujx15.com','bf.modujx16.com','bf.modujx17.com','ts1.yhzybf.com','v4.adfg8.vip','v11.adfg8.vip','v6.adfg8.vip']))]
export const digest=s=>createHash('sha256').update(s).digest('hex')
export const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'')
export const safeLabel=(s,n=140)=>String(s||'').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,n)
// Pin alternate encodes of these open films to the reviewed file, not just its host.
export const bunnyFallback='https://video.blender.org/object-storage/web_videos/6402b77c-b61f-4a06-96ca-c8420a2becf4-1080.mp4'
export const openFilms=new Map([
  ['https://upload.wikimedia.org/wikipedia/commons/c/c0/Big_Buck_Bunny_4K.webm','6b433fbf2493732e4c84'],
  ['https://upload.wikimedia.org/wikipedia/commons/a/a5/Spring_-_Blender_Open_Movie.webm','2d2427b05ea682a9abb2'],
  ['https://upload.wikimedia.org/wikipedia/commons/3/36/Cosmos_Laundromat_-_First_Cycle_-_Official_Blender_Foundation_release.webm','5b9ba72cf358710146a6'],
  ['https://upload.wikimedia.org/wikipedia/commons/0/02/Glass_Half_-_Blender_Open_Movie-full_movie.webm','d15dbb613bbf192a877b'],
])
// A public release can pin individual encodes from the original publisher.
const publicEditions=JSON.parse(readFileSync(new URL('./public-versions.json',import.meta.url)))
const reviewedMedia=new Map(Object.entries(publicEditions).flatMap(([id,edition])=>
 edition.media.map(([provider,hash])=>[hash,{id,provider,seconds:edition.seconds}])))
export const publicAlternates=new Map()
for(const [id,pin] of Object.entries(publicEditions)){
 const other=pin.standby
 if(!other)continue
 const commons=other.provider==='commons'&&/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/[a-f0-9]\/[a-f0-9]{2}\/[A-Za-z0-9_!.%-]+\.webm$/.test(other.url)
 const archive=other.provider==='archive'&&/^https:\/\/archive\.org\/download\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9%._-]+\.(?:mp4|webm)$/.test(other.url)&&
  new URL(other.url).href===other.url&&!/%(?!20|28|29)/i.test(other.url)&&
  Array.isArray(other.hosts)&&other.hosts.length>=1&&other.hosts.length<=3&&other.hosts.every(h=>/^dn[0-9]{6}\.(?:us|ca)\.archive\.org$/.test(h))
 if(!(commons||archive)||
    digest(other.url)!==other.hash||reviewedMedia.has(other.hash)||!Number.isSafeInteger(other.bytes)||other.bytes<=0)throw Error('invalid open release')
 publicAlternates.set(id,{...other,seconds:pin.seconds})
 reviewedMedia.set(other.hash,{id,provider:other.provider,seconds:pin.seconds,secondary:true})
}
export const reviewedFile=url=>typeof url==='string'&&reviewedMedia.get(digest(url))
export function reviewedFilm(f,eps){
 const pin=publicEditions[f.id]
 if(!pin||!f.credit||eps?.length!==1)return false
 const lines=eps[0].lines
 const extra=pin.standby&&lines.some(l=>l.provider===pin.standby.provider&&l.url===pin.standby.url)
 const identity=digest(JSON.stringify([f.title,f.year,f.kind,f.alias,f.poster,f.backdrop,f.credit,f.doubanId||'']))
 return (extra?pin.standby.identity:pin.identity)===identity&&lines.length===pin.media.length+Number(!!extra)&&
  pin.media.every(([p,h])=>lines.some(l=>l.provider===p&&digest(l.url)===h))
}
export const mediaOK=(s,p)=>{
 try{
  const file=reviewedFile(s)
  if(file)return file.provider===p
  if(p==='commons')return openFilms.has(s)
  if(String(p)==='0')return s===bunnyFallback||s==='https://video.blender.org/object-storage/web_videos/020223f7-9721-4288-afab-71594f8d2411-1608.mp4'
  if(String(p)==='212'&&!editionId(s))return false
  const u=new URL(s)
  // The legacy host is only used for episodes with an exact title and part binding.
  if(u.host==='play.modujx12.com'&&episodeBinding(s)?.provider!=='25'&&!pairBinding(s))return false
  return s.length<800&&s===u.href&&u.protocol==='https:'&&sourceHosts[p]?.includes(u.host)&&!u.username&&!u.password&&!/[?#@\\]/.test(s)&&/^\/[a-zA-Z0-9._/-]+\.m3u8$/i.test(u.pathname)
 }catch{return false}
}
const posterPatterns=[
 /^https:\/\/static\.tvmaze\.com\/uploads\/images\/medium_portrait\/[0-9]{1,6}\/[0-9]{1,10}\.jpg$/,
 /^https:\/\/(?:img\.bdzyimg1\.com|www\.mdzypic\.com)\/upload\/vod\/\d{8}-\d{1,2}\/[a-f0-9]{32}\.jpg$/i,
 /^https:\/\/image\.jinyingimg\.com\/cover\/[0-9a-f]{32,64}\.(?:jpe?g|png|webp)$/i,
 /^https:\/\/(?:img\d*\.doubanio\.com|ynztctv\.com|tu\.iqiyizyimg\.com|pic\.ry-pic\.com|ps\.ryzypics\.com|ry-pic\.com|www\.imgzy360\.com:7788|web\.feifeiacc\.vip)\/[a-zA-Z0-9._/-]+\.(?:jpe?g|png|webp)$/i
]
// Permit only the individually checked portraits on the video host.
const portraits=new Set([
 'c1013ac25101276a50802113209403c357b5517e4d5f4e049d3d140c06122d38',
 'df3ab87edae818996eb54449d856d68e5f63f1698ba560881001b4d8ab5af755',
 'b9c46805deb33bb995828b53801b404908b5fcf116eb9c18f2d5b4259747d0f1',
 '46814ae16d9f29054541a0b49a941287d8f45d343d90b5b777fdc5f0efe2301d',
 '0b29920942fd5bd061874c0445b96f62161f09e2ad73216065013914f30d0ecd',
 '25dda2bc8391a62c8986ca83b2c0281aa2bc9704b11b89dd176dcbb5103265df',
 '248e5cd807763bb1064ecdee15f7cb353f15b8023494cb83c8ce0b429547c5ca',
 '6295b5a4170194267396f5e61f84a3a0978961d1402a9da688dd55a88bf83f0b',
 '5f52b8e0c73dfb2c8c48f393169786523aa83a378968701455ea72b77ab77181',
 '5f2da36688dcb70ff8e49c0038d4cad0ec4cdc0c52b05fbeb8f2e126e26e09bf',
 '334088ce5355ff9c9ce326b286c4e77900ea57ad812c2f4aec5a8f5cc2ef092c',
 '0417546c51bb05bfddacc5c3351b61f7ab536712dd27032091cc5903b7fdbc4b',
 '251f6fd37f5ea1642bc5b0c4443e439a0e116078c4a4f2d5e38a0d3cf72aba77'])
const portraitURL=/^https:\/\/mujizybf09\.com\/(?:videos\/\d{6}\/\d{2}\/|poster\/)[a-f0-9]{24}\/poster2\.jpg$/
export const poster=s=>typeof s==='string'&&(posterPatterns.some(pattern=>pattern.test(s))||portraitURL.test(s)&&portraits.has(digest(s)))?s:''
const exclude=/预告|解说|花絮|片段|精华版|抢先|枪版|尝鲜|偷拍|试看|影评|插曲|泄露|伴奏|成人片|成人版|里番|无码|情色|伦理|写真集|短剧|漫剧|色情|AV女优|演唱会|高清版TC|(?:^|[\s【[(（-])(?:TC|TS|CAM|HDCAM|HDTC)(?:版|中字|\W|$)|https?:|www\.|微信|加群|下注|赌博|博彩|棋牌|娱乐城|vx[:：]/i
// Editions rejected during manual review must stay out on rediscovery.
const rejectedEditions=new Set(['15-4262','8-9704','13-22643','8-39459','13-28054','15-24029','15-16967','15-12684','13-41666'])
// These exact season aliases are translated titles. Never drop the filter
// for the title, genre, episodes, a new alias or a different release.
const seasonAliases=new Map([
 ['6037429',['15274','纸牌屋 第一季','2013','棋牌馆 / 众议院要人']],
 ['22523356',['15323','纸牌屋 第二季','2014','众议院要人 / 棋牌室']]
])
export const aliasSubjects=[...seasonAliases.keys()]
function reviewedAlias(row,num){
 const pin=seasonAliases.get(row.subjectId)
 return pin&&String(num)==='23'&&row.kind==='剧集'&&row.externalId===pin[0]&&
  row.title===pin[1]&&row.year===pin[2]&&row.alias===pin[3]&&
  ['凯文·史派西','罗宾·怀特'].every(name=>row.actors?.includes(name))&&
  row.episodes?.length===13&&row.episodes.every((e,i)=>e.key===String(i+1))
}
// The 170-part recut diverges by over 15 minutes in mid-season.
// Never combine its numbering with the original 167-part MBC series.
// https://content.mbc.co.kr/program/drama/2604769_64285.html
const longerCuts=new Set(['22-41864','23-13362','251-105059','12-6218'])
export function differentCut(row,num){
 return longerCuts.has(num+'-'+row?.externalId)||
  (row?.subjectId==='2360882'||row?.year==='2006'&&norm(row.title)==='搞笑一家人')&&row.episodes?.length>167
}
export function acceptable(row,num){
 if(differentCut(row,num))return false
 if(rejectedEditions.has(num+'-'+row?.externalId))return false
 if(!row||!['电影','动漫','剧集','综艺','纪录片'].includes(row.kind)||!row.title||row.title.length>90||!norm(row.title)||!/^((19|20)\d{2})$/.test(row.year))return false
 if(exclude.test([row.title,row.genres,reviewedAlias(row,num)?'':row.alias].join(' '))||!row.episodes?.length||row.episodes.length>400)return false
 if(row.kind==='电影'&&row.episodes.length!==1)return false
 return row.episodes.every(e=>e.key&&e.key.length<=60&&!exclude.test(e.title)&&mediaOK(e.url,num))
}
export function fits(row,target,tv){
 if(!target.year||row.year!==target.year||row.subjectId&&target.id&&row.subjectId!==target.id)return false
 const t=norm(row.title),u=norm(target.title)
 if(!u||t!==u&&t!==u+target.year)return false
 if(tv)return row.kind!=='电影'&&(row.episodes.length>1||row.kind==='剧集'||row.kind==='综艺')
 return ['电影','动漫','纪录片'].includes(row.kind)&&row.episodes.length===1
}
export function checkPlayback(r,kind,prior=0){
 if(!r?.ok||![r.width,r.height,r.ms,r.duration,r.adSignals].every(Number.isFinite))return false
 if(r.width<320||r.height<180||r.width>8192||r.height>8192||r.adSignals<0||r.adSignals>99||r.ms<0)return false
 if(r.duration<(kind==='电影'?3600:kind==='短集'?45:420)||r.duration>8*3600)return false
 return !prior||r.duration>=prior*.88&&r.duration<=prior*1.17
}
// These legacy entries have conflicting credits or the wrong release year.
const disputed=new Set(['08988bf74ef7ba7227b8','5a9e83178c80052eeea1','55353ed76899d490c35b','b7b8fcd58dd880444411','756f4c02cb104540740b','b6c08fa3e13238676547','123555df0456557ca0da','ba9a7b1c6e8ccddb103a'])
export function episodeEligible(f,ep){
 if(disputed.has(f.id))return false
 return !/先导片|回顾特辑|番外|花絮|预告|解说|抢先|枪版|尝鲜|片段|试播|成人版|里番|(?:^|[^a-z])(?:TC|HDCAM|CAM)(?:[^a-z]|$)/i.test([f.title,f.genres,ep.title].join(' '))
}
export function episodic(f){
 return f.episodeCount>1&&['剧集','动漫'].includes(f.kind)
}
export function toLine(row,ep,num,r,at){
 return {url:ep.url,provider:String(num),label:allProviders.find(p=>p.line===num).provider,state:'ok',ms:Math.round(r.ms),checkedAt:at,width:r.width,height:r.height,bitrate:Math.max(0,Math.round(r.bitrate||0)),adSignals:r.adSignals}
}
// Within the same clean HD tier, use the reviewed edition before a latency tie-break.
function inspectionOrder(a,b){
 if(a.adSignals!==0||b.adSignals!==0||!(a.width===b.width&&a.width>=1920&&a.width<=2048)||
    !(a.height>=700&&a.height<=1080&&b.height>=700&&b.height<=1080)||(a.height===1080)!==(b.height===1080))return 0
 return Number(inspected(b))-Number(inspected(a))||
  (inspected(a)&&inspected(b)?Number(a.label?.includes('配音')||false)-Number(b.label?.includes('配音')||false):0)
}
// A manually selected preview stays behind the original release, even at higher resolution.
export const optionalFeature=l=>!!l?.label?.startsWith('149分钟版 · 疑似画面广告 · ')&&!!l.url&&(
 l.provider==='22'&&digest(l.url)==='c749c2aeb4da3bc627f7240c298cd8c3887c536c9b89046da0c1a4bec31055ed'||
 l.provider==='23'&&digest(l.url)==='64f9bee8e8ec004c43138e29fada326c9636fbe21b87638e1fba541f4fcb1c36')
export const suspectedBanner=l=>!!l?.label?.includes('疑似画面广告')
export function orderLines(lines){
 const sorted=[...lines].sort((a,b)=>a.state===b.state
  ? Number(optionalFeature(a))-Number(optionalFeature(b))||
    Number(suspectedBanner(a))-Number(suspectedBanner(b))||
    Number(overlay(a))-Number(overlay(b))||
    Number(!!reviewedFile(a.url)?.secondary)-Number(!!reviewedFile(b.url)?.secondary)||
    Number(a.label?.endsWith(' · 142分钟版')||false)-Number(b.label?.endsWith(' · 142分钟版')||false)||
    inspectionOrder(a,b)||compareLines(a,b)
  : compareLines(a,b)), seen=new Set()
 return sorted.filter(l=>{
  if(seen.has(l.url))return false
  seen.add(l.url);return true
 })
}
export function summarize(f,episodes){
 const lines=episodes.flatMap(e=>e.lines),pass=lines.filter(l=>l.state==='ok')
 f.verified=new Set(pass.map(l=>l.provider)).size
 f.failed=lines.every(l=>l.state==='bad')
 f.height=Math.max(0,...pass.map(l=>l.height||0))
 f.sourceCount=new Set(lines.map(l=>l.provider)).size
 f.episodeCount=episodes.length
}
export function premiereDate(value){
 if(typeof value!=='string'||!/^(?:19|20)\d{2}-\d{2}-\d{2}$/.test(value))return ''
 const d=new Date(value+'T00:00:00Z')
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value?value:''
}
export function makeFilm(row,x,at){
 const year=x.year,title=safeLabel(x.title),kind=row.kind
 const id=digest(norm(title)+'|'+year).slice(0,20)
 return {id,title,year,kind,...(kind==='剧集'&&premiereDate(x.premiere)?{premiere:x.premiere}:{}),subjectId:x.id,doubanId:x.id,rating:x.rate||'',alias:'',area:safeLabel(row.area,40),
  actors:safeLabel(row.actors,120),director:safeLabel(row.director,80),genres:safeLabel(row.genres,60),
  description:'',poster:poster(row.poster)||poster(x.cover),backdrop:'',credit:'',views:0,updated:at,sourceCount:0,episodeCount:0,verified:0,failed:false,height:0}
}
export function attach(catalog){
 const byId=new Map(), byFilm=new Map()
 for(const f of catalog.films){
  // The legacy Korean release includes its year in the display title.
  // This mapping was checked against the director and five cast credits.
  if(f.id==='3ba71cbbf41fd5d1c261'&&!f.doubanId&&f.kind==='电影'&&f.title==='终极面试2026'&&
     f.year==='2026'&&f.director==='金郑勋'&&['赵怡贤','金载原','申承浩','姜有皙','郭东延'].every(a=>f.actors?.includes(a))&&
     !catalog.films.some(other=>other.doubanId==='37395892'))f.doubanId='37395892'
  byFilm.set(f.id,f)
  if(!f.doubanId)continue
  if(!byId.has(f.doubanId)||byId.get(f.doubanId).verified<f.verified)byId.set(f.doubanId,f)
 }
 for(const name of ['top250','showing','fresh','movie','tv']){
  for(const x of catalog.board[name]){
   const old=byFilm.get(x.film?.id)
   const f=old?.doubanId===x.id?old:byId.get(x.id)
   if(!f||x.year&&f.year!==x.year){delete x.film;continue}
   x.film={id:f.id};if(!x.year)x.year=f.year
   if(Number(x.rate)>0&&Number(x.rate)<=10)f.rating=Number(x.rate).toFixed(1)
   if(f.poster&&!x.posters?.length)x.posters=[f.poster]
  }
 }
}
export function plan(mode,now=Date.now()){
 const day=new Intl.DateTimeFormat('en-US',{timeZone:'Europe/Paris',weekday:'short'}).format(now)
 if(!['check','discover','charts','daily','publish','bootstrap','fill','pairs'].includes(mode))throw Error('unknown mode')
 return {discover:true,fill:mode==='fill',...(mode==='pairs'?{pairs:true}:{}),charts:!['discover','pairs'].includes(mode),daily:['daily','bootstrap'].includes(mode),
  weekly:mode==='bootstrap'||mode==='daily'&&day==='Mon',publish:['publish','bootstrap','fill','pairs'].includes(mode),dry:mode==='check'}
}

// Use the same episode as the player on a first visit. Later episodes cannot
// certify the default. Preserve chronology for series, and latest for shows.
export function firstPlayable(f,eps=[]){
 const passed=e=>e?.lines.some(l=>l.state==='ok')
 return f.kind==='综艺'?eps.findLast(passed)??eps[0]:passed(eps[0])?eps[0]:
  eps.find(e=>passed(e)&&/^(?:第0?1(?:[集(话]|-)|正片)/.test(e.title))??eps[0]
}
// Keep checks scoped to a single stream URL. A replacement has to be screened again.
const review=JSON.parse(readFileSync(new URL('./reviews.json',import.meta.url)))
// Independent selections are pinned to one feature and one exact playlist.
const editions=new Map(Object.entries(review.editions||{}))
export const editionId=url=>typeof url==='string'?editions.get(digest(url)):undefined
// A season shares one title ID. Bind its reviewed playlists to individual episode keys as well.
const episodePins=new Map(Object.entries(review.episodePins||{}))
// These sources also serve ordinary unreviewed releases. A checked episode is
// pinned to its title, episode and provider without granting access to a new host.
const boundEpisodes=new Map(Object.entries(review.boundEpisodes||{}))
// Matches on a shared legacy domain are allowed only on these exact parts.
// These are identity constraints, never evidence of playback or ad quality.
const pairPins=new Map()
for(const {id,subject,year,kind,part} of JSON.parse(readFileSync(new URL('./pair-pins.json',import.meta.url)))){
 for(const [key,hash] of Object.entries(part)){
  if(!/^[a-f0-9]{64}$/.test(hash)||!/^[1-9]\d{0,2}$/.test(key)||pairPins.has(hash)||boundEpisodes.has(hash))throw Error('invalid alternate identity')
  pairPins.set(hash,{id,subject,year,kind,key})
 }
}
for(const [hash,pin] of episodeCuts.legacy){
 if(pairPins.has(hash)||boundEpisodes.has(hash))throw Error('Duplicate alternate episode')
 pairPins.set(hash,pin)
}
export const pairBinding=url=>typeof url==='string'&&url.startsWith('https://play.modujx12.com/')?pairPins.get(digest(url)):undefined
export function pairMatches(f,ep,url,provider){
 const pin=pairBinding(url)
 return !!pin&&String(provider)==='25'&&pin.id===f?.id&&pin.subject===f.doubanId&&
  pin.year===f.year&&pin.kind===f.kind&&pin.key===ep?.key
}
export const episodeBinding=url=>typeof url==='string'?boundEpisodes.get(digest(url)):undefined
export const editionEpisode=url=>typeof url==='string'?(episodePins.get(digest(url))??episodeBinding(url)?.key):undefined
const blockedHashes=new Set(review.blocked), sampledHashes=new Set(review.sampled)
// Only individually checked URLs can appear in the ten-point selection.
const extendedHashes=new Set(review.extended||[])
export const inspected=l=>!!l?.url&&extendedHashes.has(digest(l.url))&&sampled(l)
const holdHashes=new Set(review.hold)
export const onHold=url=>holdHashes.has(digest(url))||blockedHashes.has(digest(url))
const overlay=l=>Boolean(l?.url&&blockedHashes.has(digest(l.url)))
// A tested, explicitly marked banner can be a last resort on slow networks.
// An unavailable or held link must never qualify just because it has a binding.
export function reviewedFallback(f,e,l){
 if(l?.state!=='ok'||!overlay(l)||holdHashes.has(digest(l.url)))return false
 const pin=episodeBinding(l.url)
 return !!pin&&pin.id===f.id&&pin.key===e.key&&pin.provider===l.provider&&mediaOK(l.url,l.provider)
}
export const sampled=l=>Boolean(l?.url&&sampledHashes.has(digest(l.url))&&!overlay(l))
export const flagged=(f,l)=>overlay(l)||f.id==='0a2eee30df694b300515'&&['QbYXxpaz','5eVZW1eE','7d2e6e','srNUxfOA'].some(key=>l?.url?.includes('/'+key+'/index.m3u8'))
export const quietHD=(f,l)=>!suspectedBanner(l)&&l?.state==='ok'&&l.adSignals===0&&l.width>=1920&&l.height>=1080&&!flagged(f,l)
export const upgradeGoal=(f,eps)=>{
 const first=firstPlayable(f,eps)?.lines[0]
 if(!quietHD(f,first))return 'primary'
 if(eps.some(ep=>!quietHD(f,ep.lines[0])))return 'episodes'
 return first.width>=3840&&first.height>=2160?'':'uhd'
}
