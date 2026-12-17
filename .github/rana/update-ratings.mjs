import {norm,premiereDate} from './rules.mjs'
import {readFileSync} from 'node:fs'
// Metadata hints from credited catalog matches. Only save confirmed ratings.
const candidates=JSON.parse(readFileSync(new URL('./rating-candidates.json',import.meta.url)))
// Rotate previously confirmed subject IDs outside the chart refresh. Use the same
// per-job request budget as new releases and keep old scores on unavailable data.
export async function refreshRatings(state,now,lookup,wait,limit=3){
 const eligible=state.catalog.films.filter(f=>(f.doubanId||candidates[f.id])&&!f.credit&&f.verified&&f.year)
   .filter(f=>!['movie','tv','top250','fresh','showing'].some(tab=>state.catalog.board[tab].some(x=>x.id===f.doubanId&&Number(x.rate)>0)))
   .sort((a,b)=>a.id.localeCompare(b.id))
 const start=Math.floor(now/10800000)*3%Math.max(1,eligible.length)
 let changed=0,attempted=0
 for(const f of [...eligible.slice(start),...eligible.slice(0,start)].slice(0,limit)){
  attempted++
  try{
   const target=f.doubanId||candidates[f.id]
   if(!f.doubanId&&state.catalog.films.some(other=>other.doubanId===target))continue
   const r=await lookup({...f,subjectId:target,episodes:f.episodeCount>1?[{},{}]:[{}]})
   if(r&&String(r.id)===target&&r.year===f.year&&norm(r.title)===norm(f.title)){
    const score=Number(r.rate)>0&&Number(r.rate)<=10&&f.rating!==r.rate
    const dated=f.kind==='剧集'&&premiereDate(r.premiere)&&f.premiere!==r.premiere
    if(score||dated){
     f.doubanId=target
     if(score)f.rating=r.rate
     if(dated)f.premiere=r.premiere
     changed++
    }
   }
  }catch{return {changed,attempted,paused:true}}
  await wait(1200)
 }
 return {changed,attempted}
}
