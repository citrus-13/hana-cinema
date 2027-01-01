import {episodeCuts} from './episode-cuts.mjs'
import {readFileSync} from 'node:fs'
import {allProviders,mediaOK,episodeEligible,checkPlayback,digest} from './rules.mjs'
import {readyRoutes,coveredParts,mainPart,paidRelease} from './coverage.mjs'
import {excluded} from './selection.mjs'
import {overseas} from './series-priority.mjs'
const hour=3600000,day=24*hour
const recentReport=JSON.parse(readFileSync(new URL('./partner-review.json',import.meta.url)))
const sites=new Set(allProviders.filter(p=>![1,212].includes(p.line)).map(p=>String(p.line)))
const fresh=(l,now)=>Number.isSafeInteger(l.checkedAt)&&l.checkedAt>now-day&&l.checkedAt<=now
const label=t=>t.film.id+'|'+t.ep.key
const independent=(ep,f)=>readyRoutes({lines:ep.lines.filter(l=>sites.has(l.provider)&&mediaOK(l.url,l.provider))},f)
const verified=(ep,film,now)=>readyRoutes({lines:ep.lines.filter(l=>sites.has(l.provider)&&fresh(l,now)&&mediaOK(l.url,l.provider))},film).length===2
// The local metadata sample is advisory only. These public URL hashes
// allow a bounded real playback recheck after a HEAD or playlist error.
// Skip newer results. The list supplies no new address or account data.
export function transportChecks(state,now,skip,paused,review=recentReport){
 if(!Number.isSafeInteger(review.at)||now<review.at||now>review.at+7*day||!Array.isArray(review.hashes))return []
 const hashes=new Set(review.hashes.slice(0,40)),used=new Set(skip),out=[]
 for(const film of state.catalog.films){
  if(!(film.kind==='电影'||overseas(film))||film.credit||excluded(film)||paidRelease(film)||state.catalog.cinema?.retry?.[film.id])continue
  for(const ep of state.items[film.id]){
   if(!episodeEligible(film,ep)||!mainPart(film,ep,now))continue
   const both=independent(ep,film)
   if(both.length!==2)continue
   for(const l of both){
    const hash=digest(l.url)
    if(!hashes.has(hash)||used.has(l.url)||!Number.isSafeInteger(l.checkedAt)||l.checkedAt>=review.at||
       paused.has(new URL(l.url).hostname)||state.pilotHealth?.[l.provider]?.until>now||
       state.probeRetry?.[hash]>now||state.partnerRetry?.[hash]>now||state.misses?.[hash]?.stamp>now-16*hour)continue
    used.add(l.url)
    const other=both.find(line=>line!==l)
    out.push({film,ep,l,other})
   }
  }
 }
 return out
}
// A previously verified stream may be several days older than its new
// backup. Revisit these partners only after all attempts to add a new
// route. On quiet runs a pair of older routes can be checked together.
export function partnerChecks(state,now,remaining,skip,paused){
 const capacity=Math.min(300,Math.floor((remaining-90000)/2650))
 if(!Number.isFinite(capacity)||capacity<=0)return []
 const used=new Set(skip),usage=new Map(),groups=[new Map(),new Map()]
 for(const film of state.catalog.films){
  if(!(film.kind==='电影'||overseas(film))||film.credit||excluded(film)||paidRelease(film)||state.catalog.cinema?.retry?.[film.id])continue
  for(const ep of state.items[film.id]){
   if(!episodeEligible(film,ep)||!mainPart(film,ep,now))continue
   const both=independent(ep,film)
   if(both.length!==2||both.some(l=>used.has(l.url))||verified(ep,film,now))continue
   const old=both.filter(l=>!fresh(l,now))
   if(!old.length||old.some(l=>!Number.isSafeInteger(l.checkedAt)||l.checkedAt<=0||l.checkedAt>now||
     paused.has(new URL(l.url).hostname)||state.pilotHealth?.[l.provider]?.until>now||
     state.probeRetry?.[digest(l.url)]>now||state.partnerRetry?.[digest(l.url)]>now||
     state.misses?.[digest(l.url)]?.stamp>now-16*hour))continue
   const other=both.find(l=>fresh(l,now))
   const group=groups[old.length-1]
   if(!group.has(film.id))group.set(film.id,[])
   group.get(film.id).push({film,ep,old,other,at:other?.checkedAt||Math.min(...old.map(l=>l.checkedAt))})
  }
 }
 const out=[]
 for(const map of groups){
  const lanes=[...map.values()].map(lane=>lane.sort((a,b)=>a.at-b.at))
  lanes.sort((a,b)=>Number(b[0].film.kind==='电影')-Number(a[0].film.kind==='电影')||a[0].at-b[0].at)
  for(let i=0;out.length<capacity&&lanes.some(lane=>lane.length>i);i++){
   for(const lane of lanes){
    const t=lane[i]
    if(!t||out.length+t.old.length>capacity||t.old.some(l=>used.has(l.url)||(usage.get(l.provider)||0)>=96))continue
    for(const l of t.old){
     used.add(l.url);usage.set(l.provider,(usage.get(l.provider)||0)+1)
     out.push({film:t.film,ep:t.ep,l,other:t.other})
    }
   }
  }
  if(out.length>=capacity-1)break
 }
 return out
}
// Positive-only refresh. Waiting, denied, failed and ambiguous results
// do not extend the public "checked" time or remove the previous route.
// Existing regular rechecks retain their independent failure quorum.
export function settlePartners(state,tasks,reports,now,apply){
 if(tasks.length!==reports.length)throw Error('Incomplete partner playback checks')
 const retry=new Map(Object.entries(state.partnerRetry||{}).filter(([k,until])=>
  /^[0-9a-f]{64}$/.test(k)&&Number.isSafeInteger(until)&&until>now&&until<=now+day))
 const groups=new Map(),already=new Set(),passed=[],stats={planned:tasks.length,checked:0,confirmed:0,both:0,deferred:0,conflicts:0}
 for(const [i,t] of tasks.entries()){
  const k=label(t),r=reports[i]
  if(!groups.has(k)){
   groups.set(k,[])
   if(verified(t.ep,t.film,now))already.add(k)
  }
  const h=digest(t.l.url)
  const prior=state.timings[h]||(t.other?state.timings[digest(t.other.url)]:0)
  const valid=!!r?.ok&&r.overlay!==true&&checkPlayback(r,t.film.kind,prior)&&(coveredParts(t.ep).length<2||r.duration>=3600||episodeCuts.runtime(t.film,t.ep,t.l,r.duration))
  groups.get(k).push({...t,r,h,valid})
  if(r?.error==='deferred')stats.deferred++
  else stats.checked++
 }
 for(const group of groups.values()){
  const [a,b]=group
  const conflict=a.valid&&b?.valid&&Math.abs(a.r.duration-b.r.duration)>Math.max(120,Math.min(a.r.duration,b.r.duration)*.12)
  if(conflict)stats.conflicts++
  for(const t of group){
   if(t.valid&&!conflict){passed.push(t);retry.delete(t.h)}
   else if(t.r?.error!=='deferred'){
    const restricted=['rateLimited','accessDenied'].includes(t.r?.error)
    retry.set(t.h,now+(restricted?day:6*hour))
   }
  }
 }
 apply(passed)
 stats.confirmed=passed.filter(t=>t.l.checkedAt===now).length
 for(const [k,group] of groups){
  if(already.has(k)||!group.some(t=>t.valid&&t.l.checkedAt===now))continue
  if(verified(group[0].ep,group[0].film,now))stats.both++
 }
 state.partnerRetry=Object.fromEntries([...retry].sort((a,b)=>b[1]-a[1]).slice(0,2000))
 return stats
}
