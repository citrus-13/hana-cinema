import {checkPlayback,digest,episodeEligible,flagged,mediaOK,onHold,orderLines,summarize,toLine} from './rules.mjs'
import {distinctOrigin,mainPart,readyRoutes} from './coverage.mjs'
import {shows} from './show-editions.mjs'

// The last entry on the 167-part MBC card points to the 170-part recut.
// The existing URL is retained until both corresponding original cuts
// independently pass. No title-only matches and no extra catalog calls.
const subject='2360882'
const wrong='39672866c65551985c0a93fb3e5f4800ead4986652fac704c755545f8b098882'
const exact=new Map([[22,'119595'],[23,'88269']])
const hour=3600000
function target(s,now){
 const films=s.catalog.films.filter(f=>f.doubanId===subject)
 if(films.length!==1)return
 const film=films[0],parts=s.items[film.id]
 if(film.title!=='搞笑一家人'||film.year!=='2006'||film.kind!=='剧集'||film.area!=='韩国'||
    film.episodeCount!==167||parts.length!==167||film.credit||s.numberingReview?.archived)return
 const ep=parts.find(t=>t.key==='167')
 if(!ep||!mainPart(film,ep,now)||ep.lines.length!==1)return
 const old=ep.lines[0]
 if(old.provider!=='22'||digest(old.url)!==wrong||!mediaOK(old.url,22)||onHold(old.url))return
 const until=s.numberingReview?.retry
 if(Number.isSafeInteger(until)&&until>now&&until<=now+24*hour)return
 return {film,ep,old}
}
export function collectNumbering(s,now){
 const current=target(s,now)
 if(!current)return
 const records=new Map()
 return {
  offer(num,row){
   if(!exact.has(num)||row?.externalId!==exact.get(num)||!shows.whole(current.film,num,row,now))return
   const part=row.episodes[166]
   if(part.key!=='167'||!episodeEligible(current.film,part)||!mediaOK(part.url,num)||
      onHold(part.url)||flagged(current.film,part)||part.url===current.old.url)return
   records.set(num,{num,row,part})
  },
  plan(){
   if(records.size!==2)return
   const both=[records.get(22),records.get(23)]
   if(!distinctOrigin(...both.map(({num,part})=>({provider:num,url:part.url}))))return
   return both
  }
 }
}
export function sameEnding(previous,next){
 if(next?.length!==2)return false
 return checkPlayback(previous,'剧集')&&Math.abs(previous.duration-2735)<=3&&
  next.every(r=>checkPlayback(r,'剧集')&&Math.abs(r.duration-1750)<=3&&
   r.overlay===false&&r.frameChecks===3&&r.width>=640&&r.height>=360)&&
   Math.abs(next[0].duration-next[1].duration)<=2
}

export async function correctNumbering(s,records,now,run,options){
 const stats={tested:0,corrected:0}
 const current=target(s,now)
 if(!current||records?.length!==2||Date.now()+50000>=options.deadline)return stats
 const collector=collectNumbering(s,now)
 for(const t of records)collector.offer(t.num,t.row)
 const entries=collector.plan()
 if(!entries)return stats
 const {film,ep,old}=current
 const wanted=new Set(entries.map(t=>t.part.url))
 if(Object.values(s.items).some(es=>es.some(e=>e.lines.some(l=>wanted.has(l.url)))))return stats
 const tasks=[{url:old.url,provider:old.provider},...entries.map(t=>({url:t.part.url,provider:String(t.num),samples:3}))]
 if(tasks.some(t=>options.pausedHosts?.has(new URL(t.url).hostname)))return stats
 const results=await run(tasks,options)
 if(results.length!==tasks.length)throw Error('Incomplete edition comparison')
 stats.tested=results.filter(r=>r.error!=='deferred').length
 const [previous,...next]=results
 if(!sameEnding(previous,next)){
  // Report only bounded outcomes. Errors and URLs may contain private detail.
  const allowed=['deferred','hlsError','mediaNetwork','mediaDecode','timeout','unsupportedMedia','playbackBlocked','mediaError','playbackFailed']
  stats.checks=results.map(r=>({
   status:r.ok===true?'ok':allowed.includes(r.error)?r.error:'other',
   seconds:Number.isFinite(r.duration)&&r.duration>=0&&r.duration<=21600?Math.round(r.duration):null,
   samples:[1,2,3].includes(r.frameChecks)?r.frameChecks:0,
   overlay:typeof r.overlay==='boolean'?r.overlay:null
  }))
  if(stats.tested===3)s.numberingReview={retry:now+6*hour}
  return stats
 }
 const lines=entries.map(({num,row,part},i)=>toLine(row,part,num,next[i],now))
 if(readyRoutes({lines},film).length!==2||ep.lines[0]!==old||ep.lines.length!==1)return stats
 s.numberingReview={archived:{...old},at:now,originalDuration:previous.duration}
 ep.lines=orderLines(lines)
 for(const [i,l] of lines.entries())s.timings[digest(l.url)]=next[i].duration
 summarize(film,s.items[film.id])
 stats.corrected=1
 return stats
}
