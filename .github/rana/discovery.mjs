import {catalogSeasons} from './catalog-seasons.mjs'
import {seasonRecovery} from './season-recovery.mjs'
import {extraMatches} from './accelerate.mjs'
import {priorityWindow,lookupTerm,pilotSearch} from './standby.mjs'
import {expandWatchlist,watchQueries,watchMatch} from './watchlist.mjs'
import {secureJSON} from './charts.mjs'
import {backlog,missingRow,rememberCount,movieEdition,featureRow,inspectedFeature} from './backlog.mjs'
import {dramaOrder,seriesWindow,overseas} from './series-priority.mjs'
import {consensus,movieSearches,titleVariants,aliasMatch,dayInChina} from './cinema.mjs'
import {coverageIndex,relatedStandbys,standbyParts,readyRoutes,backupWindow,overlayHolds,sameNumbering,compareParts,coveragePlan,queryFor,comedy,recent,mainPart,paidRelease,playable,pick} from './coverage.mjs'
import {collectionHoles,moviesToScan,movieRow,confirmedMovie} from './movie-backfill.mjs'
import {refreshRatings} from './update-ratings.mjs'
import {excluded} from './selection.mjs'
import {onHold,firstPlayable,upgradeGoal,quietHD,providers,charts,aliasSubjects,acceptable,poster,fits,norm,digest,safeLabel,premiereDate} from './rules.mjs'
import {fetchFeed} from './feeds.mjs'
import {seasonsToScan,seasonRow,confirmedSeason,seasonLookups as planSeasons,identifySeason} from './season-backfill.mjs'

const delay=n=>new Promise(resolve=>setTimeout(resolve,n))
export const unique=arr=>[...new Set(arr)]
function distinct(rows){return [...new Map(rows.map(x=>[x.id,x])).values()]}
export function chartEntries(board){
 return distinct(charts.flatMap(t=>board[t].map(x=>({...x,tv:t==='tv'}))))
}
const isSeries=row=>['综艺','剧集'].includes(row.kind)||row.episodes.length>1
// A season number can be written as 第三季, 第3季 or S03. Treat these
// as equivalent only with the same independently identified TV subject.
export function sameSeasonEdition(row,entry){
 if(!entry?.tv||!row.subjectId||row.subjectId!==entry.id||row.year!==entry.year)return false
 const a=identifySeason(row.title),b=identifySeason(entry.title)
 return !!a&&a.number>1&&a.key===b?.key&&a.number===b.number&&fits({...row,title:entry.title},entry,true)
}
export async function subject(row,alternatives=[]){
 if(!/^\d{5,10}$/.test(row.subjectId))return
 const tv=isSeries(row)
 const r=await fetch('https://m.douban.com/rexxar/api/v2/'+(tv?'tv':'movie')+'/'+row.subjectId,{
   headers:{Referer:'https://m.douban.com/movie/subject/'+row.subjectId+'/'},redirect:'error',signal:AbortSignal.timeout(6000)})
 if([400,403,429].includes(r.status))throw Error('subject lookups unavailable')
 if(!r.ok||Number(r.headers.get('content-length'))>2000000)return
 const doc=await r.json()
 const v=Number(doc.rating?.value)
 if(String(doc.id)!==row.subjectId||!doc.title||doc.is_released===false)return
 const entry={id:row.subjectId,title:safeLabel(doc.title,90),year:String(doc.year||''),tv,
    rate:v>0&&v<=10?v.toFixed(1):'',cover:poster(doc.pic?.normal||doc.cover?.url)}
 if(row.kind==='剧集'){
  if(Number.isInteger(doc.episodes_count))entry.total=doc.episodes_count
  const dates=(Array.isArray(doc.pubdate)?doc.pubdate:[]).map(s=>premiereDate(String(s).slice(0,10))).filter(Boolean).sort()
  if(dates.length)entry.premiere=dates[0]
 }
 // One subject request covers multiple releases. A dubbed title may precede the exact match.
 return [row,...alternatives].some(candidate=>candidate.subjectId===entry.id&&
   (fits(candidate,entry,tv)||sameSeasonEdition(candidate,entry)))?entry:null
}
export function lookup(catalog){
 const byId=new Map(),exact=new Map()
 const entries=chartEntries(catalog.board)
 for(const x of entries){byId.set(x.id,x);exact.set(norm(x.title)+'|'+x.year,x)}
 for(const f of catalog.films){
  if(!f.doubanId){
   if(!f.year||f.credit||f.kind==='体育'||/成人版|里番|枪版|抢先/.test(f.title+' '+f.genres))continue
   const x={id:'local-'+f.id,localId:f.id,title:f.title,year:f.year,film:{id:f.id},tv:f.episodeCount>1||f.kind==='剧集'||f.kind==='综艺'}
   byId.set(x.id,x)
   continue
  }
  if(byId.has(f.doubanId))continue
  const x={id:f.doubanId,title:f.title,year:f.year,rate:f.rating,film:{id:f.id},tv:f.episodeCount>1||f.kind==='剧集'||f.kind==='综艺'}
  byId.set(x.id,x)
  const k=norm(f.title)+'|'+f.year
  if(!exact.has(k))exact.set(k,x)
 }
 return {byId,exact,entries}
}
// Search once per source/keyword, then apply every matching rule separately.
// Two seasons with the same search term must not overwrite one another.
export function groupRequests(jobs){
 const batches=new Map()
 for(const task of jobs){
  const key=task.mode==='latest'?'page:'+task.page:task.mode==='detail'?'detail:'+task.ids.join(','):'title:'+task.query
  if(!batches.has(key))batches.set(key,[])
  batches.get(key).push(task)
 }
 return [...batches.values()]
}
export async function discover(state,plan,stats,now,{fetcher=fetchFeed,lookupSubject=subject,wait=delay,get=fetcher===fetchFeed?secureJSON:null}={}){
 const idx=lookup(state.catalog)
 const round=state.watchlist?.round||0
 const more=await expandWatchlist(state,plan,stats,now,{get,wait})
 const extras=watchQueries(more,round)
 const checked=new Map(more.map(x=>[x.id,x]))
 stats.queriesSaved=0
 const targets=plan.dry?null:backlog(state,now,plan.daily||plan.fill)
 if(targets)Object.assign(stats,{pendingTV:targets.pendingTV,pendingMovies:targets.pendingMovies,backlogScanned:targets.selected})
 stats.sources={}
 const focus=plan.dry?null:coveragePlan(state,now,plan.daily||plan.fill)
 const tracked=focus?[...focus.shows,...focus.follow,...focus.all]:[]
 stats.varietyTracked=focus?.shows.length||0
 stats.partsScanned=new Set(tracked.map(f=>f.id)).size
 stats.incomplete=focus?.gaps||0
 if(!plan.dry)state.unfinished=Object.fromEntries(Object.entries(state.unfinished||{}).filter(([,until])=>until>now))
 const known=new Map(state.catalog.films.map(f=>[f.id,f]))
 const active=idx.entries.filter(x=>!excluded(x)&&x.year&&(!x.film||!known.get(x.film.id)?.verified||!state.items[x.film.id]?.some(playable)))
 // Search every unfilled chart slot daily. Smaller rotations supplement the six-hour charts.
 const rotate=(arr,n)=>arr.length?arr.slice(n%arr.length).concat(arr.slice(0,n%arr.length)):[]
 const goal=x=>{
  const f=known.get(x.film?.id)
  return f?.verified&&!f.credit&&f.kind!=='体育'?upgradeGoal(f,state.items[f.id]):''
 }
 const lower=idx.entries.filter(x=>goal(x)==='primary')
 const repairs=Object.keys(state.retry||{}).map(id=>idx.byId.get(id)).filter(Boolean)
 // Search unfilled hot and recent films even between chart refreshes.
 const byFilmRank=new Map(['movie','fresh'].flatMap(k=>state.catalog.board[k].map(x=>[x.id,x.rank])))
 const cinema=new Set(state.catalog.board.showing.map(x=>x.id))
 const films=active.filter(x=>!x.tv&&byFilmRank.has(x.id)).sort((a,b)=>byFilmRank.get(a.id)-byFilmRank.get(b.id))
 const releases=active.filter(x=>!x.tv&&cinema.has(x.id)&&!byFilmRank.has(x.id)&&!x.title.includes('演唱会'))
 const tracks=state.catalog.cinema?.tracks||{}
 const due=plan.dry?[]:movieSearches(state,now)
 const fallback=[...films,...releases].filter(x=>!tracks[x.id])
 const hot=plan.dry?[]:distinct([...fallback,...due]).slice(0,64)
 const searched=new Set(),audio=new Map()
 const alternate=rotate(hot.filter(x=>titleVariants(tracks[x.id]).length),Math.floor(now/10800000)*7).slice(0,7)
 stats.aliasSearches=alternate.length
 stats.featureSearches=hot.length
 const pending=plan.daily?active:plan.charts?rotate(active,Math.floor(now/21600000)*5).slice(0,5):[]
 const upgrades=plan.charts&&!plan.dry?rotate(lower,Math.floor(now/21600000)*8).slice(0,8):[]
 const gaps=[...idx.byId.values()].filter(x=>x.film&&!known.get(x.film.id)?.verified)
 const library=plan.dry?[]:rotate(gaps,Math.floor(now/10800000)*7).slice(0,plan.daily?24:7)
 // Even after the first success, rotate through verified legacy titles for
 // higher resolution or versions without recognized insertions.
 const goals=plan.dry?{}:Object.groupBy([...idx.byId.values()],goal)
 const cycle=Math.floor(now/10800000)
 const better=['primary','episodes','uhd'].flatMap((key,i)=>{
  const n=[7,2,1][i]
  return rotate(goals[key]||[],cycle*n).slice(0,n)
 })
 // Rotate recent scripted series through the existing search budget, including
 // titles whose first episode already plays and which have fallen off the chart.
 const airing=[...idx.byId.values()].filter(x=>{
  const f=known.get(x.film?.id)
  const since=now-Date.parse(premiereDate(f?.premiere))
  return !x.localId&&f?.kind==='剧集'&&since>=0&&since<=90*86400000
 }).sort((a,b)=>a.id.localeCompare(b.id))
 const airingWindow=seriesWindow(state,'airingAfter',airing,plan.daily?10:5,x=>known.get(x.film.id),x=>x.id,cycle*5)
 const follow=airingWindow.selected
 if(!plan.dry)Object.assign(state,airingWindow.positions)
 const wanted=tracked.map(f=>idx.byId.get(f.doubanId)).filter(Boolean)
 const desired=plan.dry?[]:distinct([...wanted,...library,...repairs.slice(0,10),...pending,...follow,...upgrades,...better]).filter(x=>!tracks[x.id]&&!hot.some(h=>h.id===x.id)).slice(0,plan.daily?150:40)
 const rotation={...state}
 const large=plan.daily||plan.fill
 const focusBackups=plan.dry?null:priorityWindow(state,idx.byId,now,large,plan.accelerate)
 const ordinary=plan.dry?[]:backupWindow(rotation,idx.byId,now,large)
 const backups=distinct([...(focusBackups?.ordered||[]),...ordinary])
 // Look up corrected season metadata by series name. Still require the
 // exact subject and episode during matching. Do not spend the rotation budget.
 const targetsForReview=plan.fill||plan.daily?[...new Set([...aliasSubjects,...relatedStandbys(state,now)])]:[]
 const recovered=targetsForReview.map(id=>idx.byId.get(id)).filter(x=>{
  const f=known.get(x?.film?.id)
  return f?.kind==='剧集'&&state.items[f.id].some(ep=>readyRoutes(ep,f).length===1)
 })
 const top=large&&!plan.dry?state.catalog.board.top250.flatMap(row=>{
  const x=idx.byId.get(row.id),f=known.get(x?.film?.id)
  return f&&state.items[f.id]?.length===1&&readyRoutes(state.items[f.id][0],f).length===1?[x]:[]
 }).slice(0,4):[]
 const standbyTargets=distinct([...recovered,...top,...backups])
 const completed=new Set()
 stats.backupPlanned=standbyTargets.length
 const seen= new Set(Object.values(state.items).flatMap(es=>es.flatMap(e=>e.lines.map(l=>l.url))))
 const withinTotal=(x,ep)=>{
  const total=state.episodeTotals?.[x.id]||x.total
  return !x.tv||!total||!/^\d+$/.test(ep.key)||Number(ep.key)<=total
 }
 const held=overlayHolds(state.overlayHits,now)
 const retryable=ep=>!held[digest(ep.url)]&&!(state.probeRetry?.[digest(ep.url)]>now)&&(state.failedParts?.[digest(ep.url)]||0)<now-86400000
 const queuedOK=q=>catalogSeasons.keep(state,q,now)&&withinTotal(q.x,q.ep)&&!paidRelease(q.row)&&mainPart(q.row,q.ep,now)&&!excluded(q.x)&&!excluded(q.row)&&
   retryable(q.ep)
 const queue=new Map((state.queue||[]).filter(q=>queuedOK(q)&&now-q.at<36*3600000&&!onHold(q.ep.url)&&!seen.has(q.ep.url)).map(q=>[q.ep.url,q]))
 const requested=new Set(), deferred=[]
 const seasonScan=seasonsToScan(state,now,plan.dry?1:plan.daily||plan.fill?10:7)
 const movieScan=moviesToScan(state,now,plan.dry?1:plan.daily||plan.fill?8:5)
 const rotatingMovies=movieScan.selected
 const holes=plan.dry?[]:collectionHoles(state,now)
 movieScan.selected=[...holes,...rotatingMovies.filter(r=>!holes.some(h=>r.key===h.key))]
 const movieCandidates=new Map()
 const seasonCandidates=new Map()
 const seasonKnown=[]

 let collected=0
 function consider(row,p,x,lane,fromBacklog=false){
  if(!x||excluded(x)||excluded(row)||!acceptable(row,p.line))return
  row=movieEdition(row,x)
  if(!row)return
  const track=tracks[x.id]
  if(track&&(excluded(track)||(!x.film&&track.date>dayInChina(now)&&!(track.digital&&track.digital<=dayInChina(now)))))return
  if(x.localId){
   // Without a subject ID require the original title, release year, category
   // and either a credited person or a unique exact multi-episode count.
   const f=known.get(x.localId)
   if(!f||f.doubanId||norm(row.title)!==norm(f.title)||row.year!==f.year||f.kind!==row.kind)return
   const overlap=(a,b)=>String(a||'').split(/[、,，/|]/).map(norm).some(s=>s.length>1&&!['未知','佚名','不详'].includes(s)&&norm(b).includes(s))
   const sameSeries=f.episodeCount>=3&&f.episodeCount===row.episodes.length&&norm(f.title).length>=4
   if(!sameSeries&&!overlap(f.actors,row.actors)&&!overlap(f.director,row.director))return
   if(!x.tv&&row.episodes.length!==1)return
  }else if(!fits(row,x,x.tv)&&!sameSeasonEdition(row,x)&&!aliasMatch(row,x,track))return
  if(!x.localId&&!x.film&&state.catalog.films.some(f=>!f.doubanId&&f.year===x.year&&norm(f.title)===norm(x.title)))return
  if(track&&row.audio&&row.subjectId===x.id&&!x.tv){
   if(!audio.has(x.id))audio.set(x.id,{})
   audio.get(x.id)[p.line]=row.audio
  }
  const existing=x.film&&state.items[x.film.id]
  const current=known.get(x.film?.id)
  if(current&&(excluded(current)||current.kind!==row.kind))return
  const isShow=row.kind==='综艺'
  const hot=isShow&&comedy(row)&&recent(row,now)
  if(!plan.dry&&x.tv&&!x.localId&&row.episodes.some(e=>!playable(existing?.find(v=>v.key===e.key))))
   state.unfinished[x.id]=now+7*86400000
  const order=x.tv&&(!x.localId||row.kind==='综艺')?row.episodes.slice().reverse():row.episodes
  // Only release episodes that actually passed a playback test.
  const want=order.filter(ep=>(!isShow||!existing||sameNumbering(existing,ep))&&mainPart(row,ep,now)&&retryable(ep)&&!onHold(ep.url)&&!seen.has(ep.url)&&!queue.has(ep.url))
    .filter(ep=>{
      if(!withinTotal(x,ep))return false
      const same=existing?.find(z=>z.key===ep.key)
      if(!same)return !x.localId
      // A replacement may have the same provider but a new playlist. The URL
      // deduplication above still excludes every link already in the catalog.
      const upgrade=fromBacklog&&x.preferHD&&current&&row.subjectId===x.id
      return !same.lines.some(l=>l.provider===String(p.line)&&l.state==='ok'&&(!upgrade||quietHD(current,l))&&!state.retry[x.id]&&!state.catalog.cinema?.retry?.[x.film?.id])
    })
  if(!want.length)return
  const newPart=ep=>!existing?.some(e=>e.key===ep.key&&
    playable(e))
  want.sort((a,b)=>Number(newPart(b))-Number(newPart(a)))
  // Fill missing episodes in sequence before looking for alternate lines.
  if(row.kind==='剧集')want.sort((a,b)=>Number(newPart(b))-Number(newPart(a))||a.key.localeCompare(b.key,'zh-Hans',{numeric:true}))
  else if(!isShow&&x.tv&&!existing&&want.length>1)want.unshift(want.pop())
  const film=known.get(x.film?.id)
  const first=film&&firstPlayable(film,existing)
  const priority=e=>{
    if(newPart(e))return 3
    if(!film)return 0
    const saved=existing.find(part=>part.key===e.key)
    if(readyRoutes(saved,film).length===1)return 2
    if(quietHD(film,saved?.lines[0]))return 0
    return e.key===first?.key?2:1
  }
  if(film)want.sort((a,b)=>priority(b)-priority(a))
  if(isShow)want.sort((a,b)=>Number(newPart(b))-Number(newPart(a))||compareParts(b,a))
  const matchedSeries=x.tv&&!x.localId&&row.kind==='剧集'&&row.subjectId===x.id&&row.year===x.year
  const cap=matchedSeries?(plan.fill?24:12):x.localId||!x.tv?1:plan.fill?12:4
  for(const ep of want.slice(0,cap)){
   const backlogBonus=fromBacklog&&newPart(ep)?25:0
   const score=backlogBonus+(hot&&newPart(ep)?20:0)+(priority(ep)===2?10:priority(ep)===1?4:0)+(!x.film?100:!known.get(x.film.id)?.verified?95:newPart(ep)?85:state.retry[x.id]?80:50)+(x.rank?5:0)+(x.tv&&ep===(isShow?want[0]:row.episodes[0])?4:0)+([22,23,41].includes(p.line)?4:p.line===13?3:p.line===12?2:1)
   const {kind,area,genres,actors,director,title,year,subjectId}=row
   const group=hot&&newPart(ep)?'comedy':lane||(x.tv&&newPart(ep)?(current?'missing':'season'):'general')
   const reference=checked.get(x.id)
   const minutes=reference&&reference.year===x.year&&reference.tv===x.tv&&reference.minutes?.length?reference.minutes:null
   queue.set(ep.url,{at:now,score,group,
     ...(large&&fromBacklog&&x.resumeSeason&&matchedSeries&&newPart(ep)?{resumeSeason:true}:{}),
     ...(minutes?{minutes}:{}),x:{id:x.id,...(x.localId?{localId:x.localId}:{}),title:x.title,year:x.year,rate:x.rate||'',cover:poster(x.cover),tv:x.tv,...(premiereDate(x.premiere)?{premiere:x.premiere}:{})},
     row:{title,year,subjectId,kind,area:safeLabel(area,40),genres:safeLabel(genres,60),actors:safeLabel(actors,120),director:safeLabel(director,80),poster:poster(row.poster)},
     ep:{key:ep.key,title:safeLabel(ep.title,64),url:ep.url},num:p.line})
   collected++
  }
 }
 await Promise.all(providers.map(async p=>{
  const report=stats.sources[p.line]={requests:0,nonempty:0,errors:0}
  const pause=state.pairCooldown?.[p.line]
  if(pause>now&&pause<=now+86400000){report.reason='cooldown';return}
  const jobs=[{mode:'latest',page:1}]
  if(!plan.dry)jobs.push({mode:'latest',page:2})
  const repair=large&&!plan.dry&&seasonRecovery.lookup(state,p.line,now)
  if(repair)jobs.push({mode:'search',query:repair,seasonRepair:true})
  const detail=reviewSeasonListings(plan)&&catalogSeasons.request(state,p.line,now)
  if(detail)jobs.push(detail)
  // One lookup serves all selected seasons of the same family. Do not lose
  // the entire standby lane to failures in unrelated chart or latest queries.
  for(const x of standbyTargets)jobs.push({mode:'search',query:x.localId?queryFor(x):lookupTerm(x),target:x,standby:true})
  for(const x of hot)jobs.push({mode:'search',query:x.title,target:x,tracked:true})
  for(const [query,subjects] of targets?.queries||[]){
   const task=jobs.find(j=>j.query===query)
   if(task)task.subjects=subjects
   else jobs.push({mode:'search',query,subjects})
  }
  for(const x of alternate){
   const names=titleVariants(tracks[x.id])
   jobs.push({mode:'search',query:names[(cycle+Number(p.line))%names.length],target:x})
  }
  for(const query of focus?.keywords||[])jobs.push({mode:'search',query,comedy:true})
  for(const family of seasonScan.selected)jobs.push({mode:'search',query:family.name,family})
  for(const movie of movieScan.selected)jobs.push({mode:'search',query:movie.name,movie})
  for(const x of desired)if(!backups.some(t=>t.id===x.id))jobs.push({mode:'search',query:queryFor(x),target:x})
  for(const [query,watch] of extras)jobs.push({mode:'search',query,watch})
  const requests=groupRequests(jobs)
  stats.queriesSaved+=jobs.length-requests.length
  for(const tasks of requests){
   if(report.errors>=3)break
   const start=Date.now()
   report.requests++
   try{
    const rows=await fetcher(p,{...(tasks.find(t=>t.movie||t.family)||tasks[0]),timeoutMs:7500})
    if(tasks[0].catalogSeason){
     const verified=catalogSeasons.collect(state,p.line,rows,now)
     state.catalogSeasonAt??={}
     for(const code of tasks[0].ids)state.catalogSeasonAt[p.line+'|'+code]=now
     for(const q of verified){
      if(seen.has(q.ep.url)||!retryable(q.ep)||queue.has(q.ep.url))continue
      queue.set(q.ep.url,q);collected++
     }
    }
    if(tasks.some(t=>t.seasonRepair)){
     state.seasonReviewAt??={}
     state.seasonReviewAt[p.line]=now
    }
    for(const task of tasks)if(task.standby)completed.add(task.target.id)
    if(rows.length)report.nonempty++
    if(rows.length&&tasks[0].mode==='latest')requested.add(p.line)
    for(const task of tasks)if(task.tracked)searched.add(task.target.id)
    for(const task of tasks)if(!task.catalogSeason)for(const raw of rows){
     if(paidRelease(raw)||excluded(raw))continue
     const row=['综艺','剧集'].includes(raw.kind)?{...raw,episodes:raw.episodes.filter(e=>mainPart(raw,e,now))}:raw
     if(!acceptable(row,p.line)||task.comedy&&(!comedy(row)||!recent(row,now)))continue
     if(task.seasonRepair){
      for(const q of seasonRecovery.candidates(state,p.line,row,now)){
       if(seen.has(q.ep.url)||!retryable(q.ep)||queue.has(q.ep.url))continue
       queue.set(q.ep.url,q);collected++
      }
      continue
     }
     if(task.watch){
      const x=task.watch.get(row.subjectId),version=watchMatch(row,x)
      if(version){
       if(x.tv)rememberCount(state,x)
       const before=collected
       consider(version,p,x,x.tv?'season':'movie',true)
       if(collected>before)stats.watch.candidates=(stats.watch.candidates||0)+collected-before
      }
      continue
     }
     if(task.subjects){
      const source=featureRow(row,p.line,task.subjects)
      const target=task.subjects.get(source.subjectId)
      const part=missingRow(source,target)
      if(part){
       if(target.tv)rememberCount(state,target)
       consider(part,p,target,target.tv?'season':'movie',true)
      }
      if(!task.target)continue
     }
     if(task.movie){
      const family=task.movie,m=movieRow(family,row,now)
      if(!m)continue
      const current=idx.byId.get(row.subjectId)
      if(current?.film){
       const f=known.get(current.film.id)
       if(f?.kind===row.kind&&f.episodeCount===1&&f.doubanId===row.subjectId)consider(row,p,current)
       continue
      }
      const k=family.key+'|'+m.number
      if(!movieCandidates.has(k))movieCandidates.set(k,new Map())
      const versions=movieCandidates.get(k)
      if(!versions.has(row.subjectId))versions.set(row.subjectId,[])
      versions.get(row.subjectId).push({row,p,family,number:m.number})
      continue
     }
     if(task.family){
      const m=seasonRow(task.family,row,now)
      if(!m)continue
      if(m.existing){
       const x=idx.byId.get(m.existing.doubanId||'local-'+m.existing.id)
       if(x)seasonKnown.push({row,p,x})
      }else{
       const key=task.family.key+'|'+m.number
       if(!seasonCandidates.has(key))seasonCandidates.set(key,new Map())
       const entries=seasonCandidates.get(key)
       if(!entries.has(row.subjectId))entries.set(row.subjectId,[])
       entries.get(row.subjectId).push({row,p,family:task.family,number:m.number})
      }
      continue
     }
     const x=task.target||idx.byId.get(row.subjectId)||idx.exact.get(norm(row.title)+'|'+row.year)
     if(x)consider(row,p,x)
     else if((task.mode==='latest'||task.comedy)&&row.subjectId&&Number(row.year)>=new Date(now).getUTCFullYear()-1)deferred.push({row,p})
    }
   }catch(error){
    report.errors++;stats.feedErrors++
    report.reason=error.httpStatus?'HTTP '+error.httpStatus:
     error.message==='Catalog request timed out'?'timeout':'request/parse'
    if([401,403,418,429,451].includes(error.httpStatus)){
     if(!plan.dry){state.pairCooldown??={};state.pairCooldown[p.line]=now+86400000}
     break
    }
   }
   if(jobs.length>1)await wait(Math.max(100,950-(Date.now()-start)))
  }
 }))
 stats.backupSearches=completed.size
 focusBackups?.commit(completed)
 if(ordinary.length&&ordinary.every(x=>completed.has(x.id))){
  for(const k of ['spareMovieAfter','spareSeriesAfter','spareSeriesAfterOverseas'])if(rotation[k])state[k]=rotation[k]
 }
 if(!plan.dry){
  state.cinemaChecks=Object.fromEntries(Object.keys(tracks).map(id=>[id,searched.has(id)?now:state.cinemaChecks?.[id]||0]))
  stats.moviesSearched=searched.size
  for(const [id,votes] of audio){
   const language=consensus(votes)
   if(language)tracks[id].audio=language
  }
 }
 for(const {row,p,x} of seasonKnown)consider(row,p,x)
 if(!plan.dry)Object.assign(state,seasonScan.positions)
 stats.overseasSeriesScanned=seasonScan.selected.filter(t=>overseas(t.first)).length
 const orderedSeason=dramaOrder(planSeasons(seasonCandidates,state.seasonNumbers),rows=>rows[0].family.first)
 let seasonLookups=0,seasonMatched=0
 for(const rows of orderedSeason.slice(0,plan.dry?1:plan.daily||plan.fill?10:7)){
  const {row,family,number}=rows[0]
  seasonLookups++
  try{
   const release=await lookupSubject(row,rows.slice(1).map(t=>t.row))
   if(!plan.dry){
    state.seasonNumbers??={}
    state.seasonNumbers[family.key]=number
   }
   if(confirmedSeason(family,number,release,now)&&sameSeasonEdition(row,release)&&!excluded(release)){
    if(!plan.dry)rememberCount(state,release)
    seasonMatched++
    for(const entry of rows)consider(entry.row,entry.p,release,'season')
   }
  }catch{break}
  await wait(400)
 }
 stats.seasonSeries=seasonScan.eligible;stats.seasonScanned=seasonScan.selected.length
 stats.seasonLookups=seasonLookups;stats.seasonMatched=seasonMatched
 if(!plan.dry&&rotatingMovies.length)state.movieAfter=rotatingMovies.at(-1).key
 const movies=planSeasons(movieCandidates,state.movieNumbers)
 let movieLookups=0,movieMatched=0
 for(const rows of movies.slice(0,plan.dry?1:plan.daily||plan.fill?8:5)){
  const {family,number}=rows[0]
  movieLookups++
  try{
   const release=await lookupSubject(rows[0].row,rows.slice(1).map(r=>r.row))
   if(!plan.dry){
    state.movieNumbers??={}
    state.movieNumbers[family.key]=number
   }
   const matches=rows.filter(({row})=>confirmedMovie(family,number,row,release,now))
   if(matches.length)movieMatched++
   for(const {row,p} of matches)consider(row,p,release,'movie')
  }catch{break}
  await wait(400)
 }
 stats.movieSeries=movieScan.eligible;stats.movieScanned=movieScan.selected.length
 stats.movieLookups=movieLookups;stats.movieMatched=movieMatched
 let budget=plan.dry?0:Math.max(5,(plan.fill?26:18)-seasonLookups-movieLookups)
 if(!plan.dry){
  const review=await refreshRatings(state,now,async row=>{
   const x=await lookupSubject(row)
   if(x&&row.kind==='剧集'&&x.id===row.subjectId&&row.year===x.year&&norm(row.title)===norm(x.title))rememberCount(state,x)
   return x
  },wait,Math.min(3,budget))
  budget=review.paused?0:budget-review.attempted
  stats.scoresUpdated=review.changed
 }
 const added=new Map(),attempted=new Set()
 const topics=unique(deferred.filter(t=>comedy(t.row)).map(t=>t.row.subjectId)).sort()
 if(!plan.dry&&topics.length){
  const n=Math.max(0,topics.findIndex(id=>id>(state.topicAfter||'')))
  const order=topics.slice(n).concat(topics.slice(0,n)).slice(0,plan.fill?8:2)
  deferred.sort((a,b)=>(order.includes(b.row.subjectId)?1:0)-(order.includes(a.row.subjectId)?1:0)||Number(b.row.year)-Number(a.row.year))
  state.topicAfter=order.at(-1)
 }
 for(const {row,p} of deferred){
  if(!attempted.has(row.subjectId)&&budget>0){
   attempted.add(row.subjectId);budget--
   try{
    const x=await lookupSubject(row,deferred.filter(t=>t.row.subjectId===row.subjectId).map(t=>t.row))
    if(x){
     added.set(row.subjectId,x)
     if(row.kind==='剧集'&&x.id===row.subjectId&&!excluded(x))rememberCount(state,x)
    }
   }catch{budget=0}
   await wait(400)
  }
  consider(row,p,added.get(row.subjectId))
 }
 stats.feeds=requested.size;stats.newCandidates=collected;stats.gaps=active.length
 // Bound both the private staging data and the amount of media fetched at each check.
 const sorted=[...queue.values()].sort((a,b)=>b.score-a.score||a.at-b.at)
 const pilot=plan.pilots&&!plan.dry?await pilotSearch(state,standbyTargets,now,stats,{fetcher,wait,large}):[]
 if(plan.accelerate&&!plan.dry){
  // Old deferred entries get a turn before fresh results, but only after
  // reapplying the same expiry, hold and episode limits as the main queue.
  const deferred=(state.batchQueue||[]).filter(q=>queuedOK(q)&&now-q.at<36*3600000&&
   now>=q.at&&!seen.has(q.ep.url)&&!onHold(q.ep.url))
  const pool=[...deferred,...sorted]
  state.batchQueue=extraMatches(state,pool,now,320)
  // Exact legacy listing checks have no public subject ID on the local
  // card. Keep these separately vetted candidates only in unclaimed slots.
  state.batchQueue.push(...catalogSeasons.spare(state,pool,now,320-state.batchQueue.length,{store:true}))
  stats.batchStored=state.batchQueue.length
 }
 if(sorted.length<=550){state.queue=sorted;return pilot}
 // The ordinary queue limits each season to ten parts. Preserve the rest
 // of a corrected season for its one-by-one checks within the same cap.
 const keep=recovered.length?standbyParts({...state,queue:sorted},[],now,plan.fill?44:16):[]
 const retained=new Set(keep)
 const features=sorted.filter(q=>!retained.has(q)&&inspectedFeature(q)).slice(0,2)
 // Preserve only one candidate per absent episode in this bounded slice.
 // Keep late alternatives in the normal queue and recheck all on playback.
 const batch=new Set()
 for(const q of sorted){
  if(batch.size>=8)break
  if(!q.resumeSeason||q.x.id!==state.longSeriesAfter||q.at!==now||retained.has(q)||batch.has(q.ep.key))continue
  keep.push(q);retained.add(q);batch.add(q.ep.key)
 }
 state.queue=[...keep,...features,...pick(sorted.filter(q=>!retained.has(q)&&!features.includes(q)),550-keep.length-features.length,state)]
 return pilot
}
// Scheduled discovery can revisit specific gaps without waiting for the
// daily scan. The existing per-listing timer and provider cooldown still
// apply. A single detail request per provider covers all eligible seasons.
export function reviewSeasonListings(plan){
 return !plan.dry&&!plan.pairs&&!!(plan.fill||plan.daily||plan.discover&&plan.accelerate&&!plan.charts)
}

export function takeCandidates(state,limit){
 // Reserve at most two of the normal slots for freshly identified longer
 // cuts. Small or read-only probes and all other queue ordering are unchanged.
 if(limit<12)return pick(state.queue,limit,state)
 const selected=state.queue.filter(inspectedFeature).slice(0,2)
 // Large passes still reserve their ordinary film and backup windows.
 // One slot lets continuations find the chosen season in a busy queue.
 if(limit>=60&&state.longSeriesAfter){
  const index=coverageIndex(state)
  const focus=state.queue.find(q=>q.resumeSeason&&q.x.id===state.longSeriesAfter&&q.x.tv&&!q.x.localId&&
   q.row?.kind==='剧集'&&q.row.subjectId===q.x.id&&q.row.year===q.x.year&&index(q).tier===0)
  if(focus)selected.push(focus)
 }
 if(!selected.length)return pick(state.queue,limit,state)
 return [...selected,...pick(state.queue.filter(q=>!selected.includes(q)),limit-selected.length,state)]
}
