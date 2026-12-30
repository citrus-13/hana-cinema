import {readFileSync} from 'node:fs'
import {acceptable,digest,flagged,mediaOK,onHold} from './rules.mjs'
import {distinctOrigin,mainPart,paidRelease,readyRoutes} from './coverage.mjs'
import {excluded} from './selection.mjs'
import {names,titleID} from './season-identity.mjs'

// Legacy movie cards without a subject. Both public directories returned
// these exact files. Check each release again without changing the card ID.
const hour=3600000
const castOK=(a,row)=>a.cast.length>=4&&a.cast.every(n=>names(row.actors).has(n))&&a.director===row.director
function original(a,f,entry){
 if(!a||!f||f.id!==a.id||f.doubanId||f.credit||f.title!==a.title||f.kind!=='电影'||
   f.year!==a.year||f.area!==a.area||f.episodeCount!==1||entry?.key!=='1'||!castOK(a,f)||paidRelease(f)||excluded(f))return false
 const lines=readyRoutes(entry,f)
 return lines.length===1&&lines[0].provider==='41'&&digest(lines[0].url)===a.primary&&mediaOK(lines[0].url,'41')
}
const close=(v,expected)=>Number.isFinite(v)&&v>=3600&&Math.abs(v-expected)<=3
export function reviewedMovies(records){
 const lookup=new Map(records.map(a=>[a.id,a]))
 const topic='catalog-film-v1|'+digest(records.map(a=>a.backup).join('|'))
 function agrees(f,entry,q,r,prior){
  const a=lookup.get(f?.id)
  const {ep,row,x}=q
  if(q.num!==251||q.group!=='standby'||q.reviewedMovie!==true||q.showEdition||q.omittedSeason||q.localEdition||
    !original(a,f,entry)||x.localId!==a.id||x.id!=='local-'+a.id||x.film?.id!==a.id||x.tv!==false||x.year!==a.year||
    x.title!==a.title||row?.subjectId!==a.subject||row.externalId!==a.code||row.audioEdition||row.kind!=='电影'||
    row.year!==a.year||row.title!==a.title||row.area!==a.region||row.audio!==a.audio||!castOK(a,row)||
    row.episodes?.length!==1||paidRelease(row)||excluded(row)||!acceptable(row,251))return false
  const alt=row.episodes[0],l=readyRoutes(entry,f)[0]
  if(ep?.key!=='1'||ep.title!==a.audio||alt.key!==ep.key||alt.title!==ep.title||alt.url!==ep.url||
    digest(ep.url)!==a.backup||flagged(f,ep)||onHold(ep.url)||!distinctOrigin(l,{provider:251,url:ep.url})||
    new URL(l.url).pathname===new URL(ep.url).pathname||!mainPart(f,entry,q.at)||!mainPart(row,ep,q.at))return false
  if(r===undefined)return true
  return r?.ok===true&&r.overlay===false&&r.frameChecks===3&&r.width>=640&&r.height>=360&&
   close(prior,a.prior)&&close(r.duration,a.next)&&Math.abs(prior-r.duration)<=prior*.05&&
   [prior,r.duration].every(sec=>Math.abs(a.minutes*60-sec)<=a.minutes*3)
 }
 function needed(state,now){
  if(state.pilotTopics?.[digest(topic)]>now-4*hour)return []
  const films=state.catalog.films
  return records.flatMap(a=>{
   const f=films.find(g=>g.id===a.id),entry=state.items[a.id]?.[0]
   if(!original(a,f,entry)||state.items[a.id].length!==1||films.some(g=>g.id!==a.id&&
     (g.doubanId===a.subject||titleID(g)===titleID(f)))||state.catalog.cinema?.retry?.[a.id]||
     state.failedParts?.[a.backup]>now-24*hour||state.overlayHits?.[a.backup]>now-14*24*hour||
     state.probeRetry?.[a.backup]>now)return []
   return [{code:a.code,f,entry}]
  }).slice(0,4)
 }
 function choices(cards,rows,now,seen){
  return cards.flatMap(({f,entry,code})=>{
   const hits=rows.filter(t=>t.externalId===code)
   if(hits.length!==1)return []
   const row=hits[0],ep=row.episodes?.[0]
   if(!ep||seen.has(ep.url))return []
   const x={id:'local-'+f.id,localId:f.id,title:f.title,year:f.year,tv:false,film:{id:f.id}}
   const q={x,row,ep,num:251,group:'standby',at:now,score:0,reviewedMovie:true}
   return agrees(f,entry,q)?[q]:[]
  })
 }
 return {topic,agrees,needed,choices}
}
export const reviewedFilms=reviewedMovies(JSON.parse(readFileSync(new URL('./reviewed-films.json',import.meta.url))))
