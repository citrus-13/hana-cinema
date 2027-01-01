import {rescue} from './legacy-rescue.mjs'
import {animation} from './animated-standby.mjs'
import {releaseCheck} from './runtime-review.mjs'
import {cuts} from './feature-cuts.mjs'
import {batchEntries,rememberStandbyEntries,uniqueEntry} from './standby-batch.mjs'
import {reviewedFilms} from './reviewed-films.mjs'
import {firstSeasonRelease,firstSeasonCheck} from './season-identity.mjs'
import {shows as editions,showTiming} from './show-editions.mjs'
import {localEditions} from './local-editions.mjs'
import {movieTrack,singleFeature,audioIdentity,complementarySubjects,featureHints,preferredFeature,firstSeasonHints,sampledSeries} from './audio-editions.mjs'
import {standbyProviders,isStandbyProvider,acceptable,fits,mediaOK,onHold,digest,norm,episodeEligible} from './rules.mjs'
import {readyRoutes,distinctOrigin,mainPart,paidRelease} from './coverage.mjs'
import {identifySeason} from './season-backfill.mjs'
import {overseas} from './series-priority.mjs'
import {excluded} from './selection.mjs'

const hour=3600000
const partID=q=>q.x.id+'|'+q.ep.key
const order=(a,b)=>a.id.localeCompare(b.id)
const target=f=>({id:f.doubanId,title:f.title,year:f.year,rate:f.rating||'',tv:f.kind==='剧集',film:{id:f.id}})
const selectFilm=f=>f.kind==='电影'||overseas(f)
const eligible=(s,f,now)=>f.doubanId&&f.year&&!f.credit&&selectFilm(f)&&!paidRelease(f)&&!excluded(f)&&
  s.items[f.id]?.some(e=>mainPart(f,e,now)&&readyRoutes(e,f).length===1)

// Each eligible group has its own persistent position. Even on a manual
// release, only these public identifiers can be carried to the next draft.
export function priorityWindow(state,byId,now,large,accelerate=false){
 const pools=[[],[]]
 for(const f of state.catalog.films){
  if(!eligible(state,f,now)||byId.get(f.doubanId)?.film?.id!==f.id)continue
  pools[Number(f.kind==='剧集')].push(f)
 }
 const plans=pools.map((list,i)=>{
  list.sort(order)
  const key=i?'foreignSpareAfter':'movieSpareAfter'
  const start=Math.max(0,list.findIndex(f=>f.id.localeCompare(state[key]||'')>0))
  const limit=(accelerate?(large?[18,30]:[10,18]):(large?[12,18]:[6,10]))[i]
  return {key,rows:list.slice(start).concat(list.slice(0,start)).slice(0,limit)}
 })
 const ordered=[]
 for(let i=0;i<Math.max(...plans.map(p=>p.rows.length));i++)for(const p of plans)if(p.rows[i])ordered.push(target(p.rows[i]))
 return {ordered,commit(completed){
  for(const {key,rows} of plans){
   for(const f of rows){
    if(!completed.has(f.doubanId))break
    state[key]=f.id
   }
  }
 }}
}
// Short titles can fill the first search page with unrelated films.
// These five verified spellings recover the exact edition in public
// catalogs. Use them for lookup only, never for a relaxed identity match.
const preciseTerms=new Map([
 ['2154348','火线第二季'],['30306401','王国第二季'],['26947951','王国第一季'],
 ['27031389','去他的世界第一季'],['30137085','信号 长期未解决事件搜查组']
])
export const lookupTerm=x=>{
 if(!x.tv&&x.id==='36988706'&&x.year==='2026'&&norm(x.title)==='百分之十电影版')return '百分之十'
 if(!x.tv)return x.title
 // Some catalogs use the alternative translation of the season subtitle.
 // A family query is only a way to find the original, unmodified listing.
 if(x.id==='37110833'&&x.year==='2026'&&norm(x.title)===norm('斯特莱克探案集：奔跑的坟墓'))return '斯特莱克探案集'
 if(x.id==='36285939'&&x.year==='2024'&&norm(x.title)===norm('斯特莱克探案集：墨黑之心'))return '斯特莱克探案集'
 if(x.id==='36801678'&&x.year==='2026'&&norm(x.title)===norm('指环王：力量之戒 第三季'))return '力量之戒'
 // A shortened search recovers the full subtitle and both cast credits
 // even on sites which use a different separator before the subtitle.
 if(x.id==='38623425'&&x.year==='2026'&&norm(x.title)===norm('溺爱男友养成法 ～从性关系到成为本命女孩的故事～'))return '溺爱男友养成法'
 const narrow=preciseTerms.get(x.id)
 if(narrow&&norm(narrow)===norm(x.title))return narrow
 const term=localEditions.term(x)
 if(term)return term
 const base=identifySeason(x.title)?.name||x.title.replace(/\s+(?:完结篇|完結篇)$/u,'')
 return norm(base).length>=2?base:x.title
}
export function screenedStandby(f,ep,q,report,prior){
 if(q.legacyRescue)return rescue.agrees(f,ep,q,report)
 if(q.animatedStandby)return animation.agrees(f,ep,q,report)
 if(q.runtimeReview)return releaseCheck.agrees(f,ep,q,report,prior)
 if(q.reviewedMovie)return reviewedFilms.agrees(f,ep,q,report,prior)
 if(!isStandbyProvider(q.num))return true
 if(!f||!ep||!selectFilm(f)||q.x.id!==f.doubanId||q.row.subjectId!==f.doubanId||
    q.row.year!==f.year||q.ep.key!==ep.key||!mediaOK(q.ep.url,q.num))return false
 if(cuts.lookup(q.num,q.row)){
  if(!cuts.agrees(f,q.num,q.row,q.ep)||!q.row.audioEdition?.single||
    report!==undefined&&!cuts.verified(f,ep,q,report,prior))return false
 }else if(q.showEdition||editions.find(q.num,q.row)){
  if(q.group!=='standby'||q.showEdition!==true||!editions.agrees(f,ep,q.num,q.row,q.ep)||
     report!==undefined&&!showTiming(q,report,prior))return false
 }else if(q.omittedSeason){
  if(!firstSeasonCheck(f,q,report,prior)||!acceptable(q.row,q.num)||onHold(q.ep.url))return false
 }else if(q.row.kind!==f.kind||!fits(q.row,target(f),f.kind==='剧集'))return false
 const ready=readyRoutes(ep,f)
 if(ready.length!==1||!distinctOrigin(ready[0],{provider:q.num,url:q.ep.url})||
  new URL(ready[0].url).pathname===new URL(q.ep.url).pathname)return false
 if(f.kind==='电影'&&!audioIdentity(f,q.row,q.ep,q.num))return false
 if(report===undefined)return true
 return report?.ok&&report.overlay===false&&Number.isInteger(report.frameChecks)&&report.frameChecks>=(f.kind==='电影'||ep.key==='1'?3:2)&&
  report.width>=640&&report.height>=360
}
export function trialRows(state,f,p,row,now,seen){
 if(p.line===251&&f?.kind==='电影'&&row?.episodes?.length===1){
  if(row.audioEdition)return []
  row=singleFeature(f,row,p.line)||row
 }
 if(f?.kind==='电影'&&row?.episodes?.length===2){
  row=movieTrack(f,row,p.line)
  if(!row)return []
 }
 if(!f||!eligible(state,f,now)||row.subjectId!==f.doubanId||row.year!==f.year||
    excluded(row)||paidRelease(row)||!acceptable(row,p.line))return []
 const edition=editions.find(p.line,row)
 const omitted=!edition&&firstSeasonRelease(f,row,p.line,now)
 if(edition){
  if(!editions.whole(f,p.line,row,now))return []
 }else if(!omitted&&(row.kind!==f.kind||!fits(row,target(f),f.kind==='剧集')&&!cuts.agrees(f,p.line,row,row.episodes[0])))return []
 const episodes=state.items[f.id]
 const found=[]
 for(const ep of row.episodes){
  const original=episodes.find(e=>e.key===ep.key)
  if(!original||seen.has(ep.url)||onHold(ep.url)||!mainPart(f,original,now)||!mainPart(row,ep,now))continue
  const hash=digest(ep.url)
  if((state.failedParts?.[hash]||0)>now-24*hour||(state.overlayHits?.[hash]||0)>now-14*24*hour||
    (state.probeRetry?.[hash]||0)>now)continue
  const q={x:target(f),row,ep,num:p.line,group:'standby',at:now,score:0,...(edition?{showEdition:true}:omitted?{omittedSeason:true}:{})}
  if(screenedStandby(f,original,q))found.push(q)
 }
 return found
}

// Reuse the catalog's own bounded pilot budget. Prefer recently unmatched
// targets and rotate past a completed lookup for four hours. An exact
// subject may be searched again by the normal rotation.
export function missingPilotQueries(state,queries,ordinary,now){
 const stamps=new Map(Object.entries(state.pilotTopics||{}).filter(([id,at])=>
  /^[0-9a-f]{64}$/.test(id)&&Number.isSafeInteger(at)&&at>now-4*hour&&at<=now))
 const present=new Set(queries.flatMap(([,m])=>[...m.keys()]))
 const counts=new Map()
 for(const f of state.catalog.films)if(f.doubanId)counts.set(f.doubanId,(counts.get(f.doubanId)||0)+1)
 const best=new Map(),featureTerms=new Set(),seasonTerms=new Set()
 const seasonKey=term=>digest('first-season-v1|'+term)
 const featureKey=term=>digest('feature-label-v1|'+term)
 for(const f of state.catalog.films){
  if(counts.get(f.doubanId)!==1||!eligible(state,f,now)||state.catalog.cinema?.retry?.[f.id]||
    !complementarySubjects.has(f.doubanId)&&!present.has(f.doubanId))continue
  const term=lookupTerm(target(f))
  const feature=f.kind==='电影'&&featureHints.has(f.doubanId)
  const first=f.kind==='剧集'&&(firstSeasonHints.has(f.doubanId)||sampledSeries.has(f.doubanId))
  if(first)seasonTerms.add(term)
  if(feature)featureTerms.add(term)
  if(norm(term).length<2||term.length>90||stamps.has(feature?featureKey(term):first?seasonKey(term):digest(term)))continue
  // The other queue contains untested candidates. A reviewed film may
  // use a pilot slot first, leaving that other candidate as its rescue.
  const gap=state.items[f.id].filter(e=>mainPart(f,e,now)&&episodeEligible(f,e)&&readyRoutes(e,f).length===1&&
   (feature||first||!ordinary.has(f.doubanId+'|'+e.key))).length
  if(!gap)continue
  const g=best.get(term)||{term,rows:new Map(),n:0,priority:0}
  g.n+=gap
  g.rows.set(f.doubanId,f)
  const known=complementarySubjects.has(f.doubanId)
  g.priority=Math.max(g.priority,first?(firstSeasonHints.has(f.doubanId)?7:6):feature?5:known?(f.kind==='电影'?4:3):(f.kind==='电影'?2:1))
  best.set(term,g)
 }
 const ranked=[...best.values()].sort((a,b)=>b.priority-a.priority||b.n-a.n||a.term.localeCompare(b.term))
 const films=ranked.filter(g=>g.priority===5||g.priority===4||g.priority===2)
 const shows=ranked.filter(g=>g.priority>=6||g.priority===3||g.priority===1)
 // Keep the 8+8 lookup budget. A single long season can exhaust
 // playback capacity, so take up to eight known films before it.
 const lead=Math.max(5,Math.min(8,films.filter(g=>g.priority===5).length))
 const front=[...films.slice(0,lead),...shows.slice(0,5),...films.slice(lead,8),...shows.slice(5,8)]
 const focus=new Set(front.map(g=>g.term))
 const order=front.map(g=>[g.term,g.rows])
 order.push(...queries.filter(([term])=>!focus.has(term)))
 return {queries:order,planned:front.length,
  record(term){
   stamps.set(digest(term),now)
   if(featureTerms.has(term))stamps.set(featureKey(term),now)
   if(seasonTerms.has(term))stamps.set(seasonKey(term),now)
  },
  save(){state.pilotTopics=Object.fromEntries([...stamps].sort((a,b)=>b[1]-a[1]).slice(0,512))}}
}
// Test a small number of new hosts in isolation. Unverified addresses are
// neither written to the public catalog nor mixed into the normal queue.
export async function pilotSearch(state,targets,now,stats,{fetcher,wait,large=false,deadline=Infinity,ordinary=null}){
 const known=new Map(state.catalog.films.map(f=>[f.id,f]))
 const first=standbyProviders.flatMap(p=>p.checks||[]).flatMap(id=>state.catalog.films.filter(f=>f.doubanId===id))
 const films=[...first,...targets.map(x=>known.get(x.film?.id))].filter(f=>f&&eligible(state,f,now))
 const seen=new Set(Object.values(state.items).flatMap(es=>es.flatMap(e=>e.lines.map(l=>l.url))))
 const perTitle=new Map()
 for(const f of films){
  const term=lookupTerm(target(f))
  if(!term||norm(term).length<2)continue
  if(!perTitle.has(term))perTitle.set(term,new Map())
  perTitle.get(term).set(f.doubanId,f)
 }
 const groups=[...perTitle]
 const batches=[],health=state.pilotHealth??={}
 stats.pilots={}
 // Start with recently successful sites when a crowded rotation is near
 // its deadline. Keep the two-sample gate for all unproved directories.
 const order=[...standbyProviders].sort((a,b)=>Number(!!health[b.line]?.proven)-Number(!!health[a.line]?.proven))
 for(const p of order){
  const last=health[p.line]||{}
  const metrics=stats.pilots[p.line]={requests:0,responses:0,matches:0,tests:0,adopted:0}
  // The operator of this catalog explicitly excludes the US and Europe.
  // Leave existing entries untouched and spend trial slots elsewhere.
  if(p.line===1){metrics.paused=true;metrics.regional=true;continue}
  // Run 52796656166 tested two playlists before the validated segment
  // redirect was present. Its only failures were two hlsError results.
  // Expire only this one transport hold, once. Keep all URL holds, rate
  // limits, denied origins, later failures and overlay exclusions.
  if(p.line===19&&!last.proven&&last.misses===1&&last.until===Date.parse('2026-12-31T16:55:46.914Z')&&
     last.until>now&&p.segments?.includes('ts1s.yhzyv.com')&&!state.mediaCooldown?.['ts1.yhzybf.com']&&
     !p.hosts.some(h=>state.mediaCooldown?.[h]>now)){
   last.until=0
   metrics.redirectRecheck=true
  }
  if(last.until>now&&last.until<=now+3*24*hour){metrics.paused=true;continue}
  const sustained=last.proven&&!last.misses&&last.adopted>=2&&last.tested>0&&last.adopted/last.tested>=.65
  // Increase this one established catalog's batch only when both the
  // last real pass and its recent, decaying playback history support it.
  // Keep the search, concurrency and deadline ceilings unchanged.
  const history=state.pairPerformance?.[p.line]
  const strong=large&&p.line===251&&sustained&&last.tested>=40&&last.adopted<=last.tested&&
   last.adopted>=last.tested*.85&&history?.tried>=60&&history.saved<=history.tried&&
   history.saved>=history.tried*.8&&history.quiet<=history.saved&&history.quiet>=history.saved*.90&&
   !p.hosts.some(h=>state.mediaCooldown?.[h]>now)
  const established=strong&&ordinary&&last.tested>=80&&history.tried>=150&&
   history.saved>=.83*history.tried&&history.quiet>=.95*history.saved&&
   history.clear<=history.quiet&&history.clear>=.75*history.saved
  const candidates=[],cap=!last.proven?2:!large?8:established?144:strong?96:sustained?48:24
  metrics.limit=cap
  // Several entries in one directory can point to the same film or
  // episode. Reserve at most one slot per target before spending the cap.
  const occupied=new Set()
  const queries=groups.filter(([,match])=>[...match.values()].some(f=>!first.includes(f)||(p.checks||[]).includes(f.doubanId)))
  if(p.checks?.length&&!last.proven){
   // Try one known film and one series before spending a whole pilot on
   // variants of a single season. If one already has a backup, keep rotating.
   const rank=group=>Math.min(...[...group[1].keys()].map(id=>p.checks.includes(id)?p.checks.indexOf(id):1000))
   queries.sort((a,b)=>rank(a)-rank(b))
  }
  else if(queries.length)queries.push(...queries.splice(0,Math.abs(p.line-101)%queries.length))
  // The secondary catalog is most useful on parts where no regular
  // directory has supplied a candidate. Hints contain only public
  // identifiers. Always re-fetch the row and use the normal gates.
  let selection
  if(large&&p.line===251&&last.proven&&ordinary){
   selection=missingPilotQueries(state,queries,ordinary,now)
   queries.splice(0,queries.length,...selection.queries)
   metrics.focusPlanned=selection.planned
  }
  // A batched detail query uses one slot from the same directory budget.
  // Pinned movies cannot enter the normal title or subject search.
  const budget=large&&last.proven?(sustained?24:16):large?8:4
  const stable=selection&&sustained&&!p.hosts.some(h=>state.mediaCooldown?.[h]>now)
  const legacy=stable?reviewedFilms.needed(state,now):[]
  const revisions=stable?releaseCheck.needed(state,now):[]
  const animated=stable?animation.needed(state,now):[]
  const recovery=large&&p.line===251&&last.proven&&!last.misses&&
    !p.hosts.some(h=>state.mediaCooldown?.[h]>now)?rescue.needed(state,now):[]
  const cards=[...legacy,...revisions,...animated,...recovery]
  if(cards.length&&Date.now()<=deadline){
   metrics.requests++
   try{
    const rows=await fetcher(p,{mode:'detail',ids:cards.map(a=>a.code),timeoutMs:6500})
    metrics.responses++
    if(legacy.length)selection.record(reviewedFilms.topic)
    if(revisions.length)selection.record(releaseCheck.topic)
    const parts=reviewedFilms.choices(legacy,rows,now,seen)
    metrics.reviewed=parts.length
    if(animated.length){
     selection.record(animation.topic)
     const inspected=animation.choices(animated,rows,now,seen)
     metrics.animation=inspected.length
     parts.push(...inspected)
    }
    if(revisions.length){
     const verified=releaseCheck.choices(revisions,rows,now,seen)
     metrics.runtimeReview=verified.length
     parts.push(...verified)
    }
    if(recovery.length){
     state.legacySeasonAt=now
     const verified=rescue.choices(recovery,rows,now,seen)
     metrics.legacyRescue=verified.length
     parts.push(...verified)
    }
    metrics.matches+=parts.length
    for(const q of parts){
     if(candidates.length>=cap||seen.has(q.ep.url)||occupied.has(partID(q)))continue
     candidates.push(q);seen.add(q.ep.url);occupied.add(partID(q))
    }
   }catch(error){
    if([401,403,418,429,451].includes(error.httpStatus))metrics.denied=true
   }
  }
  // One proven directory can resolve a small group of titles for the
  // cost of one search. Only suppress a title lookup if all its missing
  // episodes are already in this pass's queue. Incomplete rows fall back.
  const entries=selection&&strong&&!metrics.denied?batchEntries(state,now,ordinary,eligible):[]
  const complete=new Set()
  if(entries.length&&Date.now()+7500<=deadline){
   if(metrics.requests)await wait(850)
   metrics.requests++
   const audit=metrics.detail={ids:entries.length,matched:0,chosen:0,saved:0}
   try{
    const rows=await fetcher(p,{mode:'detail',ids:entries.map(t=>t.code),timeoutMs:6500})
    metrics.responses++
    for(const t of entries){
     selection.record(t.topic)
     const row=uniqueEntry(t,rows)
     if(!row)continue
     const parts=trialRows(state,t.film,p,row,now,seen)
     if(!parts.length)continue
     audit.matched++
     metrics.matches+=parts.length
     parts.sort((a,b)=>Number(ordinary.has(partID(a)))-Number(ordinary.has(partID(b))))
     for(const q of parts){
      if(candidates.length>=cap)break
      if(seen.has(q.ep.url)||occupied.has(partID(q)))continue
      candidates.push(q);seen.add(q.ep.url);occupied.add(partID(q));audit.chosen++
     }
     if(t.keys.every(k=>occupied.has(t.id+'|'+k)))complete.add(t.id)
    }
   }catch(error){
    if([401,403,418,429,451].includes(error.httpStatus))metrics.denied=true
   }
  }
  const pending=complete.size?queries.filter(([query,match])=>{
   if(![...match.keys()].every(id=>complete.has(id)))return true
   selection.record(query)
   metrics.detail.saved++
   return false
  }):queries
  for(const [query,match] of pending.slice(0,budget-metrics.requests)){
   if(metrics.denied||metrics.requests-metrics.responses>=2)break
   if(candidates.length>=cap||Date.now()>deadline)break
   if(metrics.requests)await wait(850)
   metrics.requests++
   try{
    const rows=await fetcher(p,{mode:'search',query,timeoutMs:5500})
    metrics.responses++
    if(selection)selection.record(query)
    // Some search pages list several origins for the same catalog entry.
    // Prefer a previously reachable edition. This never skips validation.
    const ordered=selection&&rows.length>1&&[...match.keys()].some(id=>featureHints.has(id))?
     [...rows].sort((a,b)=>Number(preferredFeature(b))-Number(preferredFeature(a))):rows
    for(const row of ordered){
     const f=match.get(row.subjectId)
     if(!f)continue
     const parts=trialRows(state,f,p,row,now,seen)
     if(selection)parts.sort((a,b)=>Number(ordinary.has(partID(a)))-Number(ordinary.has(partID(b))))
     metrics.matches+=parts.length
     for(const q of parts){
      if(candidates.length===cap||!last.proven&&candidates.some(t=>t.x.id===q.x.id))break
      if(seen.has(q.ep.url)||occupied.has(partID(q)))continue
      candidates.push(q);seen.add(q.ep.url);occupied.add(partID(q))
     }
    }
   }catch(error){
    if([401,403,418,429,451].includes(error.httpStatus)){metrics.denied=true;break}
    if(metrics.requests-metrics.responses>=2)break
   }
  }
  if(selection){
   selection.save()
   metrics.unserved=candidates.filter(q=>!ordinary.has(partID(q))).length
  }
  batches.push(...candidates)
  if(metrics.denied||metrics.requests&&!metrics.responses)health[p.line]={...last,until:now+24*hour}
  else if(!last.proven&&metrics.responses>=6&&!metrics.matches)health[p.line]={...last,until:now+4*hour}
 }
 return batches
}
export function closePilots(state,stats,tests,adopted,now){
 rememberStandbyEntries(state,tests,adopted,now)
 for(const p of standbyProviders){
  const m=stats.pilots?.[p.line]
  if(!m)continue
  const results=tests.filter(({q,r})=>q.num===p.line&&r?.error!=='deferred'&&r?.error!=='screenUnavailable')
  m.tests=results.length
  if(!m.tests)continue
  m.errors={}
  let denied=!!m.denied
  for(const {r} of results){
   if(r?.ok)continue
   const key=['hlsError','mediaDecode','unsupportedMedia','timeout','accessDenied','rateLimited','overlay','blockedRequest'].includes(r?.error)?r.error:'other'
   if(['accessDenied','rateLimited'].includes(key))denied=true
   m.errors[key]=(m.errors[key]||0)+1
  }
  m.adopted=results.filter(t=>adopted.has(t.q.ep.url)).length
  const last=state.pilotHealth?.[p.line]||{}
  const misses=m.adopted?0:Math.min((last.misses||0)+1,3)
  const proven=m.adopted>0||!!last.proven&&misses===1&&!denied
  const pause=denied?24:!misses?0:proven?4:24*misses
  state.pilotHealth[p.line]={proven,misses,adopted:m.adopted,tested:m.tests,until:pause?now+pause*hour:0}
 }
}
export function mergePilots(choices,existing){
 const used=new Set(existing.map(partID)),urls=new Set(existing.map(q=>q.ep.url))
 return choices.filter(q=>{
  const id=partID(q)
  if(used.has(id)||urls.has(q.ep.url))return false
  used.add(id);urls.add(q.ep.url);return true
 })
}
