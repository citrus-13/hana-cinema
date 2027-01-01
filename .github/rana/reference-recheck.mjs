import {candidatePassed} from './alternatives.mjs'
import {readyRoutes,distinctOrigin} from './coverage.mjs'
import {checkPlayback,mediaOK,digest,onHold} from './rules.mjs'
import {compareIntervals} from './show-editions.mjs'

// A transient error on the existing edition can strand an otherwise
// usable candidate. Never retry a whole job, a denied request, or an
// unavailable origin. Only use time left after all first attempts.
export async function recoverReferences(references,eligible,state,elapsed,run,options){
 const {pausedHosts,deadline}=options
 const available=deadline-Date.now()-90000
 if(!(elapsed>=60000&&available>=22000))return
 const capacity=Math.min(8,Math.floor(available/22000))
 const healthy=new Set(references.filter(t=>t.reference&&t.l.provider==='8'&&
  checkPlayback(t.r,t.film.kind,state.timings[digest(t.l.url)])&&mediaOK(t.l.url,t.l.provider)).map(t=>new URL(t.l.url).hostname))
 const denied=new Set(references.filter(t=>['accessDenied','rateLimited','blockedRequest'].includes(t.r?.error)).map(t=>t.l.provider))
 if(!healthy.size||denied.has('8'))return
 const passed=new Map()
 for(const {q,r} of eligible){
  if(q?.group!=='pair'||!q.showEdition||q.x?.id!=='2360882'||!q.x.film?.id||
     r?.overlay!==false||!(r.frameChecks>=3)||!candidatePassed({q,r})||
     !mediaOK(q.ep.url,q.num)||onHold(q.ep.url)||pausedHosts.has(new URL(q.ep.url).hostname))continue
  passed.set(q.x.film.id+'|'+q.ep.key,q)
 }
 const selected=[],seen=new Set()
 for(const t of references){
  const {film,ep,l,r}=t
  const q=passed.get(film.id+'|'+ep.key)
  if(!q||!t.reference||film.doubanId!==q.x.id||!compareIntervals(q,l)||l.state!=='ok'||
     r?.ok!==false||r.error!=='hlsError'||!['segment-server','segment-transport'].includes(r.mediaStage)||
     !mediaOK(l.url,l.provider)||seen.has(l.url)||readyRoutes(ep,film)[0]!==l||
     !distinctOrigin(l,{provider:q.num,url:q.ep.url})||state.misses?.[digest(l.url)])continue
  const host=new URL(l.url).hostname
  if(!healthy.has(host)||pausedHosts.has(host))continue
  selected.push(t)
  seen.add(l.url)
  if(selected.length===capacity)break
 }
 if(!selected.length)return
 const reports=await run(selected.map(({l})=>({provider:l.provider,url:l.url})),{...options,parallel:1})
 if(reports.length!==selected.length)throw Error('Incomplete reference playback recheck')
 const accepted=[]
 for(const [i,t] of selected.entries()){
  const r=reports[i]
  if(!checkPlayback(r,t.film.kind,state.timings[digest(t.l.url)])||r.duration<(t.minimum||3600))continue
  accepted.push({...t,r})
 }
 // Reuse normal admission and timing checks. A failed repeat must not
 // contribute a second miss or change the current primary's health.
 return {reports,accepted}
}
