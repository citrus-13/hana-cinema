import {readFileSync} from 'node:fs'
import {acceptable,checkPlayback,digest,episodeEligible,flagged,mediaOK,onHold} from './rules.mjs'
import {distinctOrigin,mainPart,paidRelease,readyRoutes} from './coverage.mjs'
import {excluded} from './selection.mjs'
import {names} from './season-identity.mjs'

// Two established pairs were measured at least ten minutes apart.
// A third copy must match the independently rechecked longer release.
// Keep both existing links and never infer an audio track from 正片.
const hour=3600000
const fingerprint=row=>digest(JSON.stringify([row.kind,row.area,row.audio,row.director,row.actors,
 row.episodes.map(o=>[o.title,o.key,digest(o.url)])]))
export function runtimeReview(records){
 const lookup=new Map(records.map(a=>[a.id,a]))
 const topic='release-length|'+digest(records.map(a=>a.backup).join('|'))
 function anchor(f,e){
  const a=lookup.get(f?.id)
  if(!a||f.doubanId!==a.subject||f.title!==a.title||f.year!==a.year||f.area!==a.area||f.credit||
     f.kind!=='电影'||f.episodeCount!==1||e?.key!=='1'||e.lines?.length!==2||a.current-a.observed<600||
     Math.abs(a.current-a.seconds)>24||excluded(f)||paidRelease(f)||!episodeEligible(f,e))return
  const lines=readyRoutes(e,f)
  const l=lines.find(t=>t.provider==='23'&&digest(t.url)===a.reference)
  const previous=lines.find(t=>t.provider==='8'&&digest(t.url)===a.shorter)
  if(l&&previous&&lines.every(t=>mediaOK(t.url,t.provider)))return l
 }
 function needed(state,now){
  if(state.pilotTopics?.[digest(topic)]>now-4*hour)return []
  return records.flatMap(a=>{
   const films=state.catalog.films.filter(f=>f.doubanId===a.subject)
   const f=films[0],entry=state.items[a.id]?.[0]
   if(films.length!==1||!anchor(f,entry)||state.items[a.id].length!==1||state.catalog.cinema?.retry?.[a.id]||
      state.failedParts?.[a.backup]>now-24*hour||state.overlayHits?.[a.backup]>now-14*24*hour||
      state.probeRetry?.[a.backup]>now||state.mediaCooldown?.[new URL(anchor(f,entry).url).hostname]>now)return []
   return [{f,entry,code:a.code}]
  }).slice(0,2)
 }
 function agrees(f,entry,q,r,prior){
  const a=lookup.get(f?.id),l=anchor(f,entry)
  const {ep,row,x}=q
  if(!l||q.group!=='standby'||q.num!==251||q.runtimeReview!==true||q.reviewedMovie||q.localEdition||
     q.showEdition||q.omittedSeason||!Number.isSafeInteger(q.at)||x?.localId||x?.id!==a.subject||x.film?.id!==a.id||
     x.tv!==false||x.year!==a.year||x.title!==a.title||row?.subjectId!==a.subject||row.externalId!==a.code||
     row.kind!=='电影'||row.title!==a.title||row.year!==a.year||row.audioEdition||row.area!==a.area||
     !Array.isArray(row.episodes)||![1,2].includes(row.episodes.length)||
     !row.episodes.every(p=>p&&mediaOK(p.url,251)&&!onHold(p.url)&&!paidRelease(p)&&!flagged(f,p)&&episodeEligible(f,p))||
     fingerprint(row)!==a.bind||excluded(row)||paidRelease(row))return false
  const first=row.episodes[0],cast=names(row.actors)
  if(a.credits<5||[...names(f.actors)].filter(t=>cast.has(t)).length<a.credits||
     ep?.key!=='1'||ep.title!==first.title||first.url!==ep.url||digest(ep.url)!==a.backup||
     !mainPart(row,ep,q.at)||paidRelease(ep)||!episodeEligible(f,ep)||flagged(f,ep)||
     !acceptable({...row,episodes:[ep]},251)||!entry.lines.every(t=>distinctOrigin(t,{provider:251,url:ep.url})&&
       new URL(t.url).pathname!==new URL(ep.url).pathname))return false
  if(r===undefined)return true
  return l.checkedAt===q.at&&Number.isFinite(prior)&&Math.abs(prior-a.current)<=3&&
   checkPlayback(r,'电影',prior)&&r.overlay===false&&r.adSignals===0&&Number.isInteger(r.frameChecks)&&
   r.frameChecks>=3&&r.width>=640&&r.height>=360&&Math.abs(r.duration-a.seconds)<=3&&Math.abs(prior-r.duration)<=30
 }
 function choices(cards,rows,now,seen){
  return cards.flatMap(({f,entry,code})=>{
   const hits=rows.filter(t=>t.externalId===code)
   if(hits.length!==1)return []
   const row=hits[0],ep=row.episodes?.[0]
   if(!ep||seen.has(ep.url))return []
   const x={id:f.doubanId,title:f.title,year:f.year,tv:false,film:{id:f.id}}
   const q={x,row,ep:{...ep,key:'1'},num:251,group:'standby',at:now,score:0,runtimeReview:true}
   return agrees(f,entry,q)?[q]:[]
  })
 }
 return {anchor,topic,agrees,needed,choices}
}
export const releaseCheck=runtimeReview(JSON.parse(readFileSync(new URL('./runtime-review.json',import.meta.url))))
