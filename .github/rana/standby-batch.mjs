import {readFileSync} from 'node:fs'
import {sampledSeries} from './audio-editions.mjs'
import {digest,episodeEligible} from './rules.mjs'
import {mainPart,readyRoutes} from './coverage.mjs'

// A directory number is a lookup hint only. The seed entries were compared
// with normal search results, including the complete episode URL sequence.
const seeds=JSON.parse(readFileSync(new URL('./standby-entries.json',import.meta.url)))
const hour=3600000,valid=(id,code)=>typeof id==='string'&&/^[1-9]\d{4,9}$/.test(id)&&
 typeof code==='string'&&/^[1-9]\d{0,11}$/.test(code)
const fresh=(state,now)=>(Array.isArray(state.standbyEntries)?state.standbyEntries:[]).filter(t=>
 valid(t?.id,t?.code)&&Number.isSafeInteger(t.at)&&t.at>now-168*hour&&t.at<=now)
export function rememberStandbyEntries(state,tests,adopted,now){
 const found=new Map()
 for(const {q,r} of tests){
  if(q.num!==251||q.group!=='standby'||q.x?.localId||q.reviewedMovie||!r?.ok||
    !adopted.has(q.ep.url)||q.x?.id!==q.row?.subjectId||!valid(q.x?.id,q.row?.externalId))continue
  const id=q.x.id,code=q.row.externalId
  found.set(id+'|'+code,{id,code,at:now})
 }
 for(const {id,code,at} of fresh(state,now))if(!found.has(id+'|'+code))found.set(id+'|'+code,{id,code,at})
 if(found.size||state.standbyEntries)state.standbyEntries=[...found.values()].sort((a,b)=>b.at-a.at).slice(0,512)
}
export function batchEntries(state,now,ordinary,eligible,initial=seeds){
 const bySubject=new Map(),byCode=new Map(),films=new Map(),out=[]
 for(const f of state.catalog.films)films.set(f.doubanId,films.has(f.doubanId)?null:f)
 for(const [id,code] of [...Object.entries(initial),...fresh(state,now).map(t=>[t.id,t.code])]){
  if(!valid(id,code))continue
  bySubject.set(id,bySubject.has(id)&&bySubject.get(id)!==code?null:code)
  byCode.set(code,byCode.has(code)&&byCode.get(code)!==id?null:id)
 }
 for(const [id,code] of bySubject){
  const film=films.get(id)
  if(!code||byCode.get(code)!==id||!film||state.catalog.cinema?.retry?.[film.id]||!eligible(state,film,now))continue
  const topic='catalog-251-v1|'+id+'|'+code,stamp=state.pilotTopics?.[digest(topic)]
  if(Number.isSafeInteger(stamp)&&stamp>now-4*hour&&stamp<=now)continue
  const keys=state.items[film.id].filter(e=>mainPart(film,e,now)&&episodeEligible(film,e)&&readyRoutes(e,film).length===1).map(e=>e.key)
  if(keys.length)out.push({id,code,film,topic,keys,gap:keys.filter(k=>!ordinary.has(id+'|'+k)).length})
 }
 const rank=out.sort((a,b)=>Number(sampledSeries.has(b.id))-Number(sampledSeries.has(a.id))||
  b.gap-a.gap||b.keys.length-a.keys.length||a.id.localeCompare(b.id))
 const movies=rank.filter(t=>t.film.kind==='电影'),shows=rank.filter(t=>t.film.kind==='剧集')
 const chosen=[...movies.slice(0,4),...shows.slice(0,4),...movies.slice(4),...shows.slice(4)].slice(0,8)
 return chosen.length>=2?chosen:[]
}
export function uniqueEntry(t,rows){
 const matches=rows.filter(r=>r?.externalId===t.code)
 return matches.length===1&&matches[0].subjectId===t.id?matches[0]:null
}
