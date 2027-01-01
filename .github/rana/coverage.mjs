import {seriesWindow,dramaOrder,overseas} from './series-priority.mjs'
import {aliasSubjects,episodeEligible,onHold,flagged,premiereDate,digest} from './rules.mjs'
import {excluded} from './selection.mjs'
import {identifySeason} from './season-backfill.mjs'

const paid=/(?:付费|收费|付費|收費|付钱|购买|会员专享|会员版|会员抢先|會員|付费点播|点映|超前点播|试看|試看|VIP|VVIP|SVIP|paywall|premium)/i
const extra=/预告|回顾|花絮|纯享|加更|加码|抢先|超前|番外|特辑|陪看|陪你看|集锦|彩蛋|衍生|先导|幕后|精编|高光|先行|正片片段|专访|未播|体验版|预热|特别企划|第.{1,5}季合集/
export const paidRelease=r=>paid.test([r.title,r.alias,r.genres].join(' '))
export const comedy=r=>r.kind==='综艺'&&/喜剧|脱口秀|单口|喜人奇妙夜|笑有新生|相声|爆笑|哈哈哈哈哈|现在就出发|喜综/.test([r.title,r.genres].join(' '))
export const recent=(r,now)=>Number(r.year)>=new Date(now).getUTCFullYear()-1&&Number(r.year)<=new Date(now).getUTCFullYear()
// Keep main performances distinct from bonuses and split editions on the same day.
export const datedPart=e=>/^20\d{6}/.test(e.key)
export function sameNumbering(eps,ep){
 const addressable=eps.filter(e=>/^\d/.test(e.key))
 return !addressable.length||addressable.some(e=>datedPart(e)===datedPart(ep))
}
export function mainPart(r,e,now){
 if(paid.test(e.title)||!episodeEligible(r,e))return false
 if(r.kind==='剧集'&&/特别篇|特辑|先行|加更|彩蛋|合集|幕后|精编/.test(e.title))return false
 if(r.kind!=='综艺')return true
 if(extra.test(e.title)||/特别篇|加更版|纯享版|精编版|花絮|衍生版/.test(r.title))return false
 const day=e.key.match(/^(20\d\d)(\d\d)(\d\d)/)
 if(day){
  const date=premiereDate(day.slice(1).join('-'))
  if(!date||Date.parse(date)>now+28800000)return false
 }
 return /^\d{1,8}(?:上|中|下|-[1-9])?$/.test(e.key)&&
   /^(?:第?\d{1,8}(?:期|集)?(?:第\d+期)?(?:[上中下]|[（(][一二三四五六七八九1-9][)）]|-0?[1-9])?|第?[一二三四五六七八九十]+期[上中下]?|EP?\d+|正片)$/i.test(e.title.normalize('NFKC').replace(/\s/g,''))
}
export const playable=e=>e?.lines.some(l=>l.state==='ok'&&!onHold(l.url))
export function rotateById(state,key,list,n){
 const sorted=[...list].sort((a,b)=>a.id.localeCompare(b.id))
 const {selected,positions}=seriesWindow(state,key,sorted,n,f=>f,f=>f.id)
 Object.assign(state,positions)
 return selected
}
// A few existing seasons use a single playable file for two consecutive
// episodes. Keep the saved key (and watch history) intact for these files.
export function coveredParts(ep){
 if(ep.key==='1-2')return ['1','2']
 const m=String(ep.title||'').normalize('NFKC').trim().match(/^第(0*\d{1,3})[-+至](0*\d{1,3})集$/)
 if(!m||ep.key!=='第'+m[1]+m[2]+'集'||+m[1]<1||+m[2]!==+m[1]+1)return [ep.key]
 return [String(+m[1]),String(+m[2])]
}
// Keep one selector per episode even when other sources split or merge parts.
export function overlapsPair(entries,ep){
 const incoming=coveredParts(ep)
 return entries.some(e=>{
  if(e.key===ep.key)return false
  if(incoming.length===1&&e.key!=='1-2'&&!e.key.startsWith('第'))return false
  return coveredParts(e).some(key=>incoming.includes(key))
 })
}
export function coveragePlan(state,now,large=false){
 const list=state.catalog.films.filter(f=>!f.credit&&f.doubanId&&f.year&&!excluded(f)&&!paidRelease(f))
 const series=list.filter(f=>f.kind==='剧集'||f.episodeCount>1&&['动漫','纪录片','综艺'].includes(f.kind))
 const hot=list.filter(f=>comedy(f)&&recent(f,now))
 const holes=series.filter(f=>{
  const nums=state.items[f.id].flatMap(coveredParts).filter(k=>/^[1-9]\d{0,2}$/.test(k)).map(Number)
  return f.kind==='剧集'&&nums.length&&Math.max(...nums)>nums.length
 })
 const gaps=series.filter(f=>{
  const eps=state.items[f.id]
  return state.unfinished?.[f.doubanId]>now||eps.some(e=>mainPart(f,e,now)&&!playable(e))
 })
 const keywords=['喜剧','脱口秀','喜人奇妙夜','单口','笑有新生','相声','现在就出发','哈哈哈哈哈']
 const offset=state.comedyOffset||0,n=large?keywords.length:3
 state.comedyOffset=(offset+n)%keywords.length
 const shows=rotateById(state,'varietyAfter',hot,large?10:4)
 const follow=[...rotateById(state,'holeAfter',holes,large?5:2),...rotateById(state,'incompleteAfter',gaps,large?10:4)]
 // Recheck even apparently complete seasons. Missing tail episodes leave no holes.
 const all=rotateById(state,'seriesAfter',series,large?12:6)
 return {keywords:keywords.concat(keywords).slice(offset,offset+n),shows,follow,all,gaps:new Set([...gaps,...holes]).size}
}
export const queryFor=f=>f.title.replace(/\s+第([一二三四五六七八九十\d]+)季$/,'第$1季').trim()
export function candidateGroup(q){
 return q.group||'general'
}
// Reserve a share for each kind of missing release. A dozen mirrors of episode 1
// must not crowd episodes 2–12 out of either the draft or the playback checks.
function roundRobin(queue,limit){
 const ordered=[],chosen=new Set(),parts=new Set(),counts=new Map()
 const add=(q,round,unique)=>{
  if(ordered.length>=limit||chosen.has(q))return
  const k=q.x.id+'|'+q.ep.key
  if(unique&&parts.has(k)||(counts.get(q.x.id)||0)>=round)return
  ordered.push(q);chosen.add(q);parts.add(k);counts.set(q.x.id,(counts.get(q.x.id)||0)+1)
 }
 const lanes=['premiere','comedy','season','movie','missing','general']
 const bins=lanes.map(g=>dramaOrder(queue.filter(q=>candidateGroup(q)===g),q=>q.row))
 for(const unique of [true,false]){
  for(let n=1;n<=(unique?8:10)&&ordered.length<limit;n++){
   const pending=bins.map(b=>b.filter(q=>!chosen.has(q)&&(!unique||!parts.has(q.x.id+'|'+q.ep.key))&&(counts.get(q.x.id)||0)<n))
   while(ordered.length<limit&&pending.some(b=>b.length)){
    for(const b of pending)while(b.length){
     const before=ordered.length
     add(b.shift(),n,unique)
     if(before!==ordered.length)break
    }
   }
  }
 }
 return ordered
}
export function overlayHolds(records,now){
 return Object.fromEntries(Object.entries(records||{}).filter(([id,at])=>
  /^[0-9a-f]{64}$/.test(id)&&Number.isSafeInteger(at)&&at>now-14*86400000&&at<=now).slice(-2000))
}
// A late segment failure on an otherwise healthy host need not consume a
// full day. Offer one earlier recheck in an existing pass. Require verified
// success on the same origin. Do not retry access failures, missing files,
// blocked requests, unknown manifests, rejected cuts or suspect overlays.
export function rememberFailures(state,results,now,adopted,paused=new Set()){
 const cutoff=now-24*3600000
 const failed=Object.entries(state.failedParts||{}).filter(([,at])=>at>cutoff)
 const held=overlayHolds(state.overlayHits,now)
 const retried=Object.fromEntries(Object.entries(state.retestedOrigins||{}).filter(([k,at])=>
  /^[0-9a-f]{64}$/.test(k)&&Number.isSafeInteger(at)&&at>cutoff&&at<=now))
 const host=q=>{try{return new URL(q.ep.url).hostname}catch{return ''}}
 const proven=new Set(),blocked=new Set(paused)
 for(const {q,r} of results){
  if(r?.ok&&adopted?.has(q.ep.url)&&r.overlay===false&&r.frameChecks>=2)proven.add(host(q))
  if(['accessDenied','rateLimited','blockedRequest'].includes(r?.error))blocked.add(host(q))
 }
 let queued=0
 const retry=Object.fromEntries(Object.entries(state.probeRetry||{}).filter(([,at])=>at>now&&at<=now+3*3600000))
 for(const {q,r} of results)if(r?.error!=='deferred'&&(!r?.ok||adopted&&!adopted.has(q.ep.url))){
  const key=digest(q.ep.url)
  if(r?.overlay===true)held[key]=now
  if(r?.error==='screenUnavailable'||r?.error==='browserUnavailable')retry[key]=now+3*3600000
  else if(queued<16&&['pair','standby'].includes(q.group)&&host(q)&&proven.has(host(q))&&!blocked.has(host(q))&&
    r?.ok===false&&!r.overlay&&!held[key]&&!retried[key]&&!(state.failedParts?.[key]>cutoff)&&
    (r.error==='timeout'||r.error==='hlsError'&&['segment-server','segment-transport'].includes(r.mediaStage))){
   retry[key]=now+3*3600000
   retried[key]=now
   queued++
  }else failed.push([key,now])
 }
 if(queued||state.retestedOrigins)state.retestedOrigins=Object.fromEntries(Object.entries(retried).slice(-600))
 state.probeRetry=Object.fromEntries(Object.entries(retry).slice(-1000))
 state.overlayHits=overlayHolds(held,now)
 state.failedParts=Object.fromEntries(failed.slice(-9000))
 return queued
}

const partOrder={上:'1',中:'2',下:'3'}
const ordinal=key=>key.replace(/([上中下])$/,(_,part)=>'-'+partOrder[part])
export function compareParts(a,b){
 return ordinal(coveredParts(a)[0]).localeCompare(ordinal(coveredParts(b)[0]),'zh-Hans',{numeric:true})
}
export function orderParts(film,eps,now){
 eps.sort((a,b)=>film.kind==='综艺'
   ? Number(mainPart(film,a,now))-Number(mainPart(film,b,now))||compareParts(a,b)
   :compareParts(a,b))
}

// Counts are per movie or per episode. Providers alone do not prove independence.
export function distinctOrigin(a,b){
 if(!a?.url||!b?.url||a.url===b.url)return false
 if(a.provider==null||b.provider==null||String(a.provider)===String(b.provider))return false
 try{return new URL(a.url).hostname!==new URL(b.url).hostname}
 catch{return false}
}
export function readyRoutes(ep,film){
 const live=(ep?.lines||[]).filter(l=>l.state==='ok'&&!onHold(l.url)&&(!film||!flagged(film,l)))
 if(!live.length)return []
 const main=live[0],backup=live.find(l=>distinctOrigin(main,l))
 return backup?[main,backup]:[main]
}
export function routeStats(state){
 const totals={none:0,single:0,dual:0,fullyCovered:0,titles:0}
 for(const f of state.catalog.films){
  const eps=state.items[f.id]||[]
  let all=!!eps.length
  for(const ep of eps){
   const count=readyRoutes(ep,f).length
   totals[['none','single','dual'][count]]++
   if(count<2)all=false
  }
  totals.titles++
  if(all)totals.fullyCovered++
 }
 return totals
}

// The budget is per title. Keep independent cursors so that movies, non-TV
// releases and foreign dramas all make progress, including older seasons.
export function backupWindow(state,byId,now,large){
 const byFilm=new Map(state.catalog.films.map(f=>[f.id,f]))
 const pools=[[],[]]
 for(const x of byId.values()){
  const episodes=x.film&&state.items[x.film.id]
  if(!episodes||!x.year||excluded(x)||paidRelease(x))continue
  const film=byFilm.get(x.film.id)
  if(!film||film.credit||film.kind==='体育'||excluded(film)||paidRelease(film))continue
  if(!episodes.some(ep=>mainPart(film,ep,now)&&readyRoutes(ep,film).length===1))continue
  pools[Number(!!x.tv)].push({film,x})
 }
 return pools.flatMap((entries,i)=>{
  entries.sort((a,b)=>a.film.id.localeCompare(b.film.id))
  const {selected,positions}=seriesWindow(state,i?'spareSeriesAfter':'spareMovieAfter',
    entries,(large?[5,9]:[3,5])[i],r=>r.film,r=>r.film.id)
  Object.assign(state,positions)
  return selected.map(r=>r.x)
 })
}

// A warmed draft can contain yesterday's gaps. Reclassify every candidate
// from the current episode lines before both trimming and probing the draft.
export function coverageIndex(state){
 const films=new Map()
 for(const f of state.catalog.films){
  films.set('local-'+f.id,f)
  if(f.doubanId&&(!films.has(f.doubanId)||films.get(f.doubanId).verified<f.verified))films.set(f.doubanId,f)
 }
 const charts=state.catalog.board
 const featured=new Set(['movie','fresh','showing'].flatMap(k=>charts[k].map(x=>x.id)))
 return q=>{
  const film=films.get(q.x.id)
  const episodes=film&&state.items[film.id]
  const part=episodes?.find(e=>e.key===q.ep.key)||(!q.x.tv&&episodes?.length===1?episodes[0]:null)
  if(!part&&film?.kind==='剧集'&&episodes&&overlapsPair(episodes,q.ep))return {tier:2,featured:false,overlap:true}
  const ready=state.catalog.cinema?.retry?.[film?.id]?[]:readyRoutes(part,film)
  const replacement=ready.length===1&&q.num!=null&&!distinctOrigin(ready[0],{url:q.ep.url,provider:q.num})
  return {tier:replacement?2:ready.length,featured:!q.x.tv&&featured.has(q.x.id)}
 }
}
// Protect both requested groups even if one lane has thousands of candidates.
// Unused slots flow back to the remaining standby pool.
export function chooseBackups(pool,limit){
 if(limit<3)return roundRobin(pool,limit)
 const films=pool.filter(q=>q.row?.kind==='电影')
 const series=pool.filter(q=>overseas(q.row))
 const chosen=[...roundRobin(films,Math.floor(limit/3)),...roundRobin(series,Math.floor(limit/2))]
 const used=new Set(chosen.map(q=>q.x.id+'|'+q.ep.key))
 const rest=pool.filter(q=>!used.has(q.x.id+'|'+q.ep.key))
 chosen.push(...roundRobin(rest,limit-chosen.length))
 if(chosen.length<limit){
  const done=new Set(chosen)
  chosen.push(...roundRobin(pool.filter(q=>!done.has(q)),limit-chosen.length))
 }
 return chosen
}
export function pick(queue,limit,state){
 if(!state)return roundRobin(queue,limit)
 const classify=coverageIndex(state)
 const pools=[[],[],[]]
 const original=new Map()
 for(const q of queue){
  const {tier,featured,overlap}=classify(q)
  if(overlap)continue
  const candidate=featured?{...q,group:'premiere'}:q
  original.set(candidate,q)
  pools[tier].push(candidate)
 }
 // A full queue of new releases used to starve single-route episodes forever.
 // Reserve only slots that can actually be filled. Small checks stay gap-first.
 const quota=limit>=12?Math.floor(limit/3):0
 const reserved=chooseBackups(pools[1],quota)
 const picked=roundRobin(pools[0],limit-reserved.length).map(q=>original.get(q))
 for(const pool of pools.slice(1)){
  if(picked.length>=limit)break
  picked.push(...(pool===pools[1]?chooseBackups:roundRobin)(pool,limit-picked.length).map(q=>original.get(q)))
 }
 return picked
}

// When a secondary source has worked repeatedly on one season, search
// adjacent seasons on the next pass. This uses only public catalog results.
// A family name is a search hint, never a substitute for matching the ID.
export function relatedStandbys(state,now){
 const series=new Map(),seeds=[]
 for(const film of state.catalog.films){
  if(film.kind!=='剧集'||!film.doubanId||film.credit||excluded(film)||paidRelease(film))continue
  const season=identifySeason(film.title)
  if(!season)continue
  const eps=state.items[film.id]||[]
  const fresh=new Map()
  let gap=false
  for(const ep of eps){
   if(!mainPart(film,ep,now))continue
   const live=readyRoutes(ep,film)
   if(live.length===1)gap=true
   if(live.length!==2)continue
   for(const l of live)if(l.checkedAt>=now-86400000&&l.checkedAt<=now){
    const hits=fresh.get(l.provider)||{count:0,last:0}
    hits.count++;hits.last=Math.max(hits.last,l.checkedAt);fresh.set(l.provider,hits)
   }
  }
  for(const {count,last} of fresh.values())if(count>=3)
   seeds.push({key:season.key,number:season.number,count,last})
  if(gap){
   if(!series.has(season.key))series.set(season.key,[])
   series.get(season.key).push({number:season.number,id:film.doubanId})
  }
 }
 for(const seed of seeds.sort((a,b)=>b.count-a.count||b.last-a.last)){
  const related=(series.get(seed.key)||[]).filter(s=>s.number!==seed.number)
  if(related.length)return related.sort((a,b)=>Math.abs(a.number-seed.number)-Math.abs(b.number-seed.number)).slice(0,4).map(s=>s.id)
 }
 return []
}

// Finish one short batch of standbys for a season that
// already has a working primary. Never use an ambiguous season or two URLs
// for a single part, or retest an occupied slot.
export function standbyParts(state,chosen,now,limit){
 const classify=coverageIndex(state)
 const key=q=>q.x.id+'|'+q.ep.key
 const used=new Set(chosen.map(key))
 const active=new Set(chosen.filter(q=>classify(q).tier===1).map(q=>q.x.id))
 const recovered=new Set([...aliasSubjects,...relatedStandbys(state,now)])
 const eligible=state.queue.filter(q=>q.x.tv&&!q.x.localId&&q.row?.kind==='剧集'&&
  (active.has(q.x.id)||recovered.has(q.x.id))&&q.row.subjectId===q.x.id&&q.row.year===q.x.year&&
  /^[1-9]\d{0,2}$/.test(q.ep.key)&&!onHold(q.ep.url)&&!paidRelease(q.row)&&
  mainPart(q.row,q.ep,now)&&!excluded(q.row)&&classify(q).tier===1)
 eligible.sort((a,b)=>Number(recovered.has(b.x.id))-Number(recovered.has(a.x.id))||
  compareParts(a.ep,b.ep))
 const batch=[]
 for(const q of eligible){
  if(batch.length>=limit)break
  if(used.has(key(q)))continue
  used.add(key(q));batch.push(q)
 }
 return batch
}

// After giving each lane a turn, finish short runs of unserved episodes.
// Only consider the already screened queue, one URL per season and episode.
export function continuations(state,chosen,limit,now){
 const classify=coverageIndex(state)
 const eligible=q=>q.x.tv&&!q.x.localId&&q.row?.kind==='剧集'&&q.x.id===q.row.subjectId&&
   q.x.year===q.row.year&&/^[1-9]\d{0,2}$/.test(q.ep.key)&&!onHold(q.ep.url)&&
   !paidRelease(q.row)&&mainPart(q.row,q.ep,now)&&classify(q).tier===0
 const groups=new Map(chosen.filter(eligible).map(q=>[q.x.id,new Map()]))
 if(!groups.size)return []
 const used=new Set(chosen.map(q=>q.x.id+'|'+q.ep.key))
 for(const q of state.queue){
  const group=groups.get(q.x.id)
  if(!group||group.has(q.ep.key)||used.has(q.x.id+'|'+q.ep.key)||!eligible(q))continue
  group.set(q.ep.key,q)
 }
 const ordered=[...groups.values()].sort((a,b)=>a.size-b.size)
   .flatMap(group=>[...group.values()].sort((a,b)=>compareParts(a.ep,b.ep)))
 const regular=dramaOrder(ordered,q=>q.row)
 const reserve=limit>=12&&state.longSeriesAfter&&chosen.some(q=>q.resumeSeason&&q.x.id===state.longSeriesAfter)?
  ordered.filter(q=>q.resumeSeason&&q.x.id===state.longSeriesAfter).slice(0,Math.floor(limit/3)):[]
 return [...reserve,...regular.filter(q=>!reserve.includes(q))].slice(0,limit)
}
