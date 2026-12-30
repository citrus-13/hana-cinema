import {readyRoutes,distinctOrigin,mainPart,paidRelease,compareParts,overlapsPair} from './coverage.mjs'
import {providers,mediaOK,digest,onHold,flagged,fits,episodeEligible,norm} from './rules.mjs'
import {overseas} from './series-priority.mjs'
import {excluded} from './selection.mjs'

const ordinary=new Set(providers.map(p=>String(p.line)))
const id=(film,ep)=>(film.doubanId||'local-'+film.id)+'|'+ep.key
const part=q=>q.x.id+'|'+q.ep.key
const day=86400000
function available(state,film,ep,provider,url,now){
 if(!film||!ep||film.credit||!film.year||!(film.kind==='电影'||overseas(film))||
   excluded(film)||paidRelease(film)||state.catalog.cinema?.retry?.[film.id]||
   !episodeEligible(film,ep)||!mainPart(film,ep,now)||!ordinary.has(String(provider))||
   !mediaOK(url,provider)||onHold(url)||flagged(film,{url}))return false
 const key=digest(url)
 if((state.failedParts?.[key]||0)>now-day||(state.overlayHits?.[key]||0)>now-14*day||
    (state.probeRetry?.[key]||0)>now||state.misses?.[key])return false
 const current=readyRoutes(ep,film)
 return current.length===1&&distinctOrigin(current[0],{provider,url})
}

// Keep an independent, bounded window for exact episode matches. An ordinary
// search retains its full 550 slots including premieres, repairs and alternates.
export function extraMatches(state,pool,now,limit,occupied=[]){
 if(limit<=0)return []
 const films=new Map(),ambiguous=new Set()
 for(const f of state.catalog.films){
  if(!f.doubanId)continue
  if(films.has(f.doubanId))ambiguous.add(f.doubanId)
  films.set(f.doubanId,f)
 }
 const used=new Set(occupied),urls=new Set(),movies=[],groups=new Map()
 for(const q of pool){
  const k=part(q)
  if(used.has(k)||urls.has(q.ep.url)||ambiguous.has(q.x.id))continue
  const f=films.get(q.x.id)
  if(!f||q.x.localId||q.row.subjectId!==f.doubanId||q.row.year!==f.year||q.x.year!==f.year||
     q.row.kind!==f.kind||q.x.tv!==(f.kind==='剧集')||norm(q.x.title)!==norm(f.title)||
     !fits({...q.row,episodes:[q.ep]},q.x,q.x.tv)||excluded(q.row)||excluded(q.x)||paidRelease(q.row)||
     !mainPart(q.row,q.ep,now)||!/^([1-9]\d{0,2})$/.test(q.ep.key))continue
  const eps=state.items[f.id],ep=eps.find(e=>e.key===q.ep.key)
  if(!available(state,f,ep,q.num,q.ep.url,now)||overlapsPair(eps,q.ep)||
     ep.lines.some(l=>l.url===q.ep.url)||f.kind==='电影'&&eps.length!==1)continue
  used.add(k);urls.add(q.ep.url)
  if(f.kind==='电影'){movies.push(q);continue}
  if(!groups.has(q.x.id))groups.set(q.x.id,[])
  groups.get(q.x.id).push(q)
 }
 const ids=[...groups.keys()].sort()
 const start=Math.max(0,ids.findIndex(key=>key>(state.batchSeriesAfter||'')))
 const seasons=ids.slice(start).concat(ids.slice(0,start)).map(key=>groups.get(key).sort((a,b)=>compareParts(a.ep,b.ep)))
 // A same-season match beyond episode ten used to be lost before probing.
 // Interleave bounded runs so very long series cannot own the whole pass.
 const output=movies.splice(0,Math.ceil(limit/5))
 for(let i=0;output.length<limit&&seasons.some(g=>g.length>i);i+=12){
  for(const g of seasons){
   if(output.length===limit)break
   output.push(...g.slice(i,i+Math.min(12,limit-output.length)))
  }
 }
 return output.concat(movies.slice(0,limit-output.length))
}

export function additionalChecks(state,review,pending,now,limit){
 const claimed=new Set([...pending.map(part),...review.map(t=>id(t.film,t.ep))])
 const reviews=[],buckets=[]
 for(const film of state.catalog.films){
  if(!overseas(film)&&film.kind!=='电影')continue
  const rows=[]
  for(const ep of state.items[film.id]){
   if(claimed.has(id(film,ep)))continue
   const l=ep.lines.find(l=>l.state==='unknown'&&!(l.checkedAt>now-day)&&!flagged(film,l)&&available(state,film,ep,l.provider,l.url,now))
   if(l)rows.push({film,ep,l,backup:true,samples:film.kind==='电影'||ep.key==='1'?3:2})
  }
  if(rows.length)buckets.push(rows)
 }
 const reserve=Math.min(Math.floor(limit/4),60)
 for(let i=0;reviews.length<reserve&&buckets.some(b=>b.length>i);i++)for(const b of buckets){
  if(reviews.length===reserve)break
  if(!b[i])continue
  const t=b[i],k=id(t.film,t.ep)
  if(!claimed.has(k)){claimed.add(k);reviews.push(t)}
 }
 const candidates=extraMatches(state,[...(state.batchQueue||[]),...state.queue],now,limit-reviews.length,claimed)
 return {reviews,candidates}
}

export function saveBatch(state,tested,attempted){
 for(const {q,r} of tested){
  if(!r||r.error==='deferred')break
  if(q.x.tv)state.batchSeriesAfter=q.x.id
 }
 state.batchQueue=(state.batchQueue||[]).filter(q=>!attempted.has(q.ep.url))
}
