import {readFileSync} from 'node:fs'
import {norm,episodeEligible} from './rules.mjs'
import {readyRoutes,mainPart} from './coverage.mjs'

// A directory number is a lookup hint, never a playable line. Only use
// providers whose ordinary public detail API returned the exact requested
// rows (including episode URLs) on a multi-title comparison.
const catalog=JSON.parse(readFileSync(new URL('./catalog-entries.json',import.meta.url)))
const supported=[22,23,25,8,15,12,13],hour=3600000
const valid=(n,e,s)=>supported.includes(n)&&typeof e==='string'&&/^[1-9]\d{0,11}$/.test(e)&&
 typeof s==='string'&&/^[1-9]\d{4,9}$/.test(s)
const match=(f,row)=>row?.subjectId===f.doubanId&&row.kind===f.kind&&row.year===f.year&&
 typeof row.title==='string'&&row.title.length<=90&&norm(row.title)===norm(f.title)
export function catalogBatches(s,idx,now,sites,terms,found,termOf,skip){
 const metrics={requests:0,ids:0,matched:0,parts:0,saved:0,unexpected:0,errors:0}
 const active=new Set(sites.map(p=>p.line)),scheduled=new Set(terms),records=new Map()
 const grouped=new Map(),claimed=new Set(),occupied=new Set()
 const present=new Set([...found.values()].map(q=>q.x.id+'|'+q.ep.key))
 for(const f of idx.ready.values()){
  const term=termOf(f)
  grouped.set(term,(grouped.get(term)||0)+1)
 }
 function film(subject){
  const f=idx.byId.get(subject)
  if(f&&f.doubanId===subject&&idx.ready.get(f.id)===f&&!skip(f))return f
 }
 for(const [num,entry,subject] of catalog){
  if(valid(num,entry,subject)&&film(subject))records.set(num+'|'+subject,{num,entry,subject,at:0,used:0})
 }
 const fresh=t=>Number.isSafeInteger(t)&&t>now-7*24*hour&&t<=now
 for(const x of Array.isArray(s.catalogEntries)?s.catalogEntries.slice(0,2400):[]){
  if(!Array.isArray(x)||x.length!==5)continue
  const [num,entry,subject,at,used]=x
  if(!valid(num,entry,subject)||!film(subject)||!fresh(at)&&!fresh(used))continue
  records.set(num+'|'+subject,{num,entry,subject,at:fresh(at)?at:0,used:fresh(used)?used:0})
 }
 const plans=new Map()
 if(terms.length<96){
  for(const num of supported){
   if(!active.has(num))continue
   const candidates=[],duplicates=new Set(),ids=new Set()
   for(const v of records.values()){
    if(v.num!==num||v.used>now-6*hour)continue
    if(ids.has(v.entry))duplicates.add(v.entry)
    ids.add(v.entry)
    const f=film(v.subject)
    if(!f)continue
    const term=termOf(f),requested=scheduled.has(term)
    if(requested&&(grouped.get(term)!==1||term!==f.title))continue
    const needed=[],unseen=[]
    for(const ep of s.items[f.id]){
     const lines=readyRoutes(ep,f)
     if(lines.length!==1||lines[0].provider===String(num)||!mainPart(f,ep,now)||!episodeEligible(f,ep))continue
     needed.push(ep.key)
     if(!present.has(v.subject+'|'+ep.key))unseen.push(ep.key)
    }
    if(!unseen.length)continue
    candidates.push({v,f,term,requested,needed,count:unseen.length})
   }
   const ranked=candidates.filter(t=>!duplicates.has(t.v.entry)).sort((a,b)=>
    Number(claimed.has(a.v.subject))-Number(claimed.has(b.v.subject))||
    Number(b.requested)-Number(a.requested)||b.count-a.count||a.v.subject.localeCompare(b.v.subject))
   const chosen=ranked.slice(0,8)
   // Do not turn a single small lookup into an extra network request.
   if(chosen.length<2)continue
   for(const t of chosen)claimed.add(t.v.subject)
   const byEntry=new Map(chosen.map(t=>[t.v.entry,t]))
   plans.set(num,{
    ids:chosen.map(t=>t.v.entry),
    begin(){
     metrics.requests++;metrics.ids+=chosen.length
     for(const t of chosen)t.v.used=now
    },
    read(rows,offer){
     const seen=new Set(),ambiguous=new Set()
     for(const row of rows){
      if(seen.has(row?.externalId))ambiguous.add(row?.externalId)
      seen.add(row?.externalId)
     }
     for(const row of rows){
      const k=row?.externalId,t=byEntry.get(k)
      if(!t||ambiguous.has(k)||!match(t.f,row)){metrics.unexpected++;continue}
      const parts=offer(row)
      if(!parts.length||parts.some(q=>q.x.id!==t.v.subject||q.num!==num))continue
      metrics.matched++
      metrics.parts+=parts.length
      // Only a complete, unambiguous single-title response can replace
      // a name query. All other terms stay in the original fair rotation.
      if(t.requested&&t.needed.every(key=>parts.some(q=>q.ep.key===key))){
       occupied.add(num+'|'+t.term)
       metrics.saved++
      }
     }
    },
    covered(term){return occupied.has(num+'|'+term)}
   })
  }
 }
 return {
  plans,metrics,
  learn(num,row,parts){
   if(!parts.length||!valid(num,row.externalId,row.subjectId))return
   const f=film(row.subjectId)
   if(!f||!match(f,row)||parts.some(q=>q.x.id!==row.subjectId||q.num!==num||q.localEdition||q.showEdition))return
   const key=num+'|'+row.subjectId,old=records.get(key)
   if(old&&old.entry!==row.externalId&&old.at===now)return
   records.set(key,{num,subject:row.subjectId,entry:row.externalId,at:now,used:old?.used||0})
  },
  save(){
   // Retain five public numbers and dates per verified lookup. No URLs,
   // response bodies or search terms are persisted by this index.
   s.catalogEntries=[...records.values()].filter(v=>v.at||v.used)
    .sort((a,b)=>Math.max(b.at,b.used)-Math.max(a.at,a.used)||a.num-b.num||a.subject.localeCompare(b.subject))
    .slice(0,2400).map(v=>[v.num,v.entry,v.subject,v.at,v.used])
  }
 }
}
