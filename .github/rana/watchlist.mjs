import {norm,poster,premiereDate,fits} from './rules.mjs'
import {excluded} from './selection.mjs'
import {paidRelease} from './coverage.mjs'
import {overseas} from './series-priority.mjs'
import {identifySeason} from './season-backfill.mjs'
import {missingRow,twoCredits} from './backlog.mjs'

// This list lives in the maintenance cache only. It never contains feed URLs,
// playback results, or the feature lists embedded in the public HTML.
const day=86400000, maxEntries=520, maxAge=28*day
const movieTags=['最新','热门'], dramaTags=['美剧','英剧','韩剧','日剧']
const validId=s=>typeof s==='string'&&/^[1-9]\d{4,9}$/.test(s)
const clean=s=>typeof s==='string'&&s.length<=90&&norm(s).length>0&&!/[\x00-\x1f<>]|https?:|@|www\.|演唱会|音乐会|原声带|电影解说|广告剪辑|成人片|情色|里番|抢先版|竖屏|预告片|剧场录播|纯享版/i.test(s)
const scored=s=>(typeof s==='string'||typeof s==='number')&&Number(s)>=5&&Number(s)<=10
const safeInt=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max?n:0
const indexed=(v,k)=>Array.isArray(v?.[k])?v[k]:[]
const titleKey=x=>norm(x.title)+'|'+x.year
function seed(raw,now){
 if(!raw||!validId(raw.id)||!clean(raw.title)||!scored(raw.rate)||typeof raw.tv!=='boolean'||excluded(raw)||paidRelease(raw))return
 const seen=safeInt(raw.seen,now),checked=safeInt(raw.checked,now)
 if(seen<now-maxAge||raw.year&&!/^(19|20)\d{2}$/.test(raw.year))return
 return {id:raw.id,title:raw.title.trim(),year:raw.year?String(raw.year):'',rate:Number(raw.rate).toFixed(1),tv:raw.tv,
  rank:safeInt(raw.rank,500)||500,seen,checked,carry:raw.carry===true}
}
function bounded(records){
 const order=(a,b)=>Number(b.carry)-Number(a.carry)||b.seen-a.seen||a.rank-b.rank
 const sort=[...records].sort(order)
 return [false,true].flatMap(tv=>sort.filter(s=>s.tv===tv).slice(0,maxEntries/2))
}
export function readWatchlist(raw,now){
 const list=indexed(raw,'entries').slice(0,maxEntries).map(s=>seed(s,now)).filter(Boolean)
 return {round:safeInt(raw?.round,10000000),entries:bounded(new Map(list.map(t=>[t.id,t])).values())}
}
// A site release invalidates the previous draft. Recover just subject names,
// then require fresh independent subject, source, runtime and playback checks.
export function recoverWatchlist(previous,base,now){
 const watch=readWatchlist(previous?.watchlist,now)
 const known=new Set(indexed(base?.catalog,'films').map(f=>f.doubanId))
 const list=new Map(watch.entries.filter(t=>!known.has(t.id)).map(t=>[t.id,t]))
 for(const f of indexed(previous?.catalog,'films').slice(0,200)){
  if(!f||known.has(f.doubanId)||!f.verified||!['电影','剧集'].includes(f.kind)||f.kind==='剧集'&&!overseas(f))continue
  const t=seed({id:f.doubanId,title:f.title,year:f.year,rate:f.rating,tv:f.kind==='剧集',seen:now,carry:true},now)
  if(t)list.set(t.id,t)
 }
 return {...watch,entries:bounded(list.values())}
}
export function pagesFor(round){
 return [movieTags,dramaTags].map((tags,k)=>{
  const page=1+Math.floor(round/tags.length)%4
  const type=k?'tv':'movie',tag=tags[round%tags.length],start=page*50
  const query=new URLSearchParams({type,tag,sort:'recommend',page_limit:'50',page_start:String(start)})
  return {tv:!!k,tag,start,url:'https://movie.douban.com/j/search_subjects?'+query}
 })
}
function pageSubjects(doc,page,now){
 if(!doc||doc.error||doc.code&&doc.code!==0||!Array.isArray(doc.subjects)||doc.subjects.length>50)throw Error('unavailable ranking page')
 const result=[]
 for(const [i,t] of doc.subjects.entries()){
  if(!t||!validId(t.id)||t.url!=='https://movie.douban.com/subject/'+t.id+'/')continue
  const x=seed({id:t.id,title:t.title,year:t.year,rate:t.rate,rank:page.start+i+1,tv:page.tv,seen:now},now)
  if(x)result.push(x)
 }
 if(doc.subjects.length&&!result.length)throw Error('unusable ranking page')
 return result
}
function names(values){
 return [...new Set(values.map(t=>typeof t==='string'?t:t?.name).filter(clean))].slice(0,12)
}
export function checkedSubject(seed,doc,now){
 if(!seed||!validId(seed.id)||!scored(seed.rate)||!doc||String(doc.id)!==seed.id||doc.type!==(seed.tv?'tv':'movie')||doc.is_released!==true||
    !clean(doc.title)||norm(seed.title)!==norm(doc.title)||!scored(doc.rating?.value)||doc.rating.max!=null&&doc.rating.max!==10)return
 const year=String(doc.year||''),current=new Date(now+28800000).getUTCFullYear()
 if(!/^(19|20)\d{2}$/.test(year)||Number(year)>current||seed.year&&seed.year!==year||!seed.tv&&Number(year)<current-1)return
 const kind=seed.tv?'剧集':'电影'
 const area=indexed(doc,'countries').filter(clean).join(',')
 const genres=indexed(doc,'genres').filter(s=>typeof s==='string').join(',')
 if(excluded({title:doc.title,kind,genres,year})||paidRelease({title:doc.title,genres})||/演唱会|音乐会|音乐剧|真人秀|脱口秀|短片|歌舞现场|短剧|音乐现场/.test(genres))return
 if(seed.tv&&(!overseas({kind,area})||/中国大陆|西班牙/.test(area)))return
 const dates=indexed(doc,'pubdate').map(s=>premiereDate(String(s).slice(0,10))).filter(Boolean).sort()
 if(dates.length&&Date.parse(dates[0])>now+28800000)return
 const minutes=[...new Set(indexed(doc,'durations').map(d=>Number(/^(\d{2,3})\s*(?:分钟|min)/i.exec(String(d))?.[1])).filter(n=>n>=(seed.tv?16:60)&&n<=300))].slice(0,4)
 if(!minutes.length&&indexed(doc,'durations').length)return
 if(seed.tv&&(!Number.isInteger(doc.episodes_count)||doc.episodes_count<2||doc.episodes_count>400))return
 const x={id:seed.id,title:doc.title.trim(),year,rate:Number(doc.rating.value).toFixed(1),tv:seed.tv,
  rank:seed.rank,cover:poster(doc.pic?.normal||doc.cover?.url),minutes,cast:names(indexed(doc,'actors')),
  aliases:names([doc.original_title,...indexed(doc,'aka')]).filter(t=>norm(t)!==norm(doc.title)&&norm(t).length>=2&&!excluded({title:t})&&!paidRelease({title:t})).slice(0,5)}
 if(x.tv){x.total=doc.episodes_count;if(dates[0])x.premiere=dates[0]}
 return x
}
export function watchQueries(list,round){
 const jobs=new Map()
 for(const x of list){
  const first=x.tv?identifySeason(x.title)?.name||x.title:x.title
  for(const name of new Set([first,x.aliases?.[round%(x.aliases?.length||1)]])){
   if(!clean(name)||norm(name).length<2)continue
   if(!jobs.has(name))jobs.set(name,new Map())
   jobs.get(name).set(x.id,x)
  }
 }
 return jobs
}
export function watchMatch(row,x){
 if(!x||!row?.subjectId||row.subjectId!==x.id||row.year!==x.year||paidRelease(row)||excluded(row))return
 if(x.tv){
  if(!overseas(row)||/中国大陆|西班牙/.test(row.area||''))return
  const subject={...x,keys:new Set()}
  if(x.aliases?.some(t=>norm(t)===norm(row.title))&&twoCredits(row,x)){
   const a=identifySeason(row.title),b=identifySeason(x.title)
   // An original-language alias must not silently turn S2 into S1. When
   // neither name encodes a season, the complete sequence is still required.
   if(a&&b&&a.number===b.number)return missingRow({...row,title:x.title},subject)
   if(!a&&(!b||b.number===1)&&row.episodes?.length===x.total){
    const keys=new Set(row.episodes.map(e=>e.key))
    if(Array.from({length:x.total},(_,i)=>String(i+1)).every(k=>keys.has(k)))
     return missingRow({...row,title:x.title},subject)
   }
  }
  return missingRow(row,subject)
 }
 if(!['电影','动漫'].includes(row.kind)||row.episodes?.length!==1)return
 if(fits(row,x,false))return row
 if(x.aliases?.some(t=>norm(t)===norm(row.title)))return {...row,title:x.title}
}
export async function expandWatchlist(state,job,stats,now,{get,wait}){
 if(job.dry||typeof get!=='function')return []
 const watch=readWatchlist(state.watchlist,now),round=watch.round,known=new Set(state.catalog.films.map(f=>f.doubanId))
 const installed=new Set(state.catalog.films.map(titleKey))
 const pool=new Map(watch.entries.filter(t=>!known.has(t.id)).map(t=>[t.id,t]))
 const add=x=>{
  if(!x||known.has(x.id))return
  const prev=pool.get(x.id)
  if(prev&&(norm(prev.title)!==norm(x.title)||prev.tv!==x.tv))return
  pool.set(x.id,{...x,year:x.year||prev?.year||'',checked:prev?.checked||0,carry:prev?.carry||false})
 }
 const active=new Set()
 for(const tag of ['movie','fresh','tv'])for(const x of indexed(state.catalog.board,tag)){
  active.add(x.id)
  add(seed({id:x.id,title:x.title,year:x.year,rate:x.rate,rank:x.rank,tv:tag==='tv',seen:now},now))
 }
 const report=stats.watch={pages:0,observed:0,lookups:0,verified:0,errors:0,aliases:0}
 const list=[]
 let paused=false
 for(const page of pagesFor(round)){
  if(paused)break
  try{
   const rows=pageSubjects(await get(page.url,'https://movie.douban.com/'),page,now)
   report.pages++;report.observed+=rows.length
   for(const x of rows)if(!active.has(x.id))add(x)
  }catch{report.errors++;paused=true}
  if(!paused)await wait(850)
 }
 const entries=bounded(pool.values()),batch=job.daily||job.fill?7:4
 const due=entries.filter(t=>now-t.checked>=(t.carry?day/2:day*2))
  .sort((a,b)=>Number(b.carry)-Number(a.carry)||a.checked-b.checked||a.rank-b.rank||Number(b.rate)-Number(a.rate))
 // Reserve room for films beyond the first page even when the main charts
 // still contain several unreleased or unavailable titles.
 const movies=due.filter(t=>!t.tv&&!active.has(t.id)),series=due.filter(t=>t.tv)
 const selected=new Set([...due.filter(t=>t.carry).slice(0,1),movies[0],series[0],due.find(t=>!t.tv&&active.has(t.id)),...due])
 for(const t of selected){
  if(paused||report.lookups>=batch)break
  if(!t)continue
  report.lookups++
  try{
   const path=(t.tv?'tv':'movie')+'/'+t.id
   const doc=await get('https://m.douban.com/rexxar/api/v2/'+path,'https://m.douban.com/movie/subject/'+t.id+'/')
   const checked=checkedSubject(t,doc,now)
   t.checked=now;t.carry=false
   if(checked&&!installed.has(titleKey(checked))){
    list.push(checked)
    if(checked.aliases.length)report.aliases++
   }
  }catch{
   // A retired or unavailable subject must not pin the rotation forever.
   t.checked=now;report.errors++;paused=true
  }
  if(!paused)await wait(650)
 }
 report.verified=list.length;report.saved=entries.length
 state.watchlist={round:(round+1)%10000000,entries}
 return list
}
