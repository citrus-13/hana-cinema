import {readFileSync} from 'node:fs'
import {norm,digest} from './rules.mjs'
import {readyRoutes,paidRelease} from './coverage.mjs'
import {excluded} from './selection.mjs'

// A few historical cards lack a subject and use a translated season title.
// The original directory reidentified each exact primary URL, release and
// episode. The alternate had the same complete numbering and cast. Retain
// only the reviewed episode pairs. Do not assign subjects to those cards.
const key=(n,row,ep)=>digest(JSON.stringify([n,row.externalId,row.title,row.year,row.kind,row.subjectId||'',ep.key,ep.title,ep.url]))
const actors=s=>new Set(String(s||'').split(/[、,，/|;]/u).map(norm).filter(v=>v.length>1&&!['未知','其他','主演','不详','佚名'].includes(v)))
const hash=s=>/^[a-f0-9]{64}$/.test(s)
export function reviewedSeries(entries){
 const cards=new Map(),parts=new Map(),editions=new Set()
 for(const rec of entries){
  if(cards.has(rec.id)||!/^\w{20}$/.test(rec.id)||!/^\d{5,10}$/.test(rec.subject)||
   !/^\d{4}$/.test(rec.year)||!rec.area||!rec.title||norm(rec.term).length<2||rec.term.length>70||
   !Number.isInteger(rec.size)||rec.size<2||rec.size>200)throw Error('Invalid reviewed card')
  cards.set(rec.id,rec)
  for(const [part,primary,num,backup] of rec.parts){
   if(!/^[1-9]\d{0,2}$/.test(part)||Number(part)>rec.size||![8,12,15,22,25].includes(num)||
     !hash(primary)||!hash(backup)||parts.has(backup))throw Error('Invalid reviewed episode')
   parts.set(backup,{rec,primary,part,num})
   editions.add(num+'|'+rec.year)
  }
 }
 return {
  term(x){
   const rec=cards.get(x.localId)
   return x.tv&&rec&&rec.title===x.title&&rec.year===x.year?rec.term:''
  },
  binding(num,row,ep){
   if(row?.kind!=='剧集'||!ep||!editions.has(num+'|'+row.year))return
   return parts.get(key(num,row,ep))
  },
  same(binding,f,entry,row,ep,num){
   if(!binding||!f||!entry||!ep||row?.kind!=='剧集'||excluded(row)||paidRelease(row))return false
   const {rec,primary,part}=binding
   if(f.id!==rec.id||f.doubanId||f.kind!=='剧集'||f.title!==rec.title||f.year!==rec.year||row.year!==rec.year||
      f.area!==rec.area||row.area!==rec.area||entry.key!==part||ep.key!==part||num!==binding.num||
      row.subjectId&&row.subjectId!==rec.subject||parts.get(key(num,row,ep))!==binding)return false
   const rr=readyRoutes(entry,f),credits=actors(row.actors)
   return rr.length===1&&digest(rr[0].url)===primary&&[...actors(f.actors)].filter(a=>credits.has(a)).length>=4
  }
 }
}
export const localEditions=reviewedSeries(JSON.parse(readFileSync(new URL('./local-editions.json',import.meta.url))))
export const localTiming=(r,prior)=>Number.isFinite(prior)&&prior>=900&&Number.isFinite(r?.duration)&&
 r.duration>=900&&Math.abs(prior-r.duration)<=Math.max(45,prior*.05)&&Number.isInteger(r.frameChecks)&&r.frameChecks>=3
