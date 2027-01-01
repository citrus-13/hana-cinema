import {readFileSync} from 'node:fs'
import {digest,norm,onHold,quietHD,reviewedFallback} from './rules.mjs'
import {excluded} from './selection.mjs'
import {playable,mainPart,paidRelease,coveredParts,readyRoutes} from './coverage.mjs'
import {overseas} from './series-priority.mjs'
import {identifySeason} from './season-backfill.mjs'
import {televisionCut} from './show-editions.mjs'

// Verified subject metadata only. Every visit must obtain fresh source rows.
const seeds=JSON.parse(readFileSync(new URL('./backlog.json',import.meta.url)))
// A reviewed, temporary edition can be playable while still needing an upgrade.
const movies=new Map(seeds.filter(x=>!x.tv&&x.preferHD&&x.queries?.length).map(x=>[x.id,x]))
export const watchedMovie=id=>movies.get(id)
// Disney lists 150 minutes. Two catalog entries changed from 142:16 to
// 149:37. The XML entry carries no subject field. Bind the reviewed row to
// its exact credits, directory, full metadata and single playlist. Never
// assign future rows by title alone, and never override a conflicting ID.
const longerMovie='36011202'
export function featureRow(row,num,subjects){
 if(num!==22||row.subjectId||!subjects.has(longerMovie)||row.externalId!=='202822'||row.episodes?.length!==1)return row
 const r=row,e=r.episodes[0]
 if(!e||digest(JSON.stringify([num,r.externalId,r.subjectId||'',r.kind,r.title,r.year,r.area,r.audio,r.genres,r.director,r.actors,e.key,e.title,e.url]))!==
  '431da4dc4cddcdec96c404482a4a62d1677d09dfb9319d4412fd1d8fd44885c3')return row
 return {...r,subjectId:longerMovie}
}
// Allow only these two exact playlists to improve the shorter edition
// without interrupting the separate search for a full 1080p or 4K encode.
const longerCuts=new Map([
 [22,'c749c2aeb4da3bc627f7240c298cd8c3887c536c9b89046da0c1a4bec31055ed'],
 [23,'64f9bee8e8ec004c43138e29fada326c9636fbe21b87638e1fba541f4fcb1c36']
])
export const inspectedFeature=q=>q.x.id===longerMovie&&q.x.year==='2026'&&q.x.tv===false&&
 q.row?.subjectId===longerMovie&&q.row.title==='复仇者联盟5'&&q.row.kind==='电影'&&q.row.year==='2026'&&
 q.ep.key==='1'&&q.ep.title==='正片'&&!!q.ep.url&&longerCuts.get(q.num)===digest(q.ep.url)
export function movieEdition(row,x){
 const seed=watchedMovie(x.id)
 if(!seed)return row
 if(x.tv||x.year!==seed.year||row.year!==seed.year||row.subjectId!==seed.id||
    !['电影','动漫'].includes(row.kind)||row.episodes?.length!==1||
    ![seed.title,...seed.aliases].some(t=>norm(t)===norm(row.title)))return
 return {...row,title:seed.title,kind:'电影',episodes:[{...row.episodes[0],key:'1'}]}
}
const countOK=n=>Number.isInteger(n)&&n>0&&n<=400
const runtimes=new Map(seeds.filter(x=>x.minutes||x.partMinutes).map(x=>[x.id,x]))
// Bound checks to curated subject IDs. Network success alone can describe
// trailers, clips and truncated encodes. Allow long premieres and finales.
export function expectedRuntime(x,seconds,key){
 // The same subject is sometimes attached to the live-action remake.
 // Accept known theatrical/reissue lengths only: BBFC and Disney 1994,
 // Festival de Cannes 2016 and the longer Curzon home-video cut.
 if(x.id==='2264570'||x.id==='1476254')return x.tv===true&&x.year===(x.id==='2264570'?'2004':'1984')&&televisionCut(x.id,key,seconds)
 if(x.id===longerMovie)return x.tv===false&&x.year==='2026'&&key==='1'&&Number.isFinite(seconds)&&Math.abs(seconds-9000)<=120
 if(x.id==='1301753')return !x.tv&&x.year==='1994'&&[88,94].some(m=>Math.abs(seconds-m*60)<=180)
 if(x.id==='25977027')return !x.tv&&x.year==='2016'&&[145,168].some(m=>Math.abs(seconds-m*60)<=240)
 const ref=runtimes.get(x.id)
 if(!ref||ref.year!==x.year||ref.tv!==x.tv)return true
 if(!Number.isFinite(seconds)||seconds<=0)return false
 // For known complete seasons, compare the numbered episode with its
 // reference cut. This also protects extended finales after a cache reset.
 if(ref.tv&&ref.partMinutes){
  if(!/^[1-9]\d{0,2}$/.test(key))return false
  const minutes=ref.partMinutes[Number(key)-1]
  return Number.isInteger(minutes)&&Math.abs(seconds-minutes*60)<=Math.max(180,minutes*5)
 }
 if(ref.tv)return seconds>=Math.max(900,ref.minutes*36)
 return [ref.minutes,...(ref.otherMinutes||[])].some(n=>Math.abs(n*60-seconds)<=Math.max(180,n*3.3))
}
export function rememberCount(state,x){
 if(!x?.tv||!/^\d{5,10}$/.test(x.id)||!countOK(x.total))return
 state.episodeTotals??={}
 state.episodeTotals[x.id]=x.total
}
function rotate(state,cursor,list,n){
 const index=list.findIndex(t=>t.id===state[cursor])
 const batch=list.slice(index+1).concat(list.slice(0,index+1)).filter(t=>!t.done).slice(0,n)
 if(batch.length)state[cursor]=batch.at(-1).id
 return batch
}
export {coveredParts}
export function backlog(state,now,large){
 const library=new Map(state.catalog.films.filter(f=>f.doubanId).map(f=>[f.doubanId,f]))
 const targets=new Map(seeds.map(x=>[x.id,x]))
 for(const [id,f] of library){
  if(!targets.has(id)&&overseas(f)&&countOK(state.episodeTotals?.[id]))
   targets.set(id,{id,title:f.title,year:f.year,rate:f.rating,tv:true})
 }
 const shows=[],films=[],upgrades=[],editions=[]
 for(const x of targets.values()){
  const f=library.get(x.id)
  if(x.existingOnly&&!f||excluded(x)||excluded(f)||paidRelease(x)||Number(x.year)>new Date(now).getUTCFullYear()
    ||x.premiere&&Date.parse(x.premiere)>now||f&&(x.year!==f.year||norm(f.title)!==norm(x.title)))continue
  const eps=f?state.items[f.id]:[]
  const parts=eps.filter(e=>mainPart(f,e,now))
  const keys=new Set(parts.filter(e=>playable(e)||x.preferHD&&e.lines.some(l=>reviewedFallback(f,e,l))).flatMap(coveredParts))
  const total=x.id==='2264570'?37:state.episodeTotals?.[x.id]||x.total
  const done=x.tv?countOK(total)&&Array.from({length:total},(_,i)=>String(i+1)).every(k=>keys.has(k)):keys.size>0
  const target={...x,total,keys,done,...(f?{film:{id:f.id}}:{})}
  if(x.tv&&f?.actors&&!target.cast)target.cast=f.actors.split(/[,，/、|]/u)
  if(x.tv&&x.preferHD&&f&&done){
   const ready=new Set(parts.filter(e=>e.lines.some(l=>quietHD(f,l)&&!onHold(l.url))).flatMap(coveredParts))
   const complete=Array.from({length:total},(_,i)=>String(i+1)).every(k=>ready.has(k))
   upgrades.push({...target,keys:ready,done:complete})
  }
  if(f&&watchedMovie(x.id)&&!parts.some(e=>e.lines.some(l=>quietHD(f,l)&&!onHold(l.url))))
   editions.push(target)
  if(x.tv)shows.push(target)
  else films.push(target)
 }
 // Finish nearly complete seasons independently from the main rotation.
 // A single query also covers every known missing season of the same name.
 const near=shows.filter(x=>x.film&&x.keys.size&&!x.done&&countOK(x.total)&&x.total-x.keys.size<=3)
 // Do not let short, nearly complete seasons consume every continuation.
 // Reuse one of the existing eight large-run searches for a proven older
 // foreign season. Only the exact subject and numbered gaps are eligible.
 const long=large?shows.filter(x=>{
  const f=library.get(x.id)
  if(!f||!overseas(f)||!countOK(x.total)||x.done||x.total-x.keys.size<6||
     !/^\d{4}$/.test(f.year)||Number(f.year)>=new Date(now).getUTCFullYear())return false
  return state.items[f.id].filter(e=>/^[1-9]\d{0,2}$/.test(e.key)&&Number(e.key)<=x.total&&
   x.keys.has(e.key)&&readyRoutes(e,f).length>=1).length>=5
 }):[]
 const focus=rotate(state,'longSeriesAfter',long,1)
 if(focus.length)focus[0].resumeSeason=true
 const selected=[...focus,...rotate(state,'tvBacklogAfter',shows,large?8-focus.length:4),
                 ...rotate(state,'filmBacklogAfter',films,large?8:3),
                 ...rotate(state,'finishAfter',near,large?4:2)]
 const term=x=>x.query||x.title.replace(/\s*第\s*[零〇一二两三四五六七八九十\d]+\s*季$/u,'').trim()||x.title
 const queries=new Map(selected.map(x=>[term(x),new Map()]))
 for(const x of [...shows,...films]){
  if(!x.done)queries.get(term(x))?.set(x.id,x)
 }
 // Leave the missing-episode rotation intact. In larger batches, revisit at
 // most one complete season and skip the parts that already pass the HD check.
 if(large){
  for(const x of rotate(state,'qualityAfter',upgrades,1)){
   const query=term(x)
   if(!queries.has(query))queries.set(query,new Map())
   queries.get(query).set(x.id,x)
  }
 }
 // Rotate translated searches independently so a temporary line never closes the search.
 for(const x of editions){
  // A repeated preferred spelling needs a position, not a string cursor.
  const rank=Number.isSafeInteger(state.featureQueryIndex)&&state.featureQueryIndex>=0?state.featureQueryIndex:0
  const i=x.id===longerMovie?rank%x.queries.length:(x.queries.indexOf(state.movieQualityAfter)+1)%x.queries.length
  const query=x.queries[i]
  if(x.id===longerMovie)state.featureQueryIndex=(i+1)%x.queries.length
  else if(x.queries.length>1)state.movieQualityAfter=query
  if(!queries.has(query))queries.set(query,new Map())
  queries.get(query).set(x.id,x)
 }
 const count=[...queries.values()].reduce((n,m)=>n+m.size,0)
 return {queries,pendingTV:shows.filter(x=>!x.done).length,pendingMovies:films.filter(x=>!x.done).length,selected:count}

}

export function twoCredits(row,x){
 if(!Array.isArray(x.cast))return false
 const names=new Set(String(row.actors||'').split(/[,，/、|]/u).map(norm))
 const shared=new Set(x.cast.map(norm).filter(n=>n.length>=2&&!/^(未知|不详|暂无|佚名|演员)$/.test(n)&&names.has(n)))
 return shared.size>=2
}

// A feed can omit "第一季" on the original release. Require the complete
// season, an exact subject and year, and at least two matching cast credits.
function originalSeason(row,x,season){
 if(season?.number!==1||norm(row.title)!==season.key||!countOK(x.total)||x.total<2||
   row.episodes.length!==x.total||!Array.isArray(x.cast))return false
 const parts=new Set(row.episodes.map(e=>e.key))
 return twoCredits(row,x)&&Array.from({length:x.total},(_,i)=>String(i+1)).every(k=>parts.has(k))
}
export function numberedEpisode(ep,total){
 if(!/^[1-9]\d{0,2}$/.test(ep.key))return false
 const name=String(ep.title||'').normalize('NFKC').replace(/\s/g,'')
 if(/^(?:第)?\d+(?:集|话)?[-+至~—](?:第)?\d+/.test(name))return false
 const label=name.match(/^第?0*(\d+)(?:集|话|期)?(已完结|完结|大结局)?(?:[:：].*)?$/)
 if(label&&Number(label[1])!==Number(ep.key))return false
 if(label?.[2]&&(!countOK(total)||Number(ep.key)!==total))return false
 return !countOK(total)||Number(ep.key)<=total
}
export function missingRow(row,x){
 if(!x||!row.subjectId||row.subjectId!==x.id||row.year!==x.year)return
 if(!x.tv){
  if(!['电影','动漫'].includes(row.kind)||row.episodes.length!==1)return
  return x.alias&&norm(row.title)===norm(x.alias)?{...row,title:x.title}:row
 }
 if(row.kind!=='剧集')return
 if(x.id==='2264570'&&(x.year!=='2004'||row.area!=='日本'||row.title!==x.title||!twoCredits(row,x)||
    ![37,38].includes(row.episodes.length)||row.episodes.some((e,i)=>e.key!==String(i+1)||!numberedEpisode(e,row.episodes.length))))return
 const a=identifySeason(row.title),b=identifySeason(x.title)
 // A catalog may append first season to an unsuffixed official title.
 // Accept only a named edition with matching actors and every numbered part.
 if(x.preferHD&&x.alias&&!b&&a){
  if(norm(row.title)!==norm(x.alias)||a.number!==1||a.key!==norm(x.title))return
  if(!countOK(x.total)||row.episodes.length!==x.total||!twoCredits(row,x))return
  const numbers=new Set(row.episodes.filter(e=>numberedEpisode(e,x.total)).map(e=>e.key))
  if(numbers.size!==x.total)return
  row={...row,title:x.title}
 }
 const original=!a&&originalSeason(row,x,b)
 if(b&&!original&&(a?.number!==b.number||a.key!==b.key))return
 const episodes=row.episodes.filter(e=>numberedEpisode(e,x.total)&&!x.keys.has(e.key))
 return episodes.length?{...row,...(original?{title:x.title}:{}),episodes}:null
}
