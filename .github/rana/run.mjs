import {shortCuts,shortFeature,checkOptional} from './optional-feature.mjs'
import {catalogSeasons} from './catalog-seasons.mjs'
import {seasonRecovery} from './season-recovery.mjs'
import {episodeCuts} from './episode-cuts.mjs'
import {releaseCheck} from './runtime-review.mjs'
import {recoverPaired} from './paired-episodes.mjs'
import {recoverReferences} from './reference-recheck.mjs'
import {singleReport} from './single-report.mjs'
import {cuts} from './feature-cuts.mjs'
import {correctNumbering} from './numbering.mjs'
import {shows,showTiming} from './show-editions.mjs'
import {partnerChecks,settlePartners,transportChecks} from './partner.mjs'
import {confirmedTrack} from './audio-editions.mjs'
import {checkOpenAlternates} from './open-alternates.mjs'
import {yearCandidate,reachTotals,admitPair,discoverPairs,planPairChecks,pairTotals,rememberPairs,rescuePairs,remainingPairs,referenceChecks,cachedPairs,needsReference} from './pairing.mjs'
import {additionalChecks,saveBatch} from './accelerate.mjs'
import {screenedStandby,mergePilots,closePilots} from './standby.mjs'
import {seriesWindow,overseas} from './series-priority.mjs'
import {eventLog,refreshCinema,dayInChina} from './cinema.mjs'
import {relatedStandbys,standbyParts,routeStats,distinctOrigin,readyRoutes,coveredParts,overlapsPair,coverageIndex,continuations,sameNumbering,orderParts,comedy,mainPart,paidRelease,recent,rememberFailures} from './coverage.mjs'
import {excluded} from './selection.mjs'
import {appendFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {differentCut,pairBinding,segmentHosts,reviewedFile,reviewedFallback,onHold,firstPlayable,quietHD,norm,allowedHosts,providers,allProviders,isStandbyProvider,episodeEligible,episodic,checkPlayback,orderLines,summarize,attach,plan,digest,makeFilm,mediaOK,toLine} from './rules.mjs'
import {readBase,validate,restore,persist} from './state.mjs'
import {refreshCharts} from './charts.mjs'
import {watchedMovie,inspectedFeature} from './backlog.mjs'
import {durationMatches,alternatives,candidatePassed,preferMeasured} from './alternatives.mjs'
import {discover,takeCandidates} from './discovery.mjs'

const trustedProviders=new Set(['10','19','212',...allProviders.map(p=>String(p.line))])
const day=86400000
function locations(state){
 const byId=new Map(),byFilm=new Map()
 for(const f of state.catalog.films){
  if(f.doubanId&&(!byId.has(f.doubanId)||byId.get(f.doubanId).verified<f.verified))byId.set(f.doubanId,f)
  byFilm.set(f.id,f)
 }
 return {byId,byFilm}
}
// Retest a standby alongside its primary within the existing extra-line
// budget. Preserve at least half the slots for the ordinary oldest-first
// rotation, including episodes that have no backup yet.
export function pairRechecks(primaries,extras,budget){
 if(budget<=0)return []
 const current=new Map(primaries.map(t=>[t.ep,t.l]))
 const paired=new Set()
 for(const task of extras){
  if(paired.size>=Math.floor(budget/2))break
  const main=current.get(task.ep)
  if(!main||!distinctOrigin(main,task.l))continue
  const ready=readyRoutes(task.ep,task.film)
  if(!ready.includes(main)||!ready.includes(task.l))continue
  paired.add(task)
  current.delete(task.ep)
 }
 return [...paired,...extras.filter(t=>!paired.has(t))].slice(0,budget)
}
export function regular(state,job,now){
 const variety=[],primary=[],extras=[],retries=[],untested=[],priority=[],gaps=[]
 for(const film of state.catalog.films){
  // Only pinned URLs may bypass the ordinary feature-length requirement.
  // Revisit both the primary and the standby even after a previous failure.
  if(film.credit){
   for(const ep of state.items[film.id])for(const l of ep.lines){
    const pin=reviewedFile(l.url)
    if(pin?.id!==film.id||pin.provider!==l.provider||!pin.seconds||!episodeEligible(film,ep))continue
    const age=now-(state.misses[digest(l.url)]?.stamp||l.checkedAt||0)
    if(job.dry||age>=12*3600000)priority.push({film,ep,l,age})
   }
   continue
  }
  const hot=comedy(film)&&recent(film,now)&&!excluded(film)&&!paidRelease(film)
  const missing=[]
  let first=true
  let fallback,alternative
  const opening=firstPlayable(film,state.items[film.id])
  const chosen=film.kind==='综艺'?[...state.items[film.id]].reverse():state.items[film.id]
  for(const ep of chosen){
   if(!episodeEligible(film,ep)||paidRelease(film)||paidRelease(ep))continue
   if(film.kind==='综艺'&&!mainPart(film,ep,now))continue
   const gap=(hot||film.kind==='剧集')&&!ep.lines.some(l=>l.state==='ok'&&!onHold(l.url))
   const ready=readyRoutes(ep,film)
   let candidate
   for(const l of ep.lines){
    if(!trustedProviders.has(l.provider)||!mediaOK(l.url,l.provider))continue
    if(onHold(l.url)&&!reviewedFallback(film,ep,l))continue
    const age=now-(state.misses[digest(l.url)]?.stamp||l.checkedAt||0)
    if(l.width>=3840&&l.height>=1500){
     if(job.dry||age>=12*3600000)priority.push({film,ep,l,age})
     continue
    }
    if(l.state==='ok'){
     const list=first?primary:extras
     first=false
     list.push({film,ep,l,age})
    }else if((film.verified||gap)&&(l.state==='unknown'||l.state==='bad'&&age>=7*day&&(gap||ready.length===1&&distinctOrigin(ready[0],l)))&&age>=day){
     if(gap){
      if(!candidate||age>candidate.age)candidate={film,ep,l,age}
      continue
     }
     // Test at most one alternate per title. Prefer the actual start episode.
     const spare=ready.length===1&&distinctOrigin(ready[0],l)
     const score=(spare?10:0)+(ep===opening?2:0)+(!quietHD(film,ep.lines[0])?4:0)+(['22','23','41'].includes(l.provider)?1:0)
     if(!alternative||score>alternative.score||score===alternative.score&&age>alternative.age)alternative={film,ep,l,age,score,...(spare?{backup:true,samples:film.kind==="电影"?3:2}:{})}
    }else if(!film.verified&&age>=day&&(!fallback||age>fallback.age)){
     fallback={film,ep,l,age}
    }
   }
   if(candidate)(hot?variety:missing).push(candidate)
   if(!film.verified&&fallback)break
  }
  if(missing.length)gaps.push(missing.sort((a,b)=>b.age-a.age||a.ep.key.localeCompare(b.ep.key,'zh-Hans',{numeric:true})))
  if(fallback)retries.push(fallback)
  if(alternative)untested.push(alternative)
 }
 // Rotate previously unavailable titles back through the normal guarded check.
 for(const list of [primary,extras,retries])list.sort((a,b)=>b.age-a.age||a.film.id.localeCompare(b.film.id))
 if(job.dry||job.weekly&&job.publish){
  const sample=[]
  for(const p of trustedProviders){
   for(const c of [...primary,...extras].filter(x=>x.l.provider===p).slice(0,2))sample.push(c)
  }
  return [...priority,...sample]
 }
 // Budget enough per slot for a daily round of active titles. Rotate alternates separately.
 untested.sort((a,b)=>b.score-a.score||b.age-a.age||a.film.id.localeCompare(b.film.id))
 const pick=(list,n)=>list.filter(t=>t.age>=20*3600000).slice(0,n)
 // Share the existing recheck budget across titles. Keep the cursor in the private draft.
 gaps.sort((a,b)=>a[0].film.id.localeCompare(b[0].film.id))
 variety.sort((a,b)=>b.film.year.localeCompare(a.film.year)||b.ep.key.localeCompare(a.ep.key,'zh-Hans',{numeric:true}))
 const pending=[]
 const counts=new Map()
 for(const t of variety){
  const n=counts.get(t.film.id)||0
  if(n>=(job.fill?8:2))continue
  counts.set(t.film.id,n+1)
  pending.push(t)
  if(pending.length>=(job.fill?24:6))break
 }
 const slots=(job.fill?40:24)-pending.length
 const {selected,positions}=seriesWindow(state,'episodeAfter',gaps,slots,g=>g[0].film,g=>g[0].film.id)
 Object.assign(state,positions)
 for(let i=0;i<4&&pending.length<(job.fill?40:24);i++)for(const g of selected){
  if(g[i])pending.push(g[i])
  if(pending.length===(job.fill?40:24))break
 }
 const recheck=primary.filter(t=>state.catalog.cinema?.retry?.[t.film.id]&&t.age>=2*3600000).slice(0,8)
 for(const t of recheck)primary.splice(primary.indexOf(t),1)
 if(job.fill){
  const standby=untested.filter(t=>t.backup).slice(0,12)
  return [...recheck,...pending,...standby,...retries.slice(0,Math.max(0,40-pending.length-standby.length))]
 }
 const scheduled=[...priority,...recheck,...pick(primary,Math.ceil(primary.length/7))]
 const budget=Math.min(85-pending.length,Math.ceil(extras.length/7))
 const extra=pairRechecks(scheduled,extras.filter(t=>t.age>=20*3600000),budget)
 return [...scheduled,...pending,...extra,...retries.slice(0,15),...untested.slice(0,12)]
}
// A fill pass otherwise tests almost exclusively gaps and broken links.
// Check one previously healthy line per ordinary provider without touching
// the recheck queue or counting controls as new links or recovery evidence.
export function fillControls(state,review,now){
 const chosen=new Map(),skip=new Set(review.map(t=>t.l.url))
 const active=new Set(providers.map(p=>String(p.line)))
 for(const film of state.catalog.films){
  if(film.credit||!film.verified||excluded(film)||paidRelease(film)||state.catalog.cinema?.retry?.[film.id])continue
  for(const ep of state.items[film.id]){
   if(!episodeEligible(film,ep)||!mainPart(film,ep,now)||paidRelease(ep))continue
   for(const l of readyRoutes(ep,film)){
    if(!active.has(l.provider)||!Number.isFinite(l.checkedAt)||l.checkedAt>now||now-l.checkedAt>7*day||
      l.checkedAt<=(chosen.get(l.provider)?.checkedAt||0)||skip.has(l.url)||
      !mediaOK(l.url,l.provider)||state.misses[digest(l.url)])continue
    chosen.set(l.provider,l)
   }
  }
 }
 return [...chosen.values()].map(l=>({url:l.url,provider:l.provider,priority:-2}))
}
export function checkAvailability(reviewed,controls){
 const tested=controls.filter(r=>r?.error!=='deferred')
 const good=tested.filter(r=>r?.ok).length
 if(tested.length>=4&&good*4<tested.length)throw Error('Playback controls unavailable, last publication retained')
 if(reviewed.length>=5&&!good&&!reviewed.some(t=>t.r?.ok))throw Error('Playback checks unavailable, last publication retained')
}
const knownFailures=new Set(['accessDenied','rateLimited','overlay','blockedRequest','browserUnavailable','chromeUnavailable','invalidAllowlist','invalidTarget','hlsError','probeError','screenUnavailable','seekFailed','seekUnavailable','timeout','unsupportedMedia','browserProbeFailed','mediaNetwork','mediaDecode','qualityCheckFailed','playbackBlocked','playbackFailed'])
// Keep only fixed diagnostic buckets. No hostnames, raw errors or
// request data from the playback page should enter public run logs.
export function mediaFailureStages(targets,results){
 const out={}
 for(const [i,r] of results.entries()){
  if(r?.ok||r?.error!=='hlsError'||typeof r.mediaStage!=='string'||
   !/^(?:manifest|level|segment|stream)-(?:missing|server|format|transport|response)$/.test(r.mediaStage))continue
  const p=String(targets[i]?.provider)
  if(!/^[1-9]\d{0,2}$/.test(p))continue
  const group=out[p]??={}
  group[r.mediaStage]=(group[r.mediaStage]||0)+1
 }
 return out
}
export function playbackFailures(results){
 const out={}
 for(const r of results){
  if(r.ok||r.error==='deferred')continue
  const reason=knownFailures.has(r.error)?r.error:'other'
  out[reason]=(out[reason]||0)+1
 }
 return out
}
// Compare the two original files at the same eight positions as later cuts.
// A failed OCR pass is not an outage. These checks are isolated from the
// ordinary health quorum and never cause a playable file to be demoted.
export function originalFeatureChecks(state,job,now,review){
 if(!job.fill||job.dry||job.pairs||now-(state.featureCheckedAt||0)<day||
    now-(state.featureAttemptAt||0)<3*3600000)return
 const film=state.catalog.films.find(f=>f.id==='8f6fa4c7c871481ea2c3')
 if(film?.doubanId!=='36011202'||film.year!=='2026'||film.kind!=='电影'||
    film.title!=='复仇者联盟5'||excluded(film)||paidRelease(film))return
 const es=state.items[film.id]
 const ep=es?.length===1&&es[0]
 if(!ep||ep.key!=='1'||!episodeEligible(film,ep)||paidRelease(ep)||!mainPart(film,ep,now))return
 for(const l of readyRoutes(ep,film)){
  if(!shortFeature(l)||!mediaOK(l.url,l.provider)||onHold(l.url)||state.probeRetry?.[digest(l.url)]>now)continue
  const selected=review.find(t=>t.l.url===l.url)
  if(selected&&(selected.reference||selected.backup||selected.l!==l))continue
  const t=selected||{film,ep,l}
  t.featureCheck=true;t.samples=8
  if(!selected)review.push(t)
 }
}
export function originalResults(state,review,stats,now){
 const reports=review.filter(t=>t.featureCheck&&shortFeature(t.l)&&t.r&&t.r.error!=='deferred')
 if(!reports.length)return []
 const count=n=>Number.isFinite(n)&&n>=0?Math.round(n):0
 state.featureAttemptAt=now
 stats.originalFeatures=reports.map(({l,r})=>({
  subject:'36011202',provider:Number(l.provider),ok:r.ok===true,frames:count(r.frameChecks),
  width:count(r.width),height:count(r.height),seconds:count(r.duration),
  overlay:typeof r.overlay==='boolean'?r.overlay:null,signals:Number.isInteger(r.adSignals)?r.adSignals:null,
  errors:playbackFailures([r])
 }))
 const complete=reports.filter(({r})=>r.frameChecks===8&&r.width>0&&r.height>0&&
  Number.isFinite(r.duration)&&Math.abs(r.duration-8536)<=4&&
  (r.ok===true&&r.overlay===false||r.error==='overlay'&&r.overlay===true))
 if(new Set(complete.map(t=>t.l.provider)).size===shortCuts.size)state.featureCheckedAt=now
 for(const {l,r} of complete){
  const suffix=' · 疑似画面广告'
  if(r.overlay&&!l.label.includes(suffix))l.label+=suffix
  if(!r.overlay&&l.label.includes(suffix))l.label=l.label.replace(suffix,'')
 }
 return complete.filter(t=>t.r.ok===true&&t.r.overlay===false)
}
export function resultExisting(state,tests,metrics,now){
 tests=tests.filter(t=>t.r?.error!=='deferred')
 const affected=new Set()
 const successes=new Set(tests.filter(t=>t.r?.ok).map(t=>t.l.provider))
 const quorum=tests.length>0&&tests.filter(t=>t.r?.ok).length/tests.length>=.5
 for(const {film,ep,l,r,backup,samples} of tests){
  if(r?.error==='accessDenied'||r?.error==='rateLimited')continue
  if(backup){
   const main=readyRoutes(ep,film)[0]
   const prior=main&&state.timings[digest(main.url)]
   if(!main||!distinctOrigin(main,l)||r?.overlay!==false||r?.frameChecks!==samples||
     !checkPlayback(r,film.kind,prior)||coveredParts(ep).length>1&&r.duration<3600&&!episodeCuts.runtime(film,ep,l,r.duration)){
    if(l.state!=='ok')l.checkedAt=now
    continue
   }
  }
  const k=digest(l.url)
  const pin=reviewedFile(l.url)
  const fixed=pin?.id===film.id&&pin.provider===l.provider?pin.seconds:0
  const knownShort=film.doubanId==='39016966'&&film.year==='2026'?1762:
    film.id==='6e96483022d9ddc10dc6'&&film.year==='2025'?1260:0
  const shortSeries=episodic(film)&&l.state==='ok'&&(
    state.timings[k]>0&&state.timings[k]<420||
    state.items[film.id].some(item=>item.key!==ep.key&&item.lines.some(alt=>alt.provider===l.provider&&alt.state==='ok')))
  if(!episodeEligible(film,ep)||paidRelease(film)||!mainPart(film,ep,now))continue
  if(film.kind==='综艺'&&r?.ok&&r.duration<900&&l.state!=='ok'){l.checkedAt=now;continue}
  const accepted=fixed
   ?checkPlayback(r,'短集',fixed)&&Math.abs(r.duration-fixed)<=3
   :checkPlayback(r,knownShort?'短片':shortSeries?'短集':film.kind,state.timings[k]||knownShort)
  if(!accepted){
   // Move past a broken draft line even when an entire provider is down.
   if(l.state!=='ok')l.checkedAt=now
   const standby=fixed&&tests.some(t=>t.ep===ep&&t.l!==l&&
    checkPlayback(t.r,'短集',fixed)&&Math.abs(t.r.duration-fixed)<=3)
   if(!quorum||!(standby||successes.has(l.provider)))continue
   if(state.catalog.cinema&&film.episodeCount===1&&ep.lines.filter(t=>t.state==='ok'&&!onHold(t.url)).every(t=>t===l||state.misses[digest(t.url)])){
    state.catalog.cinema.retry??={}
    state.catalog.cinema.retry[film.id]=now
   }
   const prior=state.misses[k]
   if(prior&&now-prior.stamp<16*3600000)continue
   state.misses[k]={stamp:now,count:(prior?.count||0)+1}
   if(film.doubanId)state.retry[film.doubanId]=now
   if(state.misses[k].count>=2){l.state='bad';l.checkedAt=now;affected.add(film);metrics.down++}
   continue
  }
  if(state.catalog.cinema?.retry)delete state.catalog.cinema.retry[film.id]
  delete state.misses[k]
  state.timings[k]=r.duration
  if(film.doubanId==='36011202'&&l.label.startsWith('149分钟版 · 疑似画面广告 · ')&&
    (Math.abs(r.duration-8977)>4||r.width!==1920||r.height!==1080||r.adSignals!==0)){
   l.state='bad';l.checkedAt=now;affected.add(film);continue
  }
  if(film.doubanId==='36011202'&&/ · (?:约150|142)分钟版$/.test(l.label)){
   const current=l.label.endsWith('142分钟版')?8536:8977
   if(Math.abs(r.duration-current)>4)l.label=l.label.split(' · ')[0]
  }
  Object.assign(l,{state:'ok',ms:Math.round(r.ms),height:r.height,width:r.width,checkedAt:now,bitrate:Math.round(l.sizeBytes?8*l.sizeBytes/r.duration:r.bitrate||0),adSignals:r.adSignals})
  affected.add(film);metrics.confirmed++
 }
 for(const film of affected){
  const eps=state.items[film.id]
  for(const ep of eps)ep.lines=orderLines(ep.lines)
  if(film.kind==='综艺')orderParts(film,eps,now)
  summarize(film,eps)
 }
}
export function resultNew(state,tests,metrics,now,referenceReports){
 const adopted=new Set()
 const {byId,byFilm}=locations(state)
 const globalUrls=new Set(Object.values(state.items).flatMap(es=>es.flatMap(e=>e.lines.map(l=>l.url))))
 for(const {q,r} of tests){
  const {ep,x,row,num}=q
  if(q.legacyRescue&&(num!==251||q.at!==now||q.group!=='standby'||!x.localId||x.localId!==x.film?.id))continue
  if(q.animatedStandby&&(num!==251||q.at!==now||q.group!=='standby'||!x.film?.id))continue
  if(q.episodeCut&&(q.group!=='pair'||!episodeCuts.lookup(num,row,ep)))continue
  if(q.runtimeReview&&(num!==251||q.group!=='standby'||q.at!==now||!x.film?.id))continue
  if(q.reviewedMovie&&(num!==251||!x.localId||q.group!=='standby'))continue
  if(differentCut(row,num)||paidRelease(row)||!mainPart(row,ep,now)||excluded(x)||excluded(row)||!mediaOK(ep.url,num)||globalUrls.has(ep.url)||onHold(ep.url))continue
  const track=state.catalog.cinema?.tracks?.[x.id]
  if(track&&(excluded(track)||(!byId.has(x.id)&&track.date>dayInChina(now)&&!(track.digital&&track.digital<=dayInChina(now)))))continue
  if(r?.overlay===true||!durationMatches(q,r?.duration))continue
  if(watchedMovie(x.id)&&!candidatePassed({q,r}))continue
  if(x.id==='2264570'&&(!r?.ok||r.overlay!==false||!(r.frameChecks>=3)))continue
  if(track?.minutes&&!x.tv&&Math.abs(r.duration-track.minutes*60)>Math.max(300,track.minutes*6))continue
  let f=byId.get(x.id)
  if(x.localId){
   f=byFilm.get(x.localId)
   if(!f||f.doubanId||x.id!=='local-'+f.id||f.title!==x.title||f.year!==x.year||!episodeEligible(f,ep))continue
  }
  if(q.showEdition||shows.find(num,row)){
   if(!f||!q.showEdition||!x.tv||!['pair','standby'].includes(q.group)||
      (q.group==='standby')!==isStandbyProvider(num)||!shows.find(num,row))continue
  }
  if(f&&(excluded(f)||f.kind!==row.kind&&q.group!=='pair'&&!q.showEdition||f.year!==x.year||!x.tv&&f.episodeCount>1))continue
  let entry=f&&state.items[f.id].find(e=>e.key===ep.key)
  if(q.catalogSeason&&!catalogSeasons.accepts(state,q,r,now))continue
  if(q.seasonRepair&&!seasonRecovery.accepts(state,q,r,now))continue
  if(x.localId&&!entry&&q.seasonRepair!==true&&q.catalogSeason!==true)continue
  const reference=q.runtimeReview?releaseCheck.anchor(f,entry):entry&&(q.group==='pair'||row.audioEdition||q.showEdition||q.omittedSeason||q.reviewedMovie)&&readyRoutes(entry,f)[0]
  if(row.audioEdition&&!confirmedTrack(f,entry,q,r,reference&&state.timings[digest(reference.url)]))continue
  if((q.group==='pair'||pairBinding(ep.url))&&!admitPair(f,entry,q,r,reference&&state.timings[digest(reference.url)],state,now,referenceReports))continue
  if(isStandbyProvider(num)&&(!r||!screenedStandby(f,entry,q,r,reference&&state.timings[digest(reference.url)])))continue
  if(f&&!episodeEligible(f,ep))continue
  const prior=reference&&state.timings[digest(reference.url)]||entry?.lines.map(l=>state.timings[digest(l.url)]).find(Boolean)
  const knownShort=x.id==='39016966'&&x.year==='2026'
  if(row.kind==='综艺'&&(r?.duration<900||f&&!sameNumbering(state.items[f.id],ep)))continue
  if(row.kind==='剧集'){
   if(ep.key==='1-2'&&!/^第0?1[-+至]0?2集$/.test(ep.title))continue
   // Only the already existing, verified exact cut can reuse a key
   // which coexists with an older combined or split selector.
   if(!q.episodeCut&&coveredParts(ep).length>1&&r?.duration<3600)continue
   if(!q.episodeCut&&f&&overlapsPair(state.items[f.id],ep))continue
  }
  if(!checkPlayback(r,x.tv?'剧集':knownShort?'短片':'电影',prior||(knownShort?1762:0)))continue
  if(!f){
   if(row.kind==='剧集'&&r.duration<900&&row.genres?.includes('短片'))continue
   f=makeFilm(row,x,now)
   // Do not create a second card when a legacy title has no rating ID yet.
   // Preserve the existing card and avoid guessing an ID for ambiguous films.
   if(byFilm.has(f.id)||state.catalog.films.some(old=>old.year===f.year&&norm(old.title)===norm(f.title)&&!old.doubanId))continue
   state.catalog.films.push(f);state.items[f.id]=[]
   byId.set(x.id,f);byFilm.set(f.id,f);metrics.added++
  }
  const es=state.items[f.id]
  if(!entry){
   if(!x.tv&&es.length)continue
   entry={key:ep.key,title:x.tv?ep.title:'正片',lines:[]}
   es.push(entry);metrics.episodes++
   if(x.tv)metrics.newParts=(metrics.newParts||0)+1
   orderParts(f,es,now)
   f.updated=now
  }
  const line=toLine(row,ep,num,r,now)
  if(q.animatedStandby)line.label+=' · 英语'
  if(inspectedFeature(q))line.label+=' · 约150分钟版'
  const prev=entry.lines[0]
  if(/^(?:TC|CAM|抢先版)/i.test(entry.title)&&ep.title)entry.title=ep.title
  const ranked=orderLines([...entry.lines,line])
  if(ranked.filter(l=>l.state==='ok').indexOf(line)>=3)continue
  // Keep legacy alternatives available, but only adopt a fourth measured version if stronger.
  if(inspectedFeature(q))for(const old of ranked){
   if(old===line||old.label.includes('分钟版'))continue
   if(state.timings[digest(old.url)]&&Math.abs(state.timings[digest(old.url)]-8536)>4)continue
   if(shortFeature(old))old.label+=' · 142分钟版'
  }
  entry.lines=ranked
  if(state.catalog.cinema?.retry)delete state.catalog.cinema.retry[f.id]
  if(prev&&ranked[0]===line){
   metrics.upgraded++
   if(watchedMovie(x.id))f.updated=now
  }
  if(q.group)metrics[q.group+'Lines']=(metrics[q.group+'Lines']||0)+1
  metrics.newLines++
  if(q.showEdition&&q.group==='pair'&&!showTiming(q,r,prior))metrics.intervalMatches=(metrics.intervalMatches||0)+1
  adopted.add(ep.url)
  globalUrls.add(line.url);state.timings[digest(line.url)]=r.duration
  delete state.retry[x.id]
  summarize(f,es)
 }
 attach(state.catalog)
 return adopted
}
// Spare capacity only. Recheck a stale primary before a new candidate
// is compared to it. Do not retry paused origins or change the current
// route on a one-off timeout. These are not new-route successes.
export function primaryChecks(state,eligible,now,remaining,skip,paused){
 const capacity=Math.min(160,Math.floor((remaining-70000)/2150))
 if(!Number.isFinite(capacity)||capacity<=0)return []
 const allowed=new Set(providers.map(p=>String(p.line)))
 const byFilm=new Map(state.catalog.films.map(f=>[f.id,f]))
 const out=[],usage=new Map(),seen=new Set(skip)
 for(const {q} of eligible){
  if(out.length>=capacity)break
  if(q.group!=='pair'&&q.group!=='standby')continue
  const film=byFilm.get(q.x.film?.id)
  if(!film||film.credit||excluded(film)||paidRelease(film)||!(film.kind==='电影'||overseas(film)))continue
  const ep=state.items[film.id]?.find(e=>e.key===q.ep.key)
  if(!ep||!mainPart(film,ep,now)||!episodeEligible(film,ep))continue
  const routes=readyRoutes(ep,film)
  const l=routes[0]
  if(routes.length!==1||!l||!allowed.has(l.provider)||!mediaOK(l.url,l.provider)||
     !distinctOrigin(l,{url:q.ep.url,provider:q.num})||seen.has(l.url)||
     !(l.checkedAt>0&&l.checkedAt<=now-day)||paused.has(new URL(l.url).hostname)||
     state.misses?.[digest(l.url)]||state.probeRetry?.[digest(l.url)]>now)continue
  const n=usage.get(l.provider)||0
  if(n>=64)continue
  usage.set(l.provider,n+1)
  seen.add(l.url);out.push({film,ep,l})
 }
 return out
}
export function newTarget(q){
 const premiere=q.catalogSeason||q.legacyRescue||q.seasonRepair||q.episodeCut||q.x.id==='2264570'||q.need==='unconfirmed'||q.showEdition||q.omittedSeason||q.localEdition||!q.x.tv||q.ep.key==='1'||coveredParts(q.ep).length===2
 return {url:q.ep.url,provider:String(q.num),samples:watchedMovie(q.x.id)||q.animatedStandby?8:premiere?3:2}
}
// Only per-origin expiry times on the fixed public allowlist survive a run.
// Do not turn a runner's access denial into a public playback downgrade.
export function mediaPauses(state,now){
 const stored=state.mediaCooldown||{}
 const pausedHosts=new Set(allowedHosts.filter(h=>Number.isSafeInteger(stored[h])&&stored[h]>now&&stored[h]<=now+day))
 const existing=new Set(pausedHosts)
 return {pausedHosts,save(){
  state.mediaCooldown=Object.fromEntries([...pausedHosts].filter(h=>allowedHosts.includes(h)).map(h=>[h,existing.has(h)?stored[h]:now+day]))
 }}
}
// The existing schedule visits every local hour. A late or coalesced run
// still refreshes the general discovery rotation before it gets stale.
// Only spend leftover time after other checks. Reserve three minutes for
// references, recovery and publication and at least 12 s per extra target.
export function seasonHeadroom(job,results,remaining,occupied){
 if(!job.accelerate||job.dry||!Number.isFinite(remaining)||!Number.isSafeInteger(occupied)||occupied<0)return 0
 const attempts=results.filter(t=>t&&t.error!=='deferred')
 const ok=attempts.filter(t=>t.ok).length
 if(ok<12||ok*2<attempts.length)return 0
 const cap=job.fill?240:job.daily?184:140
 return Math.max(0,Math.min(16,cap-occupied,Math.floor((remaining-180000-occupied*4000)/12000)))
}
export function maintenanceMode(request,state,now){
 if(request!=='rotate')return request
 const age=now-state.lastDiscoveryAt
 // A long wait between timers must not starve dedicated pairing.
 return (age>=0&&age<165*60000)||state.lastRotation==='discover'?'pairs':'discover'
}
export async function maintain(root,cache,request,now=Date.now(),deps={}){
 const deadline=Date.now()+25*60000
 const {base,state,warm}=restore(root,cache)
 const mode=maintenanceMode(request,state,now)
 const job=plan(mode,now)
 const rotation=request==='rotate'
 if(rotation)state.lastRotation=mode
 job.pilots=!job.dry
 job.accelerate=!job.dry
 const stats={mode,warm,feeds:0,feedErrors:0,updated:[],failed:[],confirmed:0,down:0,added:0,episodes:0,upgraded:0,newLines:0}
 stats.pairBefore=pairTotals(state)
 const singlesBySource=job.pairs?singleReport(state):null
 stats.reachBefore=reachTotals(state)
 if(job.charts){
  const b=await (deps.charts||refreshCharts)(state.catalog.board,{weekly:job.weekly,now})
  state.catalog.board=b.board;stats.updated=b.updated;stats.failed=b.failed
 }
 attach(state.catalog)
 if(!job.dry&&!job.pairs&&!deps.discover)await refreshCinema(state,now,stats)
 const found=await (deps.discover||(job.pairs?discoverPairs:discover))(state,job,stats,now)
 if(!job.dry&&!job.pairs&&stats.feeds)state.lastDiscoveryAt=now
 const pilot=job.pairs?found.pilot:found
 const pairPlan=job.pairs?planPairChecks(found.pool,pilot):null
 const pending=job.pairs?pairPlan.pending:takeCandidates(state,job.dry?2:job.fill?80:job.daily?70:job.charts?46:32)
 const review=job.pairs?additionalChecks(state,[],[...pending,...pilot],now,144).reviews:regular(state,job,now)
 const follow=job.dry||job.pairs?[]:continuations(state,pending,job.fill?24:12,now)
 stats.continuationTests=follow.length
 pending.push(...follow)
 // Regular scheduled passes also follow up, without adding another workflow.
 const limit=job.fill?(relatedStandbys(state,now).length?44:24):job.daily?16:8
 const standby=job.dry||job.pairs?[]:standbyParts(state,pending,now,limit)
 stats.standbyEpisodeTests=standby.length
 pending.push(...standby)
 pending.push(...mergePilots(Array.isArray(pilot)?pilot:[],pending))
 if(job.pairs){
  const editions=pending.filter(q=>q.showEdition||q.omittedSeason||q.reviewedMovie||q.runtimeReview)
  const others=pending.filter(q=>!q.showEdition&&!q.omittedSeason&&!q.reviewedMovie&&!q.runtimeReview)
  // Measure the exact films before spending the existing reference
  // budget on lower-priority matches. Ordinary candidates can wait.
  const first=others.filter(q=>q.row.audioEdition?.single)
  review.push(...referenceChecks(state,[...editions,...first,...others.filter(q=>!q.row.audioEdition?.single)],16+editions.length))
 }
 else if(!job.dry&&pending.some(q=>q.row.audioEdition||q.showEdition||q.omittedSeason)){
  const present=new Set(review.map(t=>t.l.url))
  review.push(...referenceChecks(state,pending.filter(q=>q.row.audioEdition||q.showEdition||q.omittedSeason)).filter(t=>!present.has(t.l.url)))
 }
 originalFeatureChecks(state,job,now,review)
 stats.overseasDramaTests=pending.filter(q=>overseas(q.row)).length+review.filter(t=>overseas(t.film)).length
 stats.comedyTests=pending.filter(q=>q.group==='comedy').length+review.filter(t=>comedy(t.film)).length
 const classify=coverageIndex(state)
 const targets=[
  ...review.map(t=>({url:t.l.url,provider:t.l.provider,...(t.samples?{samples:t.samples}:{}),priority:t.featureCheck?-1:t.ep.lines.some(l=>l.state==='ok'&&!onHold(l.url))?3:0})),
  ...pending.map(q=>{
   const {tier,featured}=classify(q)
   return {...newTarget(q),priority:tier===0&&featured?-1:tier}
  }),
 ]
 stats.backupTests=review.filter(t=>t.backup).length+pending.filter(q=>classify(q).tier===1).length
 stats.firstSourceTests=targets.filter(t=>t.priority<=0).length
 stats.featureTests=targets.filter(t=>t.priority===-1).length
 const controls=job.fill||job.pairs||rotation?fillControls(state,review,now):[]
 const schedule=[...targets,...controls].map((t,i)=>({...t,i})).sort((a,b)=>a.priority-b.priority)
 const run=deps.probe||(await import('./browser.mjs')).probeBatch
 const pause=mediaPauses(state,now)
 const options={parallel:job.accelerate?5:3,activity:stats.activity={},pausedHosts:pause.pausedHosts,transportPaused:new Set(),timeout:16000,allowedHosts,segmentHosts,deadline}
 // Only explicit denials and rate limits go into the persisted cooldown.
 const pausedNow=()=>new Set([...pause.pausedHosts,...options.transportPaused])
 if(job.pairs&&job.publish&&!job.dry&&!deps.probe&&!deps.discover){
  const optional=await checkOptional(state,now,run,{...options,activity:{}})
  if(optional){
   stats.optionalCut=optional
   stats.newLines+=optional.added
  }
 }
 if(job.pairs)stats.openReleases=await checkOpenAlternates(state,now,run,options)
 if(job.pairs&&!job.dry&&found.correction){
  stats.numbering=await correctNumbering(state,found.correction,now,run,options)
  stats.newLines+=stats.numbering.corrected*2
 }
 const replay=job.pairs&&!job.dry?transportChecks(state,now,schedule.map(t=>t.url),pausedNow()):[]
 if(replay.length){
  const checks=await run(replay.map(t=>({url:t.l.url,provider:t.l.provider})),options)
  const m=settlePartners(state,replay,checks,now,verified=>resultExisting(state,verified,stats,now))
  m.sources={};m.errors=playbackFailures(checks)
  // Only for the small targeted review. Report measured lengths without
  // exposing playlist addresses or turning a HEAD response into a pass.
  m.durations=Object.fromEntries(replay.flatMap((t,i)=>{
   const r=checks[i]
   return r?.ok&&Number.isFinite(r.duration)&&r.duration>0?[[digest(t.l.url),Math.round(r.duration)]]:[]
  }))
  for(const t of replay){
   const by=m.sources[t.l.provider]??={selected:0,confirmed:0}
   by.selected++
   if(t.l.checkedAt===now)by.confirmed++
  }
  stats.transportReview=m
 }
 const playbackStarted=Date.now()
 const reports=schedule.length?await run(schedule.map(({url,provider,samples})=>({url,provider,...(samples?{samples}:{})})),options):[]
 if(reports.length!==schedule.length)throw Error('Incomplete playback reports')
 const results=[]
 for(const [j,t] of schedule.entries())results[t.i]=reports[j]

 const controlReports=results.splice(targets.length)
 stats.controlTests=controlReports.filter(r=>r.error!=='deferred').length
 stats.controlPassed=controlReports.filter(r=>r.ok).length
 stats.controlErrors=playbackFailures(controlReports)
 const firstPass=pending.map((q,i)=>({q,r:results[review.length+i]}))
 const spares=job.pairs?rescuePairs(pairPlan.available,firstPass,Date.now()+35000<deadline?76:0):alternatives(state,firstPass.filter(t=>t.r?.error!=='deferred'),now,job.dry||Date.now()>=deadline?0:job.daily||job.fill?20:12)
 stats.alternativeTests=spares.length
 if(spares.length){
  const next=spares.map(newTarget)
  const extra=await run(next,options)
  if(extra.length!==next.length)throw Error('Incomplete backup playback reports')
  targets.push(...next);pending.push(...spares);results.push(...extra)
 }
 // The extra pass runs only after normal first-source, maintenance and
 // rescue checks. A congested runner can defer it without losing a line.
 const reviewed=review.map((t,i)=>({...t,r:results[i]})).filter(t=>t.r?.error!=='deferred')
 try{checkAvailability(reviewed.filter(t=>!t.featureCheck),controlReports)}
 catch(e){console.log('Playback unavailable',JSON.stringify({controls:stats.controlPassed,errors:playbackFailures(results)}));throw e}
 const leftAt=Date.now()
 const batch=job.pairs?{
  reviews:[],candidates:remainingPairs(pairPlan.available,pending,review,pausedNow(),results,leftAt-playbackStarted,deadline-leftAt,true)
 }:job.accelerate&&leftAt+35000<deadline&&stats.feeds?
  additionalChecks(state,review,pending,now,job.fill?240:job.daily?184:140):{reviews:[],candidates:[]}
 // The scheduled general refresh can also test unclaimed queued
 // alternates. No extra directory requests or new jobs are involved.
 const shared=!job.pairs&&job.accelerate&&stats.feeds&&leftAt+90000<deadline?cachedPairs(state,now):[]
 if(shared.length){
  const occupied=batch.reviews.length+batch.candidates.length
  const rest=remainingPairs(shared.filter(q=>!needsReference(q)),[...pending,...batch.candidates],
   [...review,...batch.reviews],pausedNow(),results,leftAt-playbackStarted,deadline-leftAt-occupied*2400)
  stats.sharedQueue={available:shared.length,selected:rest.length}
  batch.candidates.push(...rest)
 }
 const spareLimit=stats.feeds?seasonHeadroom(job,results,deadline-Date.now(),batch.reviews.length+batch.candidates.length):0
 if(spareLimit){
  const extra=catalogSeasons.spare(state,[...(state.batchQueue||[]),...state.queue],now,spareLimit,{
   pending:[...pending,...batch.candidates],reviews:[...review,...batch.reviews],paused:pausedNow()})
  if(extra.length){
   stats.seasonTopUp=extra.length
   batch.candidates.push(...extra)
  }
 }
 const more=[...batch.reviews.map(t=>({url:t.l.url,provider:t.l.provider,samples:t.samples})),...batch.candidates.map(newTarget)]
 const moreReports=more.length?await run(more,options):[]
 if(more.length!==moreReports.length)throw Error('Incomplete extra playback reports')
 const batchExisting=batch.reviews.map((t,i)=>({...t,r:moreReports[i]})).filter(t=>t.r?.error!=='deferred')
 const fresh=moreReports.slice(batch.reviews.length)
 const batchTested=batch.candidates.map((q,i)=>({q,r:fresh[i]}))
 const attemptedBatch=batchTested.filter(t=>t.r?.error!=='deferred')
 stats.accelerated={planned:more.length,existing:batchExisting.length,additional:attemptedBatch.length,
  movies:attemptedBatch.filter(t=>!t.q.x.tv).length+batchExisting.filter(t=>t.film.kind==='电影').length,
  overseas:attemptedBatch.filter(t=>t.q.x.tv).length+batchExisting.filter(t=>overseas(t.film)).length,
  deferred:moreReports.filter(r=>r.error==='deferred').length}
 stats.overseasDramaTests+=stats.accelerated.overseas
 pending.push(...batch.candidates)
 targets.push(...more.slice(batch.reviews.length),...more.slice(0,batch.reviews.length))
 results.push(...fresh,...moreReports.slice(0,batch.reviews.length))

 if(job.pairs)stats.newLines+=stats.openReleases.added
 stats.deferred=results.filter(r=>r.error==='deferred').length
 stats.tested=targets.length-stats.deferred;stats.startAndSeek=results.filter(x=>x.ok).length
 stats.passedBySource=results.reduce((a,r,i)=>{const p=targets[i].provider;if(r.ok)a[p]=(a[p]||0)+1;return a},{})
 stats.probeErrors=playbackFailures(results)
 stats.mediaFailures=mediaFailureStages(targets,results)
 console.log('Checks',JSON.stringify(stats))
 if(!stats.feeds&&!stats.updated.length&&!(job.pairs&&!stats.backupPlanned))throw Error('All metadata requests failed, last publication retained')
 const references=reviewed.filter(t=>t.reference)
 const measured=references.filter(t=>checkPlayback(t.r,t.film.kind,state.timings[digest(t.l.url)])&&t.r.duration>=(t.minimum||3600))
 stats.referenceChecks={tested:references.length,measured:measured.length}
 const oldFeatures=originalResults(state,reviewed,stats,now)
 resultExisting(state,reviewed.filter(t=>!t.reference&&!t.featureCheck),stats,now)
 if(oldFeatures.length)resultExisting(state,oldFeatures,stats,now)
 if(measured.length)resultExisting(state,measured,stats,now)
 // Keep backup-only failures out of the existing-source health quorum.
 resultExisting(state,batchExisting,stats,now)
 stats.accelerated.restored=batchExisting.filter(t=>t.l.state==='ok').length
 const tested=pending.map((q,i)=>({q,r:results[review.length+i]})).filter(t=>t.r?.error!=='deferred')
 stats.backupTests=batchExisting.length+reviewed.filter(t=>t.backup).length+tested.filter(t=>classify(t.q).tier===1).length
 stats.screened=tested.filter(t=>t.r?.frameChecks>=2).length
 stats.overlays=tested.filter(t=>t.r?.overlay===true).length
 stats.unreadable=tested.filter(t=>t.r?.error==='screenUnavailable').length
 const firstGood=new Set(firstPass.filter(candidatePassed).map(({q})=>q.x.id+'|'+q.ep.key))
 const eligible=preferMeasured(tested)
 const saved=new Set(eligible.map(t=>t.q.ep.url))
 stats.rescued=spares.filter(q=>saved.has(q.ep.url)&&!firstGood.has(q.x.id+'|'+q.ep.key)).length
 stats.cleanTests=eligible.filter(t=>!t.r.adSignals&&t.r.width>=1920&&t.r.height>=700).length
 const originals=job.pairs?primaryChecks(state,eligible,now,deadline-Date.now(),
  [...targets,...controls].map(t=>t.url),pausedNow()):[]
 if(originals.length){
  const primary=await run(originals.map(t=>({url:t.l.url,provider:t.l.provider})),options)
  if(primary.length!==originals.length)throw Error('Incomplete primary playback reports')
  const verified=originals.map((t,i)=>({...t,r:primary[i]})).filter(t=>
   checkPlayback(t.r,t.film.kind,state.timings[digest(t.l.url)])&&
   (coveredParts(t.ep).length<2||t.r.duration>=3600||episodeCuts.runtime(t.film,t.ep,t.l,t.r.duration)))
  stats.primary={checked:primary.filter(r=>r.error!=='deferred').length,confirmed:verified.length,errors:playbackFailures(primary)}
  resultExisting(state,verified,stats,now)
 }
 const recovered=job.pairs&&!job.dry?await recoverReferences(references,eligible,state,Date.now()-leftAt,run,options):null
 if(recovered){
  const {reports,accepted}=recovered
  const confirmed=accepted.filter(t=>t.r.duration>=t.minimum)
  stats.referenceRepeat={selected:reports.length,tested:reports.filter(r=>r.error!=='deferred').length,
   measured:confirmed.length,errors:playbackFailures(reports)}
  if(confirmed.length){
   resultExisting(state,confirmed,stats,now)
   for(const t of confirmed){
    const first=references.find(r=>r.l===t.l)
    if(first&&t.l.checkedAt===now){first.r=t.r;measured.push(t)}
   }
   stats.referenceChecks.measured=measured.length
  }
 }
 // Proof is tied to the exact line object measured by this run. It is
 // deliberately discarded before the draft is saved.
 const intervalProof=new Map(measured.filter(t=>t.l.checkedAt===now&&t.r.measuredIntervals).map(t=>[t.l,t.r]))
 const anchored=references.filter(t=>t.film.doubanId==='2360882'&&t.l.provider==='8')
 if(anchored.length)stats.intervalChecks={
  tested:anchored.length,
  played:anchored.filter(t=>t.r?.ok).length,
  observed:anchored.filter(t=>t.r?.measuredIntervals).length,
  confirmed:anchored.filter(t=>intervalProof.has(t.l)).length
 }
 const adopted=resultNew(state,eligible,stats,now,intervalProof)
 if(job.pairs&&!job.dry){
  const recovery=await recoverPaired(state,references,found.pool,tested,adopted,now,run,options)
  if(recovery){
   const {extras,stats:paired}=recovery
   const reports=extras.map(t=>t.r)
   stats.pairedEpisodes={...paired,errors:playbackFailures(reports)}
   stats.newLines+=paired.added
   stats.pairLines=(stats.pairLines||0)+paired.added
   stats.tested+=extras.length
   stats.backupTests+=extras.length
   stats.overseasDramaTests+=extras.length
   stats.startAndSeek+=reports.filter(r=>r.ok).length
   stats.screened+=reports.filter(r=>r.frameChecks>=2).length
   stats.overlays+=reports.filter(r=>r.overlay===true).length
   stats.unreadable+=reports.filter(r=>r.error==='screenUnavailable').length
   for(const {q,r} of extras){
    if(r.ok)stats.passedBySource[q.num]=(stats.passedBySource[q.num]||0)+1
    if(adopted.has(q.ep.url)){
     saved.add(q.ep.url)
     if(r.width>=1920&&r.height>=700)stats.cleanTests++
    }
   }
   for(const [key,n] of Object.entries(stats.pairedEpisodes.errors))stats.probeErrors[key]=(stats.probeErrors[key]||0)+n
   tested.push(...extras)
  }
 }
 const editionsBySeason=tested.filter(t=>t.q.catalogSeason)
 if(editionsBySeason.length)stats.catalogSeasons={tested:editionsBySeason.length,added:editionsBySeason.filter(t=>adopted.has(t.q.ep.url)).length,
  errors:playbackFailures(editionsBySeason.map(t=>t.r))}
 const legacySeason=tested.filter(t=>t.q.legacyRescue)
 if(legacySeason.length)stats.legacySeason={tested:legacySeason.length,added:legacySeason.filter(t=>adopted.has(t.q.ep.url)).length,
  errors:playbackFailures(legacySeason.map(t=>t.r))}
 const repaired=tested.filter(t=>t.q.seasonRepair)
 if(repaired.length)stats.seasonRecovery={tested:repaired.length,added:repaired.filter(t=>adopted.has(t.q.ep.url)).length,
  errors:playbackFailures(repaired.map(t=>t.r))}
 const split=tested.filter(t=>t.q.episodeCut)
 if(split.length)stats.episodeCuts={tested:split.length,added:split.filter(t=>adopted.has(t.q.ep.url)).length,
  errors:playbackFailures(split.map(t=>t.r))}
 const features=tested.filter(t=>watchedMovie(t.q.x.id)||t.q.animatedStandby)
 if(features.length)stats.features=features.slice(0,8).map(({q,r})=>({
  subject:q.x.id,provider:q.num,ok:!!r?.ok,frames:r?.frameChecks??0,width:r?.width,height:r?.height,
  seconds:Math.round(r?.duration||0),overlay:r?.overlay,signals:r?.adSignals,
  qualified:candidatePassed({q,r}),added:adopted.has(q.ep.url)
 }))
 if(recovered){
  const retries=new Set(recovered.accepted.filter(t=>t.l.checkedAt===now).map(t=>t.film.id+'|'+t.ep.key))
  stats.referenceRepeat.added=eligible.filter(({q})=>adopted.has(q.ep.url)&&retries.has(q.x.film?.id+'|'+q.ep.key)).length
 }
 if(singlesBySource)stats.singleSources=singlesBySource(found.pool,pilot||[],tested,adopted)
 const protectedTests=tested.filter(t=>t.q.need==='unconfirmed')
 if(protectedTests.length)stats.partnerSpares={tested:protectedTests.length,added:protectedTests.filter(t=>adopted.has(t.q.ep.url)).length}
 const editionTests=tested.filter(t=>t.q.showEdition)
 if(editionTests.length)stats.showEditions={
  tested:editionTests.length,passed:editionTests.filter(candidatePassed).length,
  selected:editionTests.filter(t=>saved.has(t.q.ep.url)).length,
  added:editionTests.filter(t=>adopted.has(t.q.ep.url)).length,
  errors:playbackFailures(editionTests.map(t=>t.r))
 }
 const runtimeFilms=tested.filter(t=>t.q.runtimeReview)
 if(runtimeFilms.length)stats.runtimeReview={tested:runtimeFilms.length,passed:runtimeFilms.filter(candidatePassed).length,
  added:runtimeFilms.filter(t=>adopted.has(t.q.ep.url)).length,errors:playbackFailures(runtimeFilms.map(t=>t.r))}
 const historicalFilms=tested.filter(t=>t.q.reviewedMovie)
 if(historicalFilms.length)stats.reviewedMovies={tested:historicalFilms.length,passed:historicalFilms.filter(candidatePassed).length,
  added:historicalFilms.filter(t=>adopted.has(t.q.ep.url)).length,errors:playbackFailures(historicalFilms.map(t=>t.r))}
 const firstSeasons=tested.filter(t=>t.q.omittedSeason)
 if(firstSeasons.length)stats.firstSeasons={
  tested:firstSeasons.length,passed:firstSeasons.filter(candidatePassed).length,
  added:firstSeasons.filter(t=>adopted.has(t.q.ep.url)).length,
  errors:playbackFailures(firstSeasons.map(t=>t.r))
 }
 const reviewedLocals=tested.filter(t=>t.q.localEdition)
 if(reviewedLocals.length)stats.localEditions={tested:reviewedLocals.length,added:reviewedLocals.filter(t=>adopted.has(t.q.ep.url)).length}
 const years=tested.filter(t=>yearCandidate(t.q))
 if(years.length)stats.yearEditions={tested:years.length,added:years.filter(t=>adopted.has(t.q.ep.url)).length}
 if(job.pairs&&!job.dry&&Date.now()+95000<deadline){
  const skip=[...targets,...controls].map(t=>t.url).concat([...originals,...replay].map(t=>t.l.url))
  if(stats.pairedEpisodes)skip.push(...tested.filter(t=>t.q.showEdition).map(t=>t.q.ep.url))
  const partners=partnerChecks(state,now,deadline-Date.now(),skip,pausedNow())
  if(partners.length){
   const results=await run(partners.map(t=>({url:t.l.url,provider:t.l.provider})),options)
   stats.partners=settlePartners(state,partners,results,now,verified=>resultExisting(state,verified,stats,now))
   stats.partners.errors=playbackFailures(results)
  }
 }
 if(!job.dry)pause.save()
 stats.coolingOrigins=pause.pausedHosts.size
 const variants=tested.filter(t=>cuts.lookup(t.q.num,t.q.row))
 if(variants.length)stats.releasedCuts={tested:variants.length,passed:variants.filter(candidatePassed).length,
  added:variants.filter(t=>adopted.has(t.q.ep.url)).length,errors:playbackFailures(variants.map(t=>t.r))}
 const tracks=tested.filter(t=>t.q.row.audioEdition)
 if(tracks.length)stats.audioEditions={tested:tracks.length,added:tracks.filter(t=>adopted.has(t.q.ep.url)).length}
 const singles=tracks.filter(t=>t.q.row.audioEdition.single)
 if(singles.length)stats.labeledFeatures={tested:singles.length,added:singles.filter(t=>adopted.has(t.q.ep.url)).length}
 stats.accelerated.added=attemptedBatch.filter(t=>adopted.has(t.q.ep.url)).length
 closePilots(state,stats,tested,adopted,now)
 if(job.pairs||shared.length)rememberPairs(state,job.pairs?found.pool:shared,tested,adopted,stats)
 if(job.pairs&&found.focusIds&&stats.pairSearch){
  const checks=tested.filter(t=>found.focusIds.has(t.q.x.id))
  stats.pairSearch.focusTested=checks.length
  stats.pairSearch.focusAdded=checks.filter(t=>adopted.has(t.q.ep.url)).length
 }
 if(stats.sharedQueue)stats.sharedQueue.added=attemptedBatch.filter(t=>t.q.group==='pair'&&adopted.has(t.q.ep.url)).length
 const available=new Set(state.catalog.films.filter(f=>!excluded(f)&&state.items[f.id].some(ep=>mainPart(f,ep,now)&&ep.lines.some(l=>l.state==='ok'&&!onHold(l.url)))).map(f=>f.id))
 stats.chartCounts=Object.fromEntries(['movie','tv','fresh','showing','top250'].map(t=>[t,[state.catalog.board[t].length,state.catalog.board[t].filter(x=>available.has(x.film?.id)).length]]))
 if(!job.dry)stats.shortRechecks=rememberFailures(state,tested,now,adopted,pause.pausedHosts)
 const attempted=new Set(tested.map(t=>t.q.ep.url))
 state.queue=state.queue.filter(q=>!attempted.has(q.ep.url)&&catalogSeasons.keep(state,q,now))
 if(job.accelerate){
  saveBatch(state,batchTested.filter(t=>t.q.group!=='pair'),attempted)
  state.batchQueue=state.batchQueue.filter(q=>catalogSeasons.keep(state,q,now))
 }
 // Avoid indefinite growth of the pending repair queue.
 for(const id of Object.keys(state.retry))if(state.retry[id]<now-14*day)delete state.retry[id]
 state.catalog.films.sort((a,b)=>b.updated-a.updated||a.id.localeCompare(b.id))
 const effective=stats.scoresUpdated||stats.updated.length||stats.confirmed||stats.newLines||stats.down
 const publish=Boolean(job.publish&&effective||rotation&&stats.newLines>0)
 if(publish){
  state.catalog.publishedAt=Math.max(now,Date.now())
  eventLog(state,base,state.catalog.publishedAt)
 }
 stats.publish=publish;stats.queued=new Set([...state.queue,...(state.batchQueue||[]),...(state.pairQueue||[])].map(q=>q.ep.url)).size
 stats.films=state.catalog.films.length
 stats.verified=state.catalog.films.filter(f=>f.verified).length
 validate(state,base)
 if(!job.dry)persist(root,cache,base,state,publish)
 stats.routes=routeStats(state)
 stats.pairAfter=pairTotals(state)
 stats.reachAfter=reachTotals(state)
 console.log('Summary',JSON.stringify(stats))
 if(process.env.GITHUB_STEP_SUMMARY&&stats.sources){
  const lines=Object.entries(stats.sources).map(([id,r])=>
    '| '+[id,r.requests,r.nonempty,r.errors,r.reason||'—'].join(' | ')+' |')
  const gaps=job.dry?'':('补库清单本轮检索 '+stats.backlogScanned+' 个条目。检索前待补剧季 '+stats.pendingTV+'，电影 '+stats.pendingMovies+'。')
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,[
   '### 采集情况','',gaps,'',
   '仅单线的电影 '+stats.pairBefore.movies[1]+' → '+stats.pairAfter.movies[1]+' 部，海外剧 '+stats.pairBefore.overseas[1]+' → '+stats.pairAfter.overseas[1]+' 集。双线路按不同来源和不同播放域名逐集计算。','',
   '仅来源 212 的电影 '+stats.reachBefore.movies[0]+' → '+stats.reachAfter.movies[0]+' 部，海外剧 '+stats.reachBefore.overseas[0]+' → '+stats.reachAfter.overseas[0]+' 集。该来源公开说明存在地区限制。','',
   ...(stats.primary?['补线前复测既有主线路 '+stats.primary.checked+' 条，通过 '+stats.primary.confirmed+' 条。单次失败保留原线路，交给常规复查。','']:[]),
   ...(stats.referenceRepeat?['原线路临时分片故障复测 '+stats.referenceRepeat.tested+' 集，取得时长 '+stats.referenceRepeat.measured+' 集，最终补线 '+stats.referenceRepeat.added+' 集。','']:[]),
   ...(stats.openReleases?.planned?['公开授权电影另测 '+stats.openReleases.planned+' 部，主备均通过并增加备线 '+stats.openReleases.added+' 部。','']:[]),
   '本轮同时试播峰值 '+(stats.activity.peak||0)+'，同一来源峰值 '+(stats.activity.perProviderPeak||0)+'。','',
   ...(stats.controlTests?['近期可播对照通过 '+stats.controlPassed+' / '+stats.controlTests+'，不计入补库数。','']:[]),
   '追加试播电影 '+stats.accelerated.movies+' 部、海外剧 '+stats.accelerated.overseas+' 集，入库或复测通过 '+(stats.accelerated.added+stats.accelerated.restored)+' 条，延后 '+stats.accelerated.deferred+' 条。','',
   '备线目标已查询 '+(stats.backupSearches||0)+' / '+(stats.backupPlanned||0)+' 个，实际检测 '+stats.backupTests+' 条，因时间或访问限制延后 '+stats.deferred+' 条。','',
   ...Object.entries(stats.pilots||{}).map(([id,m])=>'候补来源 '+id+' · '+(m.paused?'暂停重试':'响应 '+m.responses+' / '+m.requests+'，匹配 '+m.matches+'，实测 '+m.tests+'，入库 '+m.adopted)),'',
   ...(stats.watch?['扩展榜单读取 '+stats.watch.pages+' 页，复核 '+stats.watch.lookups+' 部，确认 '+stats.watch.verified+' 部，含别名 '+stats.watch.aliases+' 部，找到 '+(stats.watch.candidates||0)+' 条新候选，资料读取异常 '+stats.watch.errors+' 次。','']:[]),
   '画面上方抽查完成 '+stats.screened+' 条，排除疑似广告横幅 '+stats.overlays+' 条，画面检查失败 '+stats.unreadable+' 条。只抽查部分时点。','',
   '合并 '+(stats.queriesSaved||0)+' 次重复检索，同轮另测 '+stats.alternativeTests+' 条备选，首选未通过后有 '+stats.rescued+' 条备选通过。候选中有 '+stats.cleanTests+' 条宽度达到 1920 且未识别出插播，含宽银幕。','',
   '| 来源编号 | 请求 | 非空响应 | 异常 | 最近异常 |',
   '|---|---:|---:|---:|---|',...lines,'',''
  ].join('\n'))
 }
 if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,
  ['### Rana · '+mode,'本次目录可用 '+stats.feeds+' / '+providers.length+'，榜单更新 '+(stats.updated.join('、')||'未变')+'，沿用上次的榜单 '+(stats.failed.join('、')||'无')+'。','浏览器短测 '+stats.tested+' 条，通过 '+stats.startAndSeek+' 条。新增 '+stats.added+' 部，新增 '+stats.newLines+' 条可播线路，首选升级 '+stats.upgraded+' 次。','优先补缺测试 '+stats.firstSourceTests+' 条，含电影榜缺片 '+stats.featureTests+' 条。热门电影可播 '+stats.chartCounts.movie[1]+' / '+stats.chartCounts.movie[0]+'，最新电影可播 '+stats.chartCounts.fresh[1]+' / '+stats.chartCounts.fresh[0]+'。','喜剧综艺跟进 '+(stats.varietyTracked||0)+' 部，测试 '+stats.comedyTests+' 条，新增 '+(stats.comedyLines||0)+' 条。逐集轮查 '+(stats.partsScanned||0)+' 部，新增集或期 '+(stats.newParts||0)+' 条。','后续季补查：扫描 '+(stats.seasonScanned||0)+' / '+(stats.seasonSeries||0)+' 个系列，核对 '+(stats.seasonLookups||0)+' 个独立季条目，确认同系列 '+(stats.seasonMatched||0)+' 个（不代表已过播放测试）。','电影续集补查共扫描 '+(stats.movieScanned||0)+' / '+(stats.movieSeries||0)+' 个候选系列，核对 '+(stats.movieLookups||0)+' 个条目，确认同系列 '+(stats.movieMatched||0)+' 个，仍需实播通过。','当前 '+stats.films+' 部，至少一条通过实播 '+stats.verified+' 部。',publish?'已准备发布文件。':job.dry?'试跑不修改线上数据。':'结果暂存至下一轮。',''].join('\n'))
 if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,'publish='+publish+'\n')
 return stats
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 if(!process.env.RANA_CACHE)throw Error('Missing isolated staging directory')
 await maintain(process.env.RANA_ROOT||process.cwd(),process.env.RANA_CACHE,process.argv[2]||'check')
}
