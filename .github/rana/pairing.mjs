import {episodeCuts} from './episode-cuts.mjs'
import {releaseCheck} from './runtime-review.mjs'
import {cuts} from './feature-cuts.mjs'
import {names,titleID,sameCredits,firstSeason,completeSeason} from './season-identity.mjs'
export {sameCredits}
import {catalogBatches} from './catalog-batches.mjs'
import {collectNumbering} from './numbering.mjs'
import {shows,compareIntervals,comparableTiming} from './show-editions.mjs'
import {localEditions,localTiming} from './local-editions.mjs'
import {identifySeason} from './season-backfill.mjs'
import {movieTrack,audioIdentity,confirmedTrack,audioLead,movieLeads} from './audio-editions.mjs'
import {setTimeout as delay} from 'node:timers/promises'
import {fetchFeed} from './feeds.mjs'
import {sameSeasonEdition} from './discovery.mjs'
import {readyRoutes,distinctOrigin,mainPart,paidRelease,compareParts,overlapsPair,coveredParts} from './coverage.mjs'
import {providers,acceptable,mediaOK,digest,onHold,flagged,fits,episodeEligible,norm,pairBinding,pairMatches,episodeBinding} from './rules.mjs'
import {lookupTerm,pilotSearch} from './standby.mjs'
import {overseas} from './series-priority.mjs'
import {excluded} from './selection.mjs'
import {candidatePassed} from './alternatives.mjs'

const hour=3600000
const ordinary=new Set(providers.map(p=>p.line))
const routeID=q=>q.x.id+'|'+q.ep.key
const id=f=>f.doubanId||'local-'+f.id
const target=f=>({id:id(f),...(!f.doubanId?{localId:f.id}:{}),title:f.title,year:f.year,rate:f.rating||'',tv:f.kind==='剧集',film:{id:f.id}})
// The catalog operator discloses an overseas restriction at
// https://mujiziyuan02.com/help . Do not infer the visitor's location.
// Preserve these streams, but prioritize a second, independently tested
// option outside this directory. Keep conventional counts comparable.
// The operator for line 1 also excludes Europe and the US at
// https://bfzy1.tv/index.php/help.html?home= . Neither is a reliable
// second choice for visitors abroad. Keep the original routes in place.
const restricted=l=>l.provider==='212'||l.provider==='1'
// A failed partner recheck is advisory. During its limited retry window
// look for another independent option without changing either old line.
// Capped at three OK lines. Never count the precaution as a new dual.
function unconfirmed(e,all,state,now){
 if(!state?.partnerRetry||!Number.isSafeInteger(now)||e.lines.filter(l=>l.state==='ok').length!==2)return false
 return all.some(l=>{
  const until=state.partnerRetry[digest(l.url)]
  return Number.isSafeInteger(until)&&until>now&&until<=now+24*hour&&
   Number.isSafeInteger(l.checkedAt)&&l.checkedAt<now-hour
 })
}
export function routeNeed(f,e,state,now){
 const all=readyRoutes(e,f)
 if(!all.length)return ''
 if(all.length===1)return restricted(all[0])?'regional':'single'
 if(!all.some(restricted))return unconfirmed(e,all,state,now)?'unconfirmed':''
 const other=readyRoutes({lines:e.lines.filter(l=>!restricted(l))},f)
 return other.length===0?'regional':other.length===1?'secondOutside':''
}
export function reachTotals(s){
 const totals={movies:[0,0,0],overseas:[0,0,0]}
 for(const f of s.catalog.films){
  const count=f.kind==='电影'?totals.movies:overseas(f)?totals.overseas:null
  if(count)for(const e of s.items[f.id]){
   if(!e.lines.some(l=>restricted(l)&&l.state==='ok'&&!onHold(l.url)&&!flagged(f,l)))continue
   count[readyRoutes({lines:e.lines.filter(l=>!restricted(l))},f).length]++
  }
 }
 return totals
}
function independent(f,e,url,provider,s,now){
 return !!routeNeed(f,e,s,now)&&readyRoutes(e,f).every(l=>distinctOrigin(l,{url,provider})&&new URL(l.url).pathname!==new URL(url).pathname)
}
const single=(state,f,e,now)=>mainPart(f,e,now)&&episodeEligible(f,e)&&!!routeNeed(f,e,state,now)
function eligible(s,f,now){
 return !!f.year&&!f.credit&&(f.kind==='电影'||overseas(f))&&!excluded(f)&&!paidRelease(f)&&
  !s.catalog.cinema?.retry?.[f.id]&&(f.kind!=='电影'||s.items[f.id]?.length===1)&&
  s.items[f.id]?.some(e=>single(s,f,e,now))
}

// Some directories file feature animations under a different category.
// Only an existing single, identified movie can use that row. Keep the
// unmodified source category in the queue for the final identity check.
function animatedFeature(f,row){
 return f.kind==='电影'&&f.episodeCount===1&&/(?:动画|动漫)/u.test(f.genres||'')&&
  row.kind==='动漫'&&row.episodes?.length===1&&row.episodes[0].key==='1'&&
  !/特别篇|特辑|加更|彩蛋|合集|幕后|精编|特典/.test(row.episodes[0].title)&&
  !!f.doubanId&&f.doubanId===row.subjectId&&sameCredits(f,{...row,kind:f.kind})
}
// This directory disambiguates homonyms by appending the release year.
// Allow this precise suffix only on a known feature. Missing catalog IDs
// require a unique local title, matching country, cast and actual runtime.
function featureYear(f,row,num){
 if(num!==12||!f?.doubanId||f.kind!=='电影'||f.episodeCount!==1||row?.kind!=='电影'||
    row.subjectId||row.audioEdition||row.year!==f.year||!(/^(?:19|20)\d{2}$/u.test(f.year))||
    !/^\d{1,12}$/u.test(row.externalId)||norm(f.title).length<2||/^\d+$/u.test(norm(f.title))||
    norm(row.title)!==norm(f.title)+f.year||row.episodes?.length!==1||row.episodes[0].key!=='1'||
    !/^(?:HD(?:中字|高清)?|正片|高清|1080P)$/iu.test(row.episodes[0].title))return false
 const areas=names(row.area),cast=names(row.actors)
 return [...names(f.area)].some(a=>areas.has(a)&&!['海外','欧美','大陆地区','其它'].includes(a))&&
   [...names(f.actors)].filter(a=>cast.has(a)).length>=3
}
export const yearCandidate=q=>q?.group==='pair'&&q.num===12&&q.row?.kind==='电影'&&
 !q.row.subjectId&&!!q.x?.title&&norm(q.row.title)===norm(q.x.title)+q.x.year
function match(f,row,num){
 if(!f||excluded(row)||paidRelease(row))return false
 if(cuts.lookup(num,row))return cuts.agrees(f,num,row,row.episodes?.[0])
 if(row.year!==f.year)return false
 if(row.kind!==f.kind)return animatedFeature(f,row)
 if(f.doubanId&&row.subjectId){
  if(row.subjectId!==f.doubanId)return false
  if(row.seasonSize!==undefined)return row.seasonSize===f.episodeCount&&firstSeason(f,row)
  return fits(row,target(f),f.kind==='剧集')||sameSeasonEdition(row,target(f))
 }
 return sameCredits(f,row)||featureYear(f,row,num)
}
function doublePart(ep){
 const parts=coveredParts(ep)
 return parts.length===2&&/^第0*\d{1,3}[-+至]0*\d{1,3}集$/.test(String(ep.title||'').normalize('NFKC').trim())&&
  (ep.key!=='1-2'||/^第0?1[-+至]0?2集$/.test(ep.title))
}
function samePart(f,a,b,subjectId){
 if(a.key!==b.key)return false
 if(/^[1-9]\d{0,2}$/.test(a.key))return true
 return f.kind==='剧集'&&!!f.doubanId&&subjectId===f.doubanId&&doublePart(a)&&doublePart(b)&&
  coveredParts(a).join(',')===coveredParts(b).join(',')
}
export function needsReference(q){
 return !!q.episodeCut||!!q.runtimeReview||!!cuts.lookup(q.num,q.row)||q.need==='unconfirmed'||!!q.showEdition||!!q.omittedSeason||!!q.localEdition||!!q.reviewedMovie||!!q.row?.audioEdition||yearCandidate(q)||q.group==='pair'&&(q.row.kind==='动漫'||doublePart(q.ep))
}
// On missing runtime, compare with the current primary by actual playback.
// These are positive-only checks. A regional failure must not hurt it.
export function referenceChecks(s,pending,limit=16){
 const films=new Map(s.catalog.films.map(f=>[f.id,f]))
 const out=[],seen=new Set()
 for(const q of pending){
  if(out.length>=limit)break
  if(!needsReference(q))continue
  const film=films.get(q.x.film?.id)
  const ep=film&&s.items[film.id].find(e=>e.key===q.ep.key)
  const l=q.runtimeReview?releaseCheck.anchor(film,ep):ep&&readyRoutes(ep,film)[0]
  const minimum=q.episodeCut||q.showEdition||q.omittedSeason||q.localEdition?900:q.need==='unconfirmed'&&film?.kind==='剧集'&&!doublePart(q.ep)?420:3600
  if(!l||seen.has(l.url)||!mediaOK(l.url,l.provider)||!q.runtimeReview&&s.timings[digest(l.url)]>=minimum&&!compareIntervals(q,l))continue
  seen.add(l.url);out.push({film,ep,l,reference:true,minimum,...(q.localEdition?{historical:true}:{})})
 }
 return out
}
export function admitPair(f,entry,q,r,prior,state,now,referenceReports){
 const pinned=episodeCuts.lookup(q.num,q.row,q.ep)
 if(q.episodeCut||pinned){
  if(!pinned||!f||!entry||!episodeCuts.verified(f,entry,readyRoutes(entry,f)[0],q,r,prior))return false
 }
 const edition=shows.find(q.num,q.row)
 if(cuts.lookup(q.num,q.row)&&!cuts.verified(f,entry,q,r,prior))return false
 if(edition||q.showEdition){
  if(!edition||q.group!=='pair'||!shows.agrees(f,entry,q.num,q.row,q.ep))return false
  const l=readyRoutes(entry,f)[0]
  if(!comparableTiming(q,r,prior,l,referenceReports?.get(l)))return false
 }
 const binding=localEditions.binding(q.num,q.row,q.ep)
 if(q.localEdition||binding){
  if(q.group!=='pair'||!q.localEdition||!binding||q.x.localId!==binding.rec.id||!localTiming(r,prior)||
    !localEditions.same(binding,f,entry,q.row,q.ep,q.num))return false
 }
 if(!f||!entry||!r?.ok||r?.overlay!==false||!Number.isInteger(r.frameChecks)||
    r.frameChecks<(!q.x.tv||q.ep.key==='1'||doublePart(q.ep)?3:2)||r.width<640||r.height<360||
    !ordinary.has(q.num)||f.credit||!(f.kind==='电影'||overseas(f))||
    id(f)!==q.x.id||q.x.tv!==(f.kind==='剧集')||!pinned&&!samePart(f,entry,q.ep,q.row.subjectId)||
    !binding&&!edition&&!match(f,{...q.row,episodes:[q.ep]},q.num)||!mediaOK(q.ep.url,q.num)||onHold(q.ep.url)||
    !episodeEligible(f,entry)||!episodeEligible(f,q.ep)||paidRelease(q.ep))return false
 if(f.kind==='电影'&&(!audioIdentity(f,q.row,q.ep,q.num)||q.row.audioEdition&&!confirmedTrack(f,entry,q,r,prior)))return false
 if(!pinned&&!edition&&(f.kind!==q.row.kind||doublePart(q.ep)||featureYear(f,{...q.row,episodes:[q.ep]},q.num))&&
    (q.group!=='pair'||!Number.isFinite(prior)||!Number.isFinite(r.duration)||prior<3600||r.duration<3600||
     Math.abs(prior-r.duration)>Math.max(120,prior*.05)))return false
 if(pairBinding(q.ep.url)&&(!pairMatches(f,entry,q.ep.url,q.num)||q.row.subjectId!==f.doubanId))return false
 const protection=routeNeed(f,entry,state,now)==='unconfirmed'
 if(protection||q.need==='unconfirmed'){
  const minimum=f.kind==='剧集'&&!doublePart(q.ep)?420:3600
  if(!protection||q.need!=='unconfirmed'||q.group!=='pair'||r.frameChecks<3||
    !Number.isFinite(prior)||!Number.isFinite(r.duration)||prior<minimum||r.duration<minimum||
    Math.abs(prior-r.duration)>Math.max(45,prior*.05))return false
 }
 return independent(f,entry,q.ep.url,q.num,state,now)
}

export function pairTotals(s){
 const totals={movies:[0,0,0],overseas:[0,0,0]}
 for(const f of s.catalog.films){
  const counts=f.kind==='电影'?totals.movies:overseas(f)?totals.overseas:null
  if(counts)for(const e of s.items[f.id])counts[readyRoutes(e,f).length]++
 }
 return totals
}

function index(state,now){
 const byId=new Map(),byTitle=new Map(),ready=new Map(),allURLs=new Set()
 const add=(map,key,f)=>map.set(key,map.has(key)?null:f)
 for(const f of state.catalog.films){
  if(f.doubanId)add(byId,f.doubanId,f)
  add(byTitle,titleID(f),f)
  for(const ep of state.items[f.id])for(const l of ep.lines)allURLs.add(l.url)
  if(eligible(state,f,now))ready.set(f.id,f)
 }
 return {byId,byTitle,ready,allURLs}
}
function select(idx,row,num){
 let f=row.subjectId&&idx.byId.has(row.subjectId)?idx.byId.get(row.subjectId):idx.byTitle.get(titleID(row))
 if(num===12&&!row.subjectId&&row.kind==='电影'&&/^(?:19|20)\d{2}$/u.test(row.year)&&
    norm(row.title).endsWith(row.year)){
  const key=titleID({...row,title:norm(row.title).slice(0,-4)})
  if(idx.byTitle.has(key)&&idx.byTitle.has(titleID(row)))return
  const exact=idx.byTitle.get(key)
  if(featureYear(exact,row,num))f=exact
 }
 if(!f||!idx.ready.has(f.id)||f.doubanId&&idx.byId.get(f.doubanId)!==f||!match(f,row,num))return
 return f
}
function standbySlot(state,idx,f,ep,num,now,audit,pinned){
 if(!ordinary.has(num)||!mediaOK(ep.url,num)||idx.allURLs.has(ep.url)||!ep.key||!(/^[1-9]\d{0,2}$/.test(ep.key)||doublePart(ep)||pinned)||
    onHold(ep.url)||flagged(f,ep)||!mainPart(f,ep,now)||!episodeEligible(f,ep))return
 const es=state.items[f.id],original=es.find(e=>e.key===ep.key)
 if(!original||!single(state,f,original,now)||!pinned&&overlapsPair(es,ep))return
 if(!independent(f,original,ep.url,num,state,now))return
 const h=digest(ep.url)
 const held=(state.overlayHits?.[h]||0)>now-14*24*hour?'overlay':
  (state.failedParts?.[h]||0)>now-24*hour?'priorCheck':
  (state.probeRetry?.[h]||0)>now?'deferred':state.misses?.[h]?'miss':''
 if(held){audit?.(f,ep,num,held);return}
 const bound=episodeBinding(ep.url)
 if(bound&&(bound.id!==f.id||bound.key!==ep.key||bound.provider!==String(num)))return
 if(pairBinding(ep.url)&&!pairMatches(f,ep,ep.url,num))return
 return original
}
// Store only the matching public identity, never an entire provider response.
export function pairRows(state,idx,num,row,now,at=now,fromCache=false,audit){
 if(row?.episodes?.length===2&&['电影','动漫'].includes(row.kind)){
  row=movieTrack(idx.byId.get(row.subjectId),row,num)
  if(!row)return []
 }
 if(!ordinary.has(num)||!Array.isArray(row.episodes)||!row.episodes.length||row.episodes.length>400||
    row.kind==='电影'&&row.episodes.length!==1||!Number.isFinite(at)||at>now||at<now-36*hour)return []
 const hint=idx.byId.get(row.subjectId)
 if(row.seasonSize===undefined&&firstSeason(hint,row)){
  if(!completeSeason(hint,row,now))return []
  row={...row,seasonSize:hint.episodeCount}
 }
 const edition=shows.find(num,row)
 const normal=edition?idx.byId.get(edition.c.subject):select(idx,row,num)
 if(edition&&(!normal||!idx.ready.has(normal.id)||!shows.whole(normal,num,row,now,fromCache)))return []
 if(!normal&&row.kind!=='剧集')return []
 const slim=Object.fromEntries(['title','year','kind','area','subjectId','externalId','genres','actors','alias'].filter(k=>typeof row[k]==='string').map(k=>[k,row[k]]))
 if(Object.values(slim).some(x=>x.length>1600))return []
 if(cuts.lookup(num,row)){slim.director=row.director;slim.audio=row.audio}
 if(edition?.c.subject==='38223443')slim.director=row.director
 if(row.audioEdition)slim.audioEdition=row.audioEdition
 if(row.seasonSize!==undefined)slim.seasonSize=row.seasonSize
 const out=[]
 for(const ep of row.episodes){
  const binding=localEditions.binding(num,row,ep)
  const f=binding?idx.ready.get(binding.rec.id):normal
  if(!f)continue
  if(binding&&(idx.byTitle.get(titleID(f))!==f||!fromCache&&
    (row.episodes.length!==binding.rec.size||row.episodes.some((e,i)=>e.key!==String(i+1)))))continue
  if(f.kind==='电影'&&!audioIdentity(f,slim,ep,num))continue
  const pinned=episodeCuts.lookup(num,slim,ep)
  const slot=standbySlot(state,idx,f,ep,num,now,audit,pinned)
  if(!slot||!mainPart(row,ep,now)||!pinned&&!samePart(f,slot,ep,row.subjectId))continue
  if(pinned&&!episodeCuts.matches(f,slot,readyRoutes(slot,f)[0],num,slim,ep))continue
  if(edition&&!shows.agrees(f,slot,num,slim,ep))continue
  if(binding&&!localEditions.same(binding,f,slot,slim,ep,num))continue
  if(pairBinding(ep.url)&&row.subjectId!==f.doubanId)continue
  if(!acceptable({...slim,episodes:[ep]},num))continue
  const part={key:ep.key,title:ep.title,url:ep.url}
  out.push({x:target(f),ep:part,row:slim,num,at,score:0,group:'pair',need:routeNeed(f,slot,state,now),...(pinned?{episodeCut:true}:binding?{localEdition:true}:edition?{showEdition:true}:{})})
 }
 return out
}

export function pairWindow(state,idx,counts=[30,50,5]){
 const rows=[...idx.ready.values()].filter(f=>!f.doubanId||idx.byId.get(f.doubanId)===f)
 const keys=['pairMovieAfter','pairShowAfter','pairLocalAfter','priorityMoviesAfter','priorityShowsAfter']
 const lane=f=>!f.doubanId?2:Number(f.kind==='剧集')+(state.items[f.id].some(e=>routeNeed(f,e)==='regional')?3:0)
 const pools=keys.map(()=>[])
 for(const f of rows)pools[lane(f)].push(f)
 const limits=[...counts]
 for(const i of [0,1]){
  const n=Math.min(Math.ceil(counts[i]*.36),pools[i+3].length)
  limits[i]=Math.min(pools[i].length,counts[i]-n)
  limits[i+3]=counts[i]-limits[i]
 }
 const lists=keys.map((key,i)=>{
  const sorted=pools[i].sort((a,b)=>a.id.localeCompare(b.id))
  const start=Math.max(0,sorted.findIndex(f=>f.id.localeCompare(state[key]||'')>0))
  return sorted.slice(start).concat(sorted.slice(0,start)).slice(0,limits[i])
 })
 const ordered=[]
 for(let i=0;i<Math.max(...lists.map(v=>v.length));i++)for(const list of lists)if(list[i])ordered.push(target(list[i]))
 return {ordered,commit(done){
  for(const [i,list] of lists.entries())for(const f of list){
   if(!done.has(lookupTerm(target(f))))break
   state[keys[i]]=f.id
  }
 }}
}
// Reserve a few extra queries for series where a single directory call
// can reach many seasons. This is separate from the fair rotation. Do not
// spend these slots on episodes already queued, or on a recent repeat.
function seriesWindow(state,idx,rotation,found,now,ceiling){
 const terms=new Set(rotation.map(lookupTerm)),present=new Set([...found.values()].map(routeID))
 const budget=Math.min(8,Math.max(0,ceiling-terms.size))
 const recent=new Map(Object.entries(state.pairSearched||{}).filter(([hash,at])=>
  /^[0-9a-f]{64}$/.test(hash)&&Number.isSafeInteger(at)&&at>now-6*hour&&at<=now))
 const groups=new Map(),movies=[],reviewed=[],protect=[]
 const reviewedStamp=term=>digest('reviewed-show-v1|'+term)
 const specialTerms=new Set(rotation.filter(x=>shows.reviewed(x.id)).map(lookupTerm))
 for(const f of idx.ready.values()){
  if(f.doubanId&&state.partnerRetry&&idx.byId.get(f.doubanId)===f){
   const x=target(f),term=lookupTerm(x)
   if(!terms.has(term)&&norm(term).length>=2&&term.length<=90&&
      (recent.get(digest(term))||0)<now-hour&&state.items[f.id].some(e=>
       !present.has(x.id+'|'+e.key)&&routeNeed(f,e,state,now)==='unconfirmed')){
    protect.push(x)
   }
  }
  if(f.kind==='剧集'&&!f.doubanId&&idx.byTitle.get(titleID(f))===f){
   const x=target(f),term=localEditions.term(x)
   if(term)specialTerms.add(term)
   if(term&&!terms.has(term)&&!recent.has(reviewedStamp(term))&&
      state.items[f.id].some(e=>single(state,f,e,now)&&!present.has(x.id+'|'+e.key)))reviewed.push(x)
   continue
  }
  if(f.kind==='电影'&&(audioLead(f.doubanId)||movieLeads.has(f.doubanId))&&idx.byId.get(f.doubanId)===f&&
    !terms.has(f.title)&&!present.has(f.doubanId+'|1')&&!recent.has(digest(f.title))&&
    readyRoutes(state.items[f.id][0],f).length===1)movies.push(target(f))
  if(f.kind!=='剧集'||!f.doubanId||idx.byId.get(f.doubanId)!==f)continue
  const x=target(f),term=lookupTerm(x)
  const verified=shows.reviewed(x.id)
  if(verified)specialTerms.add(term)
  if(terms.has(term)||norm(term).length<2||term.length>90||recent.has(verified?reviewedStamp(term):digest(term)))continue
  const gap=state.items[f.id].filter(e=>!present.has(x.id+'|'+e.key)&&single(state,f,e,now)&&
   readyRoutes(e,f).length===1).length
  if(!gap)continue
  const g=groups.get(term)||{term,need:0,best:0,ids:[]}
  g.need+=gap;g.ids.push(x.id)
  if(gap>g.best){g.x=x;g.best=gap}
  groups.set(term,g)
 }
 const exact=g=>shows.reviewed(g.x.id)||norm(lookupTerm(g.x))===norm(g.x.title)&&!!identifySeason(g.x.title)
 const extra=[...groups.values()].filter(g=>g.need>=8||exact(g))
  .sort((a,b)=>Number(exact(b))-Number(exact(a))||b.need-a.need||b.best-a.best||a.x.id.localeCompare(b.x.id)).slice(0,budget)
 const ordered=rotation.slice()
 const spare=Math.max(0,Math.min(8,ceiling-terms.size-extra.length))
 const protectedPicks=protect.sort((a,b)=>Number(a.tv)-Number(b.tv)||a.id.localeCompare(b.id))
  .slice(0,Math.min(4,spare))
 const localPicks=reviewed.slice(0,Math.min(3,spare-protectedPicks.length))
 const filmPicks=movies.sort((a,b)=>Number(movieLeads.has(b.id))-Number(movieLeads.has(a.id))||
  Number(audioLead(b.id,251))-Number(audioLead(a.id,251))||a.id.localeCompare(b.id)).slice(0,spare-localPicks.length-protectedPicks.length)
 ordered.splice(6,0,...protectedPicks,...localPicks,...filmPicks,...extra.map(g=>g.x))
 return {ordered,protectionPicks:protectedPicks.length,localPicks:localPicks.length,filmPicks:filmPicks.length,ids:new Set(extra.flatMap(g=>g.ids)),size:extra.length,need:extra.reduce((n,g)=>n+g.need,0),
  commit(done){
   // Only record successful catalog responses. The normal rotation above
   // remains free to retry earlier. Store neither raw queries nor links.
   for(const term of done){
    recent.set(digest(term),now)
    if(specialTerms.has(term))recent.set(reviewedStamp(term),now)
   }
   state.pairSearched=Object.fromEntries([...recent].sort((a,b)=>b[1]-a[1]).slice(0,1000))
  }}
}
function weight(state,q,idx){
 const f=idx.ready.get(q.x.film.id)
 const other=state.items[f.id].some(e=>readyRoutes(e,f).some(l=>l.provider===String(q.num)))
 const p=state.pairPerformance?.[q.num]
 const rate=(Number(p?.saved||0)+3)/(Number(p?.tried||0)+6)
 // Only apply a strong picture preference with enough successful
 // playback evidence. Keep untested sites eligible and penalize outages.
 const count=Number(p?.saved||0)
 const confidence=Math.min(1,count/12)*Math.min(1,Math.max(0,(rate-.55)*4))
 const quality=(Number(p?.clear||0)+1)/(count+2)
 const quiet=(Number(p?.quiet??p?.clear??0)+1)/(count+2)
 const ultra=(Number(p?.ultra||0)+1)/(count+2)
 const bonus=confidence*(quality*20+quiet*12+ultra*9)
 return Math.round(rate*72+bonus)+(other?10:0)+(q.row.subjectId&&f.doubanId?12:0)+(pairBinding(q.ep.url)?5:0)
}
// Long reviewed seasons can need two measurements for every adopted link.
// Keep overflow in the regular cache instead of testing it without a primary.
export function planPairChecks(pool,pilot,limit=410){
 const marked=pool.filter(q=>q.showEdition)
 if(!marked.length)return {pending:selectPairs(pool,limit,pilot),available:pool}
 const front=selectPairs(marked,Math.min(64,Math.floor(limit/5)),pilot)
 const chosen=new Set([...front,...pilot].map(routeID))
 const available=pool.filter(q=>!q.showEdition||chosen.has(routeID(q)))
 const rest=selectPairs(available,limit-front.length,[...pilot,...front])
 return {pending:[...front,...rest],available}
}
export function selectPairs(candidates,limit,occupied=[]){
 if(limit<=0)return []
 if(candidates.some(q=>q.need==='unconfirmed')){
  const cap=Math.min(4-occupied.filter(q=>q.need==='unconfirmed').length,Math.floor(limit/20))
  const extra=interleave(candidates.filter(q=>q.need==='unconfirmed'),cap,occupied)
  const rest=selectPairs(candidates.filter(q=>q.need!=='unconfirmed'),limit-extra.length,[...occupied,...extra])
  return [...extra,...rest]
 }
 const first=candidates.filter(q=>q.need==='regional'),third=candidates.filter(q=>q.need==='secondOutside')
 if(!first.length&&!third.length)return interleave(candidates,limit,occupied)
 // Preserve ordinary progress even when one popular multi-season match
 // produces hundreds of regional candidates. Reuse spare slots.
 const out=interleave(first,Math.ceil(limit*.40),occupied)
 const standard=candidates.filter(q=>!['regional','secondOutside'].includes(q.need))
 const extra=Math.min(Math.floor(limit*.12),third.length)
 out.push(...interleave(standard,limit-out.length-extra,[...occupied,...out]))
 out.push(...interleave(third,Math.min(extra,limit-out.length),[...occupied,...out]))
 if(out.length<limit)out.push(...interleave(candidates,limit-out.length,[...occupied,...out]))
 return out
}
function interleave(candidates,limit,occupied){
 if(limit<=0)return []
 const used=new Set(occupied.map(routeID)),seen=new Set(occupied.map(q=>q.ep.url))
 const movies=[],seasons=new Map(),loads=new Map()
 const top=new Map()
 for(const q of candidates){
  const k=routeID(q)
  if(used.has(k)||seen.has(q.ep.url))continue
  if(!top.has(k))top.set(k,[])
  top.get(k).push(q)
 }
 for(const rows of top.values()){
  const q=rows[0]
  if(!q.x.tv){movies.push(rows);continue}
  if(!seasons.has(q.x.id))seasons.set(q.x.id,[])
  seasons.get(q.x.id).push(rows)
 }
 const out=[]
 function choose(rows){
  if(out.length>=limit)return
  const merit=q=>q.score-Math.floor((loads.get(q.num)||0)/6)
  const q=rows.filter(t=>!seen.has(t.ep.url)).sort((a,b)=>merit(b)-merit(a))[0]
  if(!q)return
  loads.set(q.num,(loads.get(q.num)||0)+1)
  seen.add(q.ep.url)
  out.push(q)
 }
 for(const a of movies.splice(0,Math.ceil(limit/5)))choose(a)
 const groups=[...seasons.values()]
 for(const g of groups)g.sort((a,b)=>compareParts(a[0].ep,b[0].ep))
 for(let i=0;out.length<limit&&groups.some(g=>g.length>i);i+=8){
  for(const g of groups)for(const a of g.slice(i,i+8))choose(a)
 }
 for(const a of movies)choose(a)
 return out
}
// Use time left after all main checks, including rescues. Estimate from
// the measured throughput of this runner. A slow or blocked origin is
// never retried just to fill a quota. Reserve time for final validation.
export function remainingPairs(pool,pending,review,paused,results,elapsed,remaining,extended=false){
 const attempts=results.filter(r=>r&&r.error!=='deferred')
 const count=attempts.filter(r=>r.ok).length
 const speed=elapsed/Math.max(1,count)
 const base=Math.min(168,Math.floor((remaining-60000)/Math.max(1450,speed)))
 // On a fast, healthy pairing pass allow extra *distinct* episodes. Keep
 // three minutes for primary checks and final validation. Do not expand
 // on an outage or on a mixed discovery run.
 const boost=extended&&count>=180&&count>=attempts.length*.70?
  Math.min(360,Math.floor((remaining-180000)/Math.max(1550,Math.ceil(speed*112/100)))):0
 const limit=Math.max(base,boost)
 if(count<12||elapsed<=0||!Number.isFinite(limit)||limit<1)return []
 const existing=new Set(review.map(t=>id(t.film)+'|'+t.ep.key))
 const available=pool.filter(q=>!existing.has(routeID(q))&&!paused.has(new URL(q.ep.url).hostname))
 return selectPairs(available,limit,pending)
}
export function rescuePairs(candidates,tests,limit){
 const retry=new Map(),passed=new Set(),urls=new Set()
 for(const t of tests){
  const k=routeID(t.q)
  urls.add(t.q.ep.url)
  if(t.r?.error==='deferred')continue
  if(candidatePassed(t))passed.add(k)
  else retry.set(k,t.q.num)
 }
 return selectPairs(candidates.filter(q=>retry.has(routeID(q))&&!passed.has(routeID(q))&&
   retry.get(routeID(q))!==q.num&&!urls.has(q.ep.url)),limit)
}
// Shared, local-only selection. Revalidate the identity and current route
// count even for a cached entry. This never advances a search cursor.
function collect(s,now){
 const idx=index(s,now),found=new Map()
 const keep=q=>{if(!found.has(q.ep.url)){q.score=weight(s,q,idx);found.set(q.ep.url,q)}}
 for(const q of [...(s.pairQueue||[]),...(s.batchQueue||[]),...(s.queue||[])]){
  if(!q.ep||!q.row||!q.x||q.x.id!==q.row.subjectId&&q.group!=='pair')continue
  if(q.row.kind==='动漫'&&(q.group!=='pair'||q.row.episodes&&q.row.episodes.length!==1))continue
  for(const t of pairRows(s,idx,q.num,{...q.row,episodes:[q.ep]},now,q.at,!!q.localEdition||!!q.showEdition))if(t.x.id===q.x.id)keep(t)
 }
 return {idx,found,keep}
}
export function cachedPairs(s,now){
 return [...collect(s,now).found.values()]
}
export async function discoverPairs(s,job,stats,now,{fetcher=fetchFeed,wait=delay,sites=providers,deadline=Date.now()+210000}={}){
 const {idx,found,keep}=collect(s,now),done=new Set()
 const numbering=collectNumbering(s,now)
 const cached=new Set([...found.values()].map(routeID)).size
 const window=pairWindow(s,idx,cached>=520?[26,18,4]:[36,48,6])
 // Leave one optional slot out of the 96 for a grouped request even
 // when the ordinary cold-start rotation has selected 90 titles.
 const bulk=job.accelerate&&job.pairs
 const focus=seriesWindow(s,idx,window.ordered,found,now,bulk?95:96)
 const groups=[...new Set(focus.ordered.map(lookupTerm))].filter(t=>norm(t).length>=1&&t.length<=90)
 stats.backupPlanned=focus.ordered.length
 stats.pendingTV=focus.ordered.filter(t=>t.tv).length
 stats.pendingMovies=focus.ordered.length-stats.pendingTV
 stats.sources={}
 // If a short series name yields a full page of unrelated results,
 // try the exact season after ordinary work. These are optional lookups.
 // Do not advance the fair rotation on success of a different query.
 const fallback=new Map(),alternateDone=new Set()
 for(const x of focus.ordered){
  const term=lookupTerm(x),season=x.tv&&!x.localId&&identifySeason(x.title)
  if(!season||norm(term).length>3||norm(term)!==season.key||norm(x.title)===season.key)continue
  const exact=x.title.replace(/\s+/gu,'')
  if(groups.includes(exact)||exact.length>70||(s.pairSearched?.[digest(exact)]||0)>now-6*hour)continue
  const group=fallback.get(term)||[]
  group.push({id:x.id,exact})
  fallback.set(term,group)
 }
 // Emit bounded counts only. Distinguish temporary failures from
 // deliberate overlay holds even when several searches returned a match.
 const seenHolds=new Set(),holdCounts=new Map()
 const hold=(f,ep,num,reason)=>{
  if(!/^[1-9]\d{4,9}$/.test(f.doubanId))return
  const key=f.doubanId+'|'+num+'|'+reason,item=key+'|'+ep.key
  if(seenHolds.has(item))return
  seenHolds.add(item)
  holdCounts.set(key,(holdCounts.get(key)||0)+1)
 }
 let extraSearches=0,extraMatches=0
 const cooldown=s.pairCooldown??={}
 const active=sites.filter(p=>!(cooldown[p.line]>now&&cooldown[p.line]<=now+24*hour))
 const directory=bulk?catalogBatches(s,idx,now,active,groups,found,
  f=>lookupTerm(target(f)),f=>shows.reviewed(f.doubanId)):null
 if(directory)stats.catalogBatches=directory.metrics
 await Promise.all(active.map(async p=>{
  const m=stats.sources[p.line]={requests:0,nonempty:0,errors:0,matched:0}
  let consecutive=0
  const search=groups.slice(),queued=new Set(groups)
  const batch=directory?.plans.get(p.line)
  for(let i=batch?-1:0;i<search.length;i++){
   const query=search[i],detail=i<0,extra=i>=groups.length
   if(!detail&&!extra&&batch?.covered(query)){done.add(query);continue}
   if(Date.now()>deadline||m.requests>=96||extra&&(m.errors>0||Date.now()+8000>deadline))break
   if(detail&&Date.now()+10000>deadline)continue
   if(m.requests)await wait(1100)
   if(Date.now()>deadline)break
   m.requests++
   if(detail)batch.begin()
   if(extra)extraSearches++
   try{
    const request=detail?{mode:'detail',ids:batch.ids}:{mode:'search',query}
    const rows=await fetcher(p,{...request,timeoutMs:6500})
    consecutive=0
    if(rows.length)m.nonempty++
    const hits=new Set()
    const offer=row=>{
     numbering?.offer(p.line,row)
     const rowsForFilm=pairRows(s,idx,p.line,row,now,now,false,hold)
     directory?.learn(p.line,row,rowsForFilm)
     m.matched+=rowsForFilm.length
     if(extra)extraMatches+=rowsForFilm.length
     for(const q of rowsForFilm){keep(q);hits.add(q.x.id)}
     return rowsForFilm
    }
    if(detail){batch.read(rows,offer);continue}
    if(extra)alternateDone.add(query)
    else done.add(query)
    for(const row of rows)offer(row)
    if(!extra&&rows.length>=12)for(const alt of fallback.get(query)||[]){
     if(search.length>=Math.min(96,groups.length+3))break
     if(hits.has(alt.id)||queued.has(alt.exact))continue
     queued.add(alt.exact);search.push(alt.exact)
    }
   }catch(error){
    if(detail)directory.metrics.errors++
    m.errors++;consecutive++
    const code=Number(error.httpStatus)
    m.reason=Number.isInteger(code)&&code>=100&&code<=599?'HTTP '+code:'transport'
    if([401,403,418,429,451].includes(code)){cooldown[p.line]=now+24*hour;break}
    if(consecutive>=3||m.errors>=6){cooldown[p.line]=now+3*hour;break}
   }
  }
  if(m.requests>m.errors)stats.feeds++
  stats.feedErrors+=m.errors
 }))
 directory?.save()
 window.commit(done)
 focus.commit(new Set([...done,...alternateDone]))
 stats.backupSearches=focus.ordered.filter(q=>done.has(lookupTerm(q))).length
 stats.backlogScanned=stats.backupSearches
 stats.queriesSaved=stats.backupSearches-done.size
 const correction=numbering?.plan()
 const pool=[...found.values()].filter(q=>!correction||q.x.id!=='2360882'||q.ep.key!=='167')
 const pilot=job.pilots?await pilotSearch(s,focus.ordered,now,stats,{fetcher,wait,large:true,deadline:deadline+40000,ordinary:new Set(pool.map(routeID))}):[]
 if(holdCounts.size)stats.heldEpisodes=Object.fromEntries([...holdCounts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,20))
 stats.pairSearch={cached,extraSearches,extraMatches,unique:new Set(pool.map(routeID)).size,candidates:pool.length,cooled:sites.length-active.length,
  focusTerms:focus.size,focusGaps:focus.need,protectionPicks:focus.protectionPicks,filmPicks:focus.filmPicks,localPicks:focus.localPicks,
  focusFound:new Set([...pool,...pilot].filter(q=>focus.ids.has(q.x.id)).map(routeID)).size}
 return {pool,pilot,focusIds:focus.ids,...(correction?{correction}:{})}
}
export function rememberPairs(s,pool,tested,adopted,stats){
 const performance=s.pairPerformance??={},bySite=stats.pairResults={}
 const tried=new Set(),done=new Set()
 for(const {q,r} of tested){
  if(q.group!=='pair'&&q.group!=='standby')continue
  const m=bySite[q.num]??={tried:0,saved:0,clear:0,quiet:0,ultra:0,overlays:0,errors:{}}
  m.tried++
  if(adopted.has(q.ep.url)){
   m.saved++;done.add(routeID(q))
   if(r?.adSignals===0&&r?.overlay===false){
    m.quiet++
    if(r.width>=1920&&r.height>=700)m.clear++
    if(r.width>=3840&&r.height>=1500)m.ultra++
   }
  }
  if(r?.overlay)m.overlays++
  if(!adopted.has(q.ep.url)){
   const category=r?.ok?'rejected':['screenUnavailable','timeout','accessDenied','rateLimited','hlsError','overlay','mediaDecode','blockedRequest','unsupportedMedia'].includes(r?.error)?r.error:'other'
   m.errors[category]=(m.errors[category]||0)+1
  }
  tried.add(q.ep.url)
 }
 for(const [id,m] of Object.entries(bySite)){
  const prev=performance[id]||{saved:0,tried:0},keep=Math.min(.75,120/Math.max(1,prev.tried))
  performance[id]={quiet:m.quiet+Math.round((prev.quiet??prev.clear??0)*keep),ultra:m.ultra+Math.round((prev.ultra||0)*keep),
   clear:m.clear+Math.round((prev.clear||0)*keep),saved:m.saved+Math.round(prev.saved*keep),tried:m.tried+Math.round(prev.tried*keep)}
 }
 const pending=pool.filter(q=>!tried.has(q.ep.url)&&!done.has(routeID(q)))
 const leaders=selectPairs(pending,1200)
 const urls=new Set(leaders.map(q=>q.ep.url))
 const waiting=pending.filter(q=>!urls.has(q.ep.url))
 // Distribute the remaining space among seasons too, so one large feed
 // cannot occupy every retry slot with the same few episodes.
 const next=selectPairs(waiting,1600-leaders.length)
 for(const q of next)urls.add(q.ep.url)
 s.pairQueue=[...leaders,...next,...waiting.filter(q=>!urls.has(q.ep.url))].slice(0,1600)
 // Cold chart, general and publishing runs can reuse a saved queue
 // without performing a dedicated search or initializing pairSearch.
 if(stats.pairSearch)stats.pairSearch.retained=s.pairQueue.length
 if(stats.sharedQueue)stats.sharedQueue.retained=s.pairQueue.length
}
