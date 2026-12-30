import {readyRoutes} from './coverage.mjs'
import {overseas} from './series-priority.mjs'
import {candidatePassed} from './alternatives.mjs'

// Capture only the episodes that needed a second line at the beginning
// of this pass. A retry or a third line is not a second recovered title.
export function singleReport(state){
 const slots=new Map(),initial=new Map()
 for(const f of state.catalog.films){
  if(f.kind!=='电影'&&!overseas(f))continue
  for(const ep of state.items[f.id]){
   const lines=readyRoutes(ep,f)
   if(lines.length!==1)continue
   const group=f.kind==='电影'?'movies':'overseas'
   const provider=String(lines[0].provider)
   const site=/^\d{1,5}$/.test(provider)?provider:'other'
   const key=f.id+'|'+ep.key
   initial.set(key,{group,site})
  }
 }
 function touch(q,level){
  const key=q.x?.film?.id+'|'+q.ep?.key
  if(initial.has(key)&&level>(slots.get(key)||0))slots.set(key,level)
 }
 return function report(pool,pilot,tests,adopted){
  for(const q of pool)touch(q,1)
  for(const q of pilot)touch(q,1)
  for(const t of tests){
   if(t.r?.error==='deferred')continue
   touch(t.q,adopted.has(t.q.ep.url)?4:candidatePassed(t)?3:2)
  }
  const totals={movies:{},overseas:{}}
  for(const [key,{group,site}] of initial){
   const counts=totals[group][site]??={single:0,matched:0,tested:0,passed:0,added:0}
   const stage=slots.get(key)||0
   counts.single++
   if(stage>=1)counts.matched++
   if(stage>=2)counts.tested++
   if(stage>=3)counts.passed++
   if(stage===4)counts.added++
  }
  return totals
 }
}
