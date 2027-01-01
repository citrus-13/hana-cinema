import {checkPlayback,mediaOK,onHold,flagged,digest} from './rules.mjs'
import {compareLines} from './quality.mjs'
import {expectedRuntime,watchedMovie,inspectedFeature} from './backlog.mjs'
import {coverageIndex,distinctOrigin,mainPart,paidRelease} from './coverage.mjs'
import {excluded} from './selection.mjs'
import {overseas} from './series-priority.mjs'

const part=q=>q.x.id+'|'+q.ep.key
const adFreeHD=r=>r?.adSignals===0&&r.width>=1920&&r.height>=700
export function durationMatches(q,seconds){
 if(!expectedRuntime(q.x,seconds,q.ep.key))return false
 if(q.minutes===undefined)return true
 if(!Array.isArray(q.minutes)||!q.minutes.length||q.minutes.length>4||!Number.isFinite(seconds))return false
 return q.minutes.some(m=>{
  if(!Number.isInteger(m)||m>300||m<(q.x.tv?16:60))return false
  if(!q.x.tv)return Math.abs(m*60-seconds)<=Math.max(145,m*3)
  // Broadcast slots include commercial time. Do not rule out a double episode.
  return seconds>=Math.max(900,m*36)&&seconds<=Math.min(10800,m*135)
 })
}
export function candidatePassed({q,r}){
 if(!r?.ok||r.overlay===true||onHold(q.ep.url)||flagged(q.x,q.ep)||!durationMatches(q,r.duration))return false
 const seed=watchedMovie(q.x.id)
 if(seed&&(q.x.tv||q.x.year!==seed.year||q.row?.year!==seed.year||q.row.subjectId!==seed.id||
  q.row.title!==seed.title||q.row.kind!=='电影'||q.ep.key!=='1'||r.adSignals!==0||
  r.width<1920||r.height<(inspectedFeature(q)?728:1080)||r.overlay!==false||r.frameChecks!==8))return false
 if(inspectedFeature(q)&&Math.abs(r.duration-8977)>4)return false
 return checkPlayback(r,q.x.tv?'剧集':q.x.id==='39016966'?'短片':'电影')
}
// A failed first choice must not consume the entire visit. Only test another
// provider for the very same subject, year, kind and episode. Never invent URLs.
export function alternatives(state,tested,now,limit){
 if(!Number.isInteger(limit)||limit<=0)return []
 const classify=coverageIndex(state)
 const visited=new Set(tested.map(t=>t.q.ep.url))
 const targets=new Map()
 for(const t of tested){
  const k=part(t.q),entry=targets.get(k)||{q:t.q,providers:new Set(),sources:[],passed:0,hd:false}
  entry.providers.add(String(t.q.num))
  entry.sources.push({provider:t.q.num,url:t.q.ep.url})
  if(candidatePassed(t)){entry.passed++;entry.hd||=adFreeHD(t.r)}
  targets.set(k,entry)
 }
 const choices=[],selected=new Set()
 for(const q of state.queue){
  const k=part(q),target=targets.get(k)
  if(!target||target.providers.has(String(q.num))||visited.has(q.ep.url)||q.x.year!==target.q.x.year||
     q.x.tv!==target.q.x.tv||q.x.title!==target.q.x.title||q.row.kind!==target.q.row.kind||
     q.row.year!==q.x.year||q.row.subjectId&&q.row.subjectId!==q.x.id||
     !mediaOK(q.ep.url,q.num)||onHold(q.ep.url)||flagged(q.x,q.ep)||excluded(q.x)||excluded(q.row)||
     paidRelease(q.row)||!mainPart(q.row,q.ep,now)||(state.failedParts?.[digest(q.ep.url)]||0)>now-86400000)continue
  const {tier,featured,overlap}=classify(q)
  if(overlap||tier>=2||target.passed+tier>=2||!target.sources.every(s=>distinctOrigin(s,{provider:q.num,url:q.ep.url})))continue
  const urgent=tier===0&&!target.passed
  const weight=(urgent?100:target.hd?0:30)+(featured?12:overseas(q.row)?8:0)+(tier===0?5:0)
  choices.push({q,k,weight})
 }
 choices.sort((a,b)=>b.weight-a.weight||(b.q.score||0)-(a.q.score||0))
 const result=[]
 for(const {q,k} of choices){
  if(selected.has(k)||visited.has(q.ep.url))continue
  result.push(q);selected.add(k);visited.add(q.ep.url)
  if(result.length>=limit)break
 }
 return result
}
// Tested cleaner copies first, even if the first probe completed sooner.
// A questionable insert must never displace a clean version in this batch.
export function preferMeasured(tests){
 const groups=new Map()
 for(const t of tests){
  const k=part(t.q)
  if(!groups.has(k))groups.set(k,[])
  groups.get(k).push(t)
 }
 const result=[]
 for(const group of groups.values()){
  const ok=group.filter(candidatePassed)
  const clean=ok.some(t=>t.r.adSignals===0&&t.r.width>=1250&&t.r.height>=600)
  const rows=ok.filter(t=>!clean||!t.r.adSignals)
  rows.sort((a,b)=>compareLines({...a.r,state:'ok'},{...b.r,state:'ok'}))
  result.push(...rows)
 }
 return result
}
