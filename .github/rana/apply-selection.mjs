import {catalogExclusions,excluded} from './selection.mjs'
import {charts,episodeEligible} from './rules.mjs'
export function applySelection(state){
 const {films,board}=state.catalog
 const top=new Set(board.top250.map(x=>x.film?.id).filter(Boolean))
 const blocked=catalogExclusions(films,top)
 for(const f of films)if(!blocked.has(f.id)&&!episodeEligible(f,{title:'正片'}))blocked.set(f.id,'版本资料冲突')
 for(const id of blocked.keys())delete state.items[id]
 state.catalog.films=films.filter(f=>!blocked.has(f.id))
 // Keep only a slot for each hidden rank so a chart refresh can later restore a newly qualifying film.
 for(const tab of charts)board[tab]=board[tab].map(x=>{
  if(excluded(x)||blocked.has(x.film?.id))return {id:x.id,rank:x.rank,title:'[未收录]',year:'',cover:'',rate:''}
  return x
 })
 if(state.queue)state.queue=state.queue.filter(q=>!excluded(q.x)&&!excluded(q.row)&&!blocked.has(q.x?.localId))
 return blocked
}
