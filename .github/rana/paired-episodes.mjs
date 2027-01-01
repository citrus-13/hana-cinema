import {readFileSync} from 'node:fs'
import {candidatePassed} from './alternatives.mjs'
import {readyRoutes,distinctOrigin,mainPart,paidRelease} from './coverage.mjs'
import {acceptable,checkPlayback,mediaOK,digest,onHold,flagged,orderLines,summarize,toLine} from './rules.mjs'
import {compareIntervals,shows} from './show-editions.mjs'
import {excluded} from './selection.mjs'

// A partial HLS timeline never proves playback. When a single old server
// fails mid-stream, only two fresh, fully measured routes can rescue an
// episode here. The 170-part recut and the final episode are out of scope.
const registry=JSON.parse(readFileSync(new URL('./paired-episodes.json',import.meta.url)))
const id='72859d384e612db8b727',subject='2360882',hour=3600000
const keys=['107','130','134','135','141','142','145','148','149','155','158','163','164','166']
const hashes=new Set()
if(Object.keys(registry).join()!==keys.join())throw Error('Unexpected episode set')
for(const part of Object.values(registry)){
 if(!Array.isArray(part)||part.length!==5||![3,4].includes(part[4])||
    !Number.isInteger(part[3])||part[3]<1500||part[3]>2000)throw Error('Invalid reviewed episode')
 for(const h of part.slice(0,3)){
  if(!/^[a-f0-9]{64}$/.test(h)||hashes.has(h))throw Error('Ambiguous episode record')
  hashes.add(h)
 }
}
export function interruptedReference(r,line,expected,count){
 const a=r?.interruptedTimeline
 if(r?.ok!==false||r.error!=='hlsError'||!['segment-server','segment-transport'].includes(r.mediaStage)||
    !a||a.count!==count||r.adSignals!==count||line?.adSignals!==count||![3,4].includes(count)||
    ![a.seconds,a.duration,expected,r.duration].every(Number.isFinite)||expected<1500||expected>2000||
    a.duration<1500||a.duration>2160||Math.abs(a.seconds-count*17.64)>.2||
    (r.duration!==0&&Math.abs(r.duration-a.duration)>1))return false
 return a.duration>expected&&a.duration-expected<=110&&Math.abs(a.duration-a.seconds-expected)<=35
}
export function measuredPair(a,b,expected){
 const both=[a,b]
 return Number.isInteger(expected)&&expected>=1500&&expected<=2000&&
  both.every(r=>checkPlayback(r,'剧集')&&!r.error&&r.overlay===false&&r.frameChecks===3&&
    r.adSignals===0&&r.width>=640&&r.height>=360&&Math.abs(r.duration-expected)<=2)&&
  a.width===b.width&&a.height===b.height&&Math.abs(a.duration-b.duration)<=1
}
function active(s,pin,now){
 return !(s.overlayHits?.[pin]>now-336*hour||s.failedParts?.[pin]>now-24*hour||
    s.probeRetry?.[pin]>now||s.misses?.[pin])
}
function allowed(s,l,now,paused){
 if(!mediaOK(l.url,l.provider)||onHold(l.url)||!active(s,digest(l.url),now))return false
 const host=new URL(l.url).hostname
 return !paused.has(host)&&!(s.mediaCooldown?.[host]>now||s.pairCooldown?.[l.provider]>now)
}
function selection(s,t,pool,now,paused){
 const {film:f,ep:e,l,r}=t,b=registry[e?.key]
 if(!b||!t.reference||f?.id!==id||f.doubanId!==subject||f.kind!=='剧集'||f.credit||
    f.episodeCount!==167||s.items[id]?.length!==167||s.items[id][Number(e.key)-1]!==e||
    e.title!=='第'+e.key+'集'||e.lines?.length!==1||e.lines[0]!==l||l.provider!=='8'||
    l.state!=='ok'||digest(l.url)!==b[0]||excluded(f)||paidRelease(f)||!mainPart(f,e,now)||
    !interruptedReference(r,l,b[3],b[4])||!allowed(s,l,now,paused)||readyRoutes(e,f)[0]!==l)return
 const orig=s.timings[b[0]]
 if(orig!==undefined&&(!Number.isFinite(orig)||Math.abs(orig-r.interruptedTimeline.duration)>2))return
 const choices=[]
 for(const [index,num] of [22,23].entries()){
  const matches=pool.filter(q=>q.num===num&&q.x?.id===subject&&q.ep?.key===e.key)
  if(matches.length!==1)return
  const q=matches[0],{x,row,ep}=q
  if(!compareIntervals(q,l)||x.film?.id!==id||x.year!==f.year||x.title!==f.title||!x.tv||
     !Number.isSafeInteger(q.at)||q.at>now||now-q.at>36*hour||q.localEdition||q.episodeCut||row.audioEdition||
     excluded(row)||paidRelease(row)||!mainPart(row,ep,now)||!acceptable({...row,episodes:[ep]},num)||
     digest(ep.url)!==b[1+index]||!allowed(s,{url:ep.url,provider:num},now,paused)||
     !shows.whole(f,num,{...row,episodes:[ep]},now,true)||!shows.agrees(f,e,num,row,ep)||flagged(f,ep))return
  choices.push(q)
 }
 if(!distinctOrigin(...choices.map(q=>({url:q.ep.url,provider:q.num}))))return
 return {choices,seconds:b[3]}
}
export async function recoverPaired(s,references,pool,tested,adopted,now,run,options){
 const capacity=Math.min(8,Math.floor((options.deadline-Date.now()-95000)/22000))
 if(!(capacity>0)||!references.some(t=>t.r?.interruptedTimeline&&t.film?.id===id))return
 const cards=s.catalog.films.filter(f=>f.id===id||f.doubanId===subject)
 if(cards.length!==1||cards[0].id!==id||cards[0].doubanId!==subject)return
 const used=new Set(Object.values(s.items).flatMap(es=>es.flatMap(e=>e.lines.map(l=>l.url))))
 const seen=new Set(),pending=[],groups=[]
 const records=new Map(tested.map(t=>[t.q.ep.url,t]))
 const ok=t=>t&&candidatePassed(t)&&measuredPair(t.r,t.r,registry[t.q.ep.key]?.[3])
 for(const t of references){
  if(t.film!==cards[0]||seen.has(t.ep.key))continue
  const group=selection(s,t,pool,now,options.pausedHosts)
  if(!group||group.choices.some(q=>used.has(q.ep.url)))continue
  const done=group.choices.map(q=>records.get(q.ep.url)).filter(Boolean)
  if(!done.length||!done.every(ok))continue
  const missing=group.choices.find(q=>!records.has(q.ep.url))
  if(missing&&pending.length>=capacity)continue
  seen.add(t.ep.key);groups.push({t,...group})
  if(missing)pending.push(missing)
 }
 if(!groups.length)return
 const reports=pending.length?await run(pending.map(q=>({provider:String(q.num),url:q.ep.url,samples:3})),options):[]
 if(reports.length!==pending.length)throw Error('Incomplete second route check')
 const extras=[]
 for(const [i,r] of reports.entries()){
  if(r.error==='deferred')continue
  const item={q:pending[i],r}
  records.set(item.q.ep.url,item);extras.push(item)
 }
 const stats={episodes:groups.length,tested:extras.length,added:0}
 for(const {t,choices,seconds} of groups){
  if(!selection(s,t,pool,now,options.pausedHosts))continue
  const pair=choices.map(q=>records.get(q.ep.url))
  if(!pair.every(ok)||!measuredPair(pair[0].r,pair[1].r,seconds)||
     pair.some(({r})=>!interruptedReference(t.r,t.l,r.duration,t.l.adSignals)))continue
  const fresh=choices.map((q,i)=>toLine(q.row,q.ep,q.num,pair[i].r,now))
  const lines=orderLines([...fresh,t.l])
  if(lines.length!==3||lines[2]!==t.l||readyRoutes({lines},t.film).length!==2)continue
  t.ep.lines=lines
  for(const [i,l] of fresh.entries()){
   s.timings[digest(l.url)]=pair[i].r.duration
   adopted.add(l.url)
  }
  stats.added+=2
 }
 if(stats.added)summarize(cards[0],s.items[id])
 return {extras,stats}
}
