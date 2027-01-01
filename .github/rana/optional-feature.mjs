import {fetchFeed} from './feeds.mjs'
import {digest,acceptable,providers,mediaOK,onHold,checkPlayback,orderLines,summarize,toLine,flagged,episodeEligible} from './rules.mjs'
import {mainPart,paidRelease} from './coverage.mjs'
import {excluded} from './selection.mjs'
import {featureRow,inspectedFeature} from './backlog.mjs'

// Explicitly selected, marked alternative to the two original cuts of this
// one film. Keep the ordinary ad rejection rule for every feed and candidate.
// Validate a fresh directory response and a new eight-position playback probe.
// Never treat an OCR warning as a clean result, even if a later sample is quiet.
const id='8f6fa4c7c871481ea2c3',subject='36011202',hour=3600000
const editions=[
 {num:23,code:'166881',source:'7cd007c5e8b943662b5475a6642a7b2dadba41d5ac7a73daa6bdcf97eac9312b'},
 {num:22,code:'202822',source:'431da4dc4cddcdec96c404482a4a62d1677d09dfb9319d4412fd1d8fd44885c3'}
]
export const shortCuts=new Map([
 ['22','35570eb92d713a39ceb32bed75103a8f2f3e7d3300ab90b9ed1b57e78445169b'],
 ['23','8e18aa39a93c38f15ea5faa3d0e4baf95fd4ee9e09e4c391d8016f3955e84346']
])
export const shortFeature=l=>!!l?.url&&shortCuts.get(l.provider)===digest(l.url)
const summary=(num,r,accepted)=>({provider:num,width:r?.width,height:r?.height,seconds:Math.round(r?.duration||0),
 frames:r?.frameChecks,signals:r?.adSignals,overlay:r?.overlay,accepted,error:r?.error==='overlay'?'overlay':r?.ok?'': 'unavailable'})

export function usableOptional(r){
 // inspectCandidate can set ok=false only for the specific overlay result of
 // an otherwise successful probe. Any other error is ineligible.
 if(!r||!(r.ok===false&&r.overlay===true&&r.error==='overlay'||
     r.ok===true&&r.overlay===false&&!r.error))return false
 return r.frameChecks===8&&r.width===1920&&r.height===1080&&r.adSignals===0&&
  Math.abs(r.duration-8977)<=4&&checkPlayback({...r,ok:true},'电影')
}
function current(s,now){
 const found=s.catalog.films.filter(f=>f.id===id||f.doubanId===subject),f=found[0],parts=s.items[id]
 if(found.length!==1||f.id!==id||f.doubanId!==subject||f.title!=='复仇者联盟5'||f.year!=='2026'||
    f.kind!=='电影'||f.area!=='美国'||f.credit||f.episodeCount!==1||excluded(f)||paidRelease(f)||parts?.length!==1)return
 const ep=parts[0]
 if(ep.key!=='1'||ep.lines?.length!==2||!mainPart(f,ep,now)||!episodeEligible(f,ep)||paidRelease(ep)||
    new Set(ep.lines.map(l=>l.provider)).size!==2||!ep.lines.every(l=>shortFeature(l)&&l.state==='ok'&&
      l.width===1920&&l.height===728&&mediaOK(l.url,l.provider)&&!onHold(l.url)&&!flagged(f,l)))return
 return {f,ep}
}
export function reviewedOption(s,num,rows,now){
 const v=current(s,now),release=editions.find(t=>t.num===num)
 if(!v||!release||rows?.length!==1)return
 const raw=rows[0],ep=raw?.episodes?.[0]
 if(!ep||raw.externalId!==release.code||raw.episodes.length!==1||raw.audioEdition||
   digest(JSON.stringify([num,raw.externalId,raw.subjectId||'',raw.kind,raw.title,raw.year,raw.area,raw.audio,
    raw.genres,raw.director,raw.actors,ep.key,ep.title,ep.url]))!==release.source)return
 const row=featureRow(raw,num,new Map([[subject,{}]]))
 const q={x:{id:subject,tv:false,year:'2026'},row,ep,num}
 if(!inspectedFeature(q)||!acceptable(row,num)||excluded(row)||paidRelease(row)||!mainPart(row,ep,now)||
    paidRelease(ep)||!episodeEligible(v.f,ep)||flagged(v.f,ep)||!mediaOK(ep.url,num)||onHold(ep.url))return
 const pin=digest(ep.url),miss=s.failedParts?.[pin]
 // An exact overlay hold is what was reviewed. A later network failure,
 // access denial, or rate limit still suspends the attempt.
 if(s.probeRetry?.[pin]>now||miss>now-24*hour&&s.overlayHits?.[pin]!==miss||
    s.pairCooldown?.[num]>now||s.mediaCooldown?.[new URL(ep.url).hostname]>now)return
 return q
}
export async function checkOptional(s,now,probe,options,fetcher=fetchFeed){
 const v=current(s,now)
 if(!v||s.optionalFeatureAt>now-6*hour)return
 const candidates=[],stats={planned:0,checked:[],added:0}
 for(const {num,code} of editions){
  const p=providers.find(t=>t.line===num)
  if(!p||s.pairCooldown?.[num]>now||Date.now()+35000>=options.deadline)continue
  stats.planned++
  let rows
  try{rows=await fetcher(p,{mode:'detail',ids:[code],timeoutMs:8000})}
  catch(error){
   if([401,403,418,429,451].includes(error.httpStatus)){
    s.pairCooldown??={};s.pairCooldown[num]=now+24*hour
   }
   continue
  }
  const q=reviewedOption(s,num,rows,now)
  if(q&&!options.pausedHosts.has(new URL(q.ep.url).hostname))candidates.push(q)
 }
 if(!stats.planned)return
 s.optionalFeatureAt=now
 if(!candidates.length)return stats
 const reports=await probe(candidates.map(q=>({url:q.ep.url,provider:String(q.num),samples:8})),options)
 if(reports.length!==candidates.length)throw Error('Incomplete optional cut check')
 const passed=[]
 for(const [i,q] of candidates.entries()){
  const r=reports[i],valid=usableOptional(r)
  stats.checked.push(summary(q.num,r,valid))
  if(valid)passed.push({q,r})
 }
 // Both directories point to the same segment sequence. Offer a single
 // choice while preserving both shorter routes and their ordering.
 passed.sort((a,b)=>a.r.ms-b.r.ms)
 for(const {q,r} of passed){
  if(options.pausedHosts.has(new URL(q.ep.url).hostname)||
     Object.values(s.items).some(es=>es.some(e=>e.lines.some(l=>l.url===q.ep.url))))continue
  const line=toLine(q.row,q.ep,q.num,r,now)
  line.label='149分钟版 · 疑似画面广告 · '+line.label
  for(const old of v.ep.lines)if(!old.label.includes('142分钟版'))old.label=old.label.replace(' · 疑似画面广告','')+
    ' · 142分钟版'+(old.label.includes('疑似画面广告')?' · 疑似画面广告':'')
  v.ep.lines=orderLines([...v.ep.lines,line])
  if(v.ep.lines.at(-1)!==line)throw Error('Optional cut must remain manual')
  s.timings[digest(line.url)]=r.duration
  summarize(v.f,[v.ep]);v.f.updated=now
  stats.added=1;stats.provider=q.num
  break
 }
 return stats
}
