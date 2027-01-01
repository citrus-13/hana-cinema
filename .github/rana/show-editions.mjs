import {readFileSync} from 'node:fs'
import {digest,norm,acceptable,episodeEligible,mediaOK,onHold,flagged} from './rules.mjs'
import {mainPart,paidRelease,readyRoutes,distinctOrigin} from './coverage.mjs'
import {excluded} from './selection.mjs'

// A few full-length series are filed as animation, under a regional
// suffix, or under a different translation. These records cover specific
// releases and already numbered episodes only. No subject is assigned to
// a listing and a reviewed alternative can never create a new episode.
const credits=s=>new Set(String(s||'').split(/[、,，/|;]/u).map(norm).filter(x=>x.length>1&&!['未知','其他','主演','不详','佚名'].includes(x)))
const stamp=(num,r,e)=>digest(JSON.stringify([num,r.externalId,r.title,r.kind,r.year,r.area,r.subjectId||'',e.key,e.title,e.url]))
// KBS T2026-0039. At review, both directories matched the local director
// and lead, and had 43 consecutive parts. The identified listing matched
// 19 original URLs. The no-ID listing matched episodes 2 and 3 verbatim.
// Only its first 43 individually pinned parts are considered below.
const kbsCard=c=>c.subject==='38223443'&&c.year==='2026'&&c.title==='爱情来了'&&c.display===c.title&&
 c.area==='韩国'&&c.size===43&&c.cast===1&&c.category==='剧集'&&c.entries?.length===1
const kbsRelease=(c,rec)=>kbsCard(c)&&rec?.num===22&&rec.source==='152468'&&rec.identifier===''
// The first seven episodes end with The Blue Carbuncle in the combined
// Granada listing. A matching director, principal actors and the original
// individually identified episode are required. The next six belong to
// a separate season in this library.
// https://www.primevideo.com/detail/0FM21LPRB3J6Q4E12ZP8J4E59M
const holmes=(c,r)=>c.subject==='1476254'&&c.year==='1984'&&c.title==='福尔摩斯历险记 第一季'&&
 c.area==='英国'&&c.display==='福尔摩斯历险记'&&c.category==='剧集'&&c.size===13&&c.regular===7&&
 c.cast===1&&c.primary==='8'&&c.entries?.length===1&&r?.num===251&&r.source==='25702'&&r.identifier===c.subject
// Tsuburaya lists 37 television episodes. Some complete directories also
// include the unaired special in position 38.
// https://tsuburaya-prod.com/business/titlelist/3616
const nexus=c=>c.subject==='2264570'&&c.year==='2004'&&c.area==='日本'&&c.title==='奈克瑟斯奥特曼'&&
 c.display===c.title&&c.primary==='15'&&c.category==='动漫'&&c.size===38&&c.regular===37&&c.cast>=11&&
 c.entries?.length===2&&c.entries.some(r=>r.num===8&&r.source==='40926')&&c.entries.some(r=>r.num===251&&r.source==='122003')
// The UK service lists ten episodes. Only the six already published
// to this library were reviewed. Entries 2, 4 and 6 matched verbatim.
// https://www.disneyplus.com/en-gb/explore/articles/only-murders-in-london
const london=(c,r)=>c.subject==='37809855'&&c.year==='2026'&&c.title==='伦敦只有谋杀'&&c.display==='伦敦只有谋杀第六季'&&
 c.area==='美国'&&c.size===6&&c.category==='剧集'&&c.cast===2&&c.entries?.length===1&&
 r?.num===23&&r.source==='166159'&&r.identifier===c.subject
const scheduledPart=(b,e)=>!b.c.regular||Number(e?.key)<=b.c.regular
function credited(f,row,minimum){
 if(f.doubanId==='1476254'){
  const actors=credits(row.actors)
  return f.episodeCount===7&&credits(f.director).has('大卫卡森')&&norm(row.director)==='大卫卡森'&&
   credits(f.actors).has('大卫布克')&&['杰瑞米布雷特','大卫布克','罗莎莉威廉姆斯'].every(x=>actors.has(x))&&
   String(row.alias||'').split('/').some(t=>norm(t)===norm(f.title))
 }
 if(minimum===2){
  const local=credits(f.actors),listing=credits(row.actors)
  return f.doubanId==='37809855'&&['马丁肖特','梅丽尔斯特里普'].every(a=>local.has(a)&&listing.has(a))&&
   ['史蒂夫马丁','赛琳娜戈麦斯','蒂娜菲'].every(a=>listing.has(a))
 }
 if(minimum===1)return f.doubanId==='38223443'&&f.director==='洪硕九'&&row.director===f.director&&
  f.actors==='安喜延'&&row.actors===f.actors&&row.title==='爱情来了'
 const names=credits(row.actors)
 if(minimum>=3)return [...credits(f.actors)].filter(a=>names.has(a)).length>=minimum
 // The old card has no credits. The seven-part HBO cast is listed at
 // https://press.wbd.com/us/media-release/hbo-0/hbos-mare-easttown-debuts-april-18
 return f.doubanId==='30441731'&&f.episodeCount===7&&
  (names.has('凯特温丝莱特')||names.has('凯特温斯莱特'))&&
  ['埃文彼得斯','珍斯马特','安格瑞赖斯'].every(a=>names.has(a))
}

export function buildShows(cards){
 const indexed=new Map(),subjects=new Set()
 for(const c of cards){
  if(c.regular!==undefined||c.primary!==undefined||c.originals!==undefined||['1476254','2264570'].includes(c.subject)){
   if(!(holmes(c,c.entries?.[0])||nexus(c))||!Array.isArray(c.originals)||c.originals.length!==c.regular||
      new Set(c.originals).size!==c.regular||c.originals.some(h=>!/^[0-9a-f]{64}$/.test(h)))
    throw Error('Invalid original episode sequence')
  }
  if(subjects.has(c.subject)||!/^\d{5,10}$/.test(c.subject)||!/^\d{4}$/.test(c.year)||
    !c.title||!c.area||!c.display||!['剧集','动漫'].includes(c.category)||
    !Number.isInteger(c.size)||c.size<2||c.size>200||!Number.isInteger(c.cast)||
    (c.cast<3&&!(c.subject==='30441731'&&c.cast===0)&&!kbsRelease(c,c.entries?.[0])&&!holmes(c,c.entries?.[0])&&!london(c,c.entries?.[0]))||!c.entries.length)throw Error('Invalid reviewed season')
  subjects.add(c.subject)
  for(const rec of c.entries){
   const key=rec.num+'|'+rec.source
   // Two independent catalogs have this same 167-part Korean edition
   // with eight shared cast credits. One lacks the subject field.
   const missing=rec.num===22&&rec.source==='119595'&&c.subject==='2360882'&&
    c.size===167&&c.cast>=8&&rec.identifier===''
   if(indexed.has(key)||!/^\d{1,12}$/.test(rec.source)||![8,13,15,22,23,25,251].includes(rec.num)||
     rec.identifier!==c.subject&&!missing&&!kbsRelease(c,rec)||rec.parts.length!==c.size||
     new Set(rec.parts).size!==c.size||rec.parts.some(h=>!/^[0-9a-f]{64}$/.test(h)))throw Error('Invalid reviewed listing')
   indexed.set(key,{c,rec})
  }
 }
 const find=(num,row)=>indexed.get(num+'|'+row?.externalId)
 function matches(f,b,row){
  if(!f||!b||!row||f.kind!=='剧集'||excluded(f)||excluded(row)||paidRelease(f)||paidRelease(row))return false
  const {c,rec}=b
  return f.doubanId===c.subject&&f.year===c.year&&f.title===c.title&&f.area===c.area&&
    (london(c,rec)?f.episodeCount>=6&&f.episodeCount<=10:kbsRelease(c,rec)?f.episodeCount>=c.size&&f.episodeCount<=200:f.episodeCount>=1&&f.episodeCount<=c.size)&&
    row.externalId===rec.source&&(row.subjectId||'')===rec.identifier&&
    row.kind===c.category&&row.area===c.area&&row.year===c.year&&norm(row.title)===norm(c.display)&&credited(f,row,c.cast)
 }
 function pinned(b,row,e){
  if(!e||!(/^[1-9]\d{0,2}$/u.test(e.key)))return false
  const {num,parts}=b.rec
  return parts[Number(e.key)-1]===stamp(num,row,e)
 }
 return {
  find,
  reviewed:id=>subjects.has(id),
  whole(f,num,row,now,cached=false){
   const b=find(num,row)
   if(!matches(f,b,row)||!acceptable(row,num))return false
   if(cached)return row.episodes.length===1&&scheduledPart(b,row.episodes[0])&&pinned(b,row,row.episodes[0])
   const ongoing=kbsRelease(b.c,b.rec)||london(b.c,b.rec)
   if(london(b.c,b.rec)&&row.episodes.length>10)return false
   if(ongoing){
    if(row.episodes.length<b.c.size||row.episodes.length>200||
      new Set(row.episodes.map(e=>e.url)).size!==row.episodes.length)return false
   }else if(row.episodes.length!==b.c.size)return false
   return row.episodes.every((e,i)=>e.key===String(i+1)&&mainPart(row,e,now)&&episodeEligible(f,e)&&
    (ongoing&&i>=b.c.size||pinned(b,row,e)))
  },
  agrees(f,original,num,row,e){
   const b=find(num,row)
   if(!original||!matches(f,b,row)||!pinned(b,row,e)||original.key!==e.key||
     !episodeEligible(f,original)||!episodeEligible(f,e)||!acceptable({...row,episodes:[e]},num)||
     !mediaOK(e.url,num)||onHold(e.url)||flagged(f,e)||paidRelease(e))return false
   if(!scheduledPart(b,e))return false
   const old=readyRoutes(original,f)
   if(b.c.regular&&(old[0]?.provider!==b.c.primary||digest(old[0].url)!==b.c.originals[Number(e.key)-1]))return false
   return old.length===1&&distinctOrigin(old[0],{provider:num,url:e.url})&&
     new URL(old[0].url).pathname!==new URL(e.url).pathname
  }
 }
}
export const shows=buildShows(JSON.parse(readFileSync(new URL('./show-editions.json',import.meta.url))))
// Only the two pre-reviewed complete MBC editions can use this comparison.
// The unrelated 170-part recut and the final episode never qualify.
export function compareIntervals(q,line){
 return q?.showEdition===true&&q.x?.id==='2360882'&&q.group==='pair'&&
  (q.num===22&&q.row?.externalId==='119595'||q.num===23&&q.row?.externalId==='88269')&&
  /^[1-9]\d{0,2}$/.test(q.ep?.key)&&Number(q.ep.key)<167&&line?.provider==='8'
}
export function comparableTiming(q,r,prior,line,report){
 if(showTiming(q,r,prior))return true
 if(!compareIntervals(q,line)||!report?.ok||report.duration!==prior||!Number.isFinite(prior)||
    prior<1500||prior>2160||r?.adSignals!==0||!(r.duration>=1450&&r.duration<prior)||prior-r.duration>110)return false
 const a=report.measuredIntervals
 if(!a||![3,4].includes(a.count)||a.count!==report.adSignals||!Number.isFinite(a.duration)||
    !Number.isFinite(a.seconds)||Math.abs(prior-a.duration)>1||Math.abs(a.seconds-a.count*17.64)>.2)return false
 const adjusted=prior-a.seconds
 return Math.abs(adjusted-r.duration)<=35&&showTiming(q,r,adjusted)
}
export function televisionCut(id,key,seconds){
 if(!['2264570','1476254'].includes(id))return true
 if(!/^[1-9]\d?$/.test(key)||!Number.isFinite(seconds))return false
 return id==='2264570'?Number(key)<=37&&seconds>=1200&&seconds<=1800:Number(key)<=7&&seconds>=2950&&seconds<=3540
}
export const showTiming=(q,r,prior)=>q?.showEdition===true&&r?.ok===true&&r.overlay===false&&
 Number.isInteger(r.frameChecks)&&r.frameChecks>=3&&Number.isFinite(prior)&&prior>=900&&
 Number.isFinite(r.duration)&&r.duration>=900&&Math.abs(prior-r.duration)<=prior*.05&&
 televisionCut(q.x.id,q.ep?.key,r.duration)&&televisionCut(q.x.id,q.ep?.key,prior)&&
 (q.x.id!=='2360882'||Math.max(prior,r.duration)<=2160)
