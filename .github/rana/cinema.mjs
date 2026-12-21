import {norm,poster,premiereDate,episodeEligible,onHold} from './rules.mjs'
import {excluded} from './selection.mjs'
import {paidRelease} from './coverage.mjs'
import {upcoming,international,market,detail} from './cinema-sources.mjs'
const hour=3600000,day=24*hour
export const dayInChina=now=>new Date(now+8*hour).toISOString().slice(0,10)
const titleOK=x=>!!x.year&&!excluded(x)&&!paidRelease(x)&&!(/演唱会|情色|里番|成人片|https?:|[<>]/.test(x.title))
const movie=f=>f&&f.doubanId&&f.episodeCount===1&&['电影','动漫','纪录片'].includes(f.kind)&&titleOK(f)&&episodeEligible(f,{title:'正片'})
const feature=(state,f)=>movie(f)&&!f.docSeries&&!/(?:第.{1,6}[集期话]|^EP\s*\d|合集|先导片)/i.test(state.items[f.id]?.[0]?.title||'')
const good=(state,f)=>feature(state,f)?(state.items[f.id]?.[0]?.lines||[]).filter(l=>l.state==='ok'&&!onHold(l.url)):[]
const dateOK=(date,now)=>!!premiereDate(date)&&date<=dayInChina(now)
export function cadence(t,n,now){
 if(n>=2)return 168
 if(n===1)return 24
 if(dateOK(t.digital,now)||t.onlineUntil>now)return 3
 if(!t.date)return 3
 if(!dateOK(t.date,now))return 24
 const days=Math.floor((Date.parse(dayInChina(now))-Date.parse(t.date))/day)
 return days<7?3:days<30?6:days<90?12:24
}
export function eventLog(state,previous,now){
 const c=state.catalog,news=c.cinema??={tracks:{},soon:[]}
 const first={},up={},play=[],retry={}
 const older=new Map(previous.catalog.films.map(f=>[f.id,f]))
 const grade=ls=>Math.max(0,...ls.map(l=>l.width>=3840&&l.height>=1500?2:l.width>=1920&&l.height>=1080?1:0))
 for(const f of c.films){
  if(!feature(state,f))continue
  const lines=good(state,f),before=good(previous,older.get(f.id)),id=f.id
  const failed=news.retry?.[id]
  if(failed&&!lines.some(l=>l.checkedAt>failed))retry[id]=failed
  else if(lines.length)play.push(id)
  if(news.first?.[id])first[id]=news.first[id]
  else if(lines.length)first[id]=before.length?previous.catalog.publishedAt:now
  if(news.up?.[id]>now-7*day&&grade(lines)>0)up[id]=news.up[id]
  if(before.length&&grade(lines)>grade(before))up[id]=now
 }
 Object.assign(news,{first,up,play,retry})
}
export function tracksFrom(c,now){
 const news=c.cinema??={tracks:{},soon:[]}
 const old=new Map(Object.entries(news.tracks||{}))
 const recent=c.films.filter(f=>movie(f)&&Number(f.year)>=new Date(now).getUTCFullYear()-2&&/法国/.test(f.area)).slice(0,50)
 const rows=[...c.board.movie,...c.board.fresh,...c.board.showing,...news.soon,...recent.map(f=>({id:f.doubanId,year:f.year,title:f.title,cover:f.poster,rate:f.rating}))]
 const tracks={}
 for(const x of rows){
  if(!titleOK(x))continue
  if(tracks[x.id]){
   if(x.date)tracks[x.id].date=x.date
   continue
  }
  const t=old.get(x.id)
  tracks[x.id]={...(t?.year===x.year?t:{}),title:x.title,year:x.year,cover:poster(x.cover),rate:x.rate||t?.rate||'',seen:now}
  if(x.date)tracks[x.id].date=x.date
 }
 for(const [id,t] of old)if(!tracks[id]&&t.seen>=now-90*day&&titleOK(t)&&Object.keys(tracks).length<500)tracks[id]=t
 news.tracks=tracks
 return tracks
}
export function markMarkets(tracks,pages,now){
 for(const t of Object.values(tracks)){
  const labels=[t.title,...t.aliases||[],...t.translations||[]].map(norm)
  // Foreign listings are search hints only. Never infer a stream, price or date from a translated title.
  for(const [key,words] of Object.entries(pages)){
   if(!['fr','streamFR'].includes(key))continue
   if(labels.some(w=>words.includes(w)))t[key.startsWith('stream')?'onlineUntil':'theaterUntil']=now+2*day
  }
 }
}
export async function refreshCinema(state,now,stats,{getSoon=upcoming,getDetails=detail,getIDs=international,getMarkets=market,wait=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const c=state.catalog,news=c.cinema??={tracks:{},soon:[]}
 if(!news.soonAt||now-news.soonAt>=day){
  try{const rows=await getSoon(now);if(rows.length){news.soon=rows;news.soonAt=now}}catch{stats.soonUnavailable=true}
 }
 news.soon=news.soon.filter(x=>x.date>dayInChina(now))
 const tracks=tracksFrom(c,now)
 const ordered=Object.keys(tracks).sort((a,b)=>tracks[b].seen-tracks[a].seen)
 const due=ordered.filter(id=>!tracks[id].checked||now-tracks[id].checked>=day).sort((a,b)=>(tracks[a].checked||0)-(tracks[b].checked||0))
 let errors=0
 for(const id of due.slice(0,12)){
  const t=tracks[id]
  try{
   const meta=await getDetails({...t,id},now)
   if(meta)Object.assign(t,meta,{date:news.soon.find(r=>r.id===id)?.date||meta.date||t.date||'',rate:meta.rate||t.rate})
   else t.checked=now
  }catch{if(++errors>=2)break}
  await wait(850)
 }
 const batch=ordered.filter(id=>!tracks[id].linked||now-tracks[id].linked>=7*day).slice(0,12)
 if(batch.length)try{
  const result=await getIDs(batch)
  for(const id of batch)Object.assign(tracks[id],result[id],{linked:now})
 }catch{stats.idLookupUnavailable=true}
 if(!news.marketAt||now-news.marketAt>=day){
  try{
   const pages=await getMarkets()
   if(Object.keys(pages).length){markMarkets(tracks,pages,now);news.marketAt=now}
   stats.regions=Object.keys(pages)
  }catch{stats.marketUnavailable=true}
 }
 stats.soon=news.soon.length;stats.watchedMovies=ordered.length
}
export function movieSearches(state,now){
 const c=state.catalog,tracks=c.cinema?.tracks||{}
 const films=new Map(c.films.filter(f=>feature(state,f)).map(f=>[f.doubanId,f]))
 const byRank=new Set([...c.board.movie,...c.board.fresh].map(x=>x.id))
 const due=[]
 for(const [id,t] of Object.entries(tracks)){
  if(!titleOK(t))continue
  const f=films.get(id),ls=good(state,f)
  const n=c.cinema.retry?.[f?.id]?0:new Set(ls.map(l=>l.provider)).size
  if(t.date>dayInChina(now)&&!dateOK(t.digital,now)&&!f)continue
  const period=cadence(t,n,now)*hour
  const last=state.cinemaChecks?.[id]||0
  // Allow for small variations in scheduled runner start time.
  if(now-last<period-20*60000)continue
  due.push({id,title:t.title,year:t.year,rate:t.rate,cover:t.cover,tv:false,...(f?{film:{id:f.id}}:{}),
   tier:Math.min(2,n),due:last?last+period:0,priority:Number(byRank.has(id))*2+Number(t.theaterUntil>now||t.onlineUntil>now)})
 }
 return due.sort((a,b)=>a.tier-b.tier||a.due-b.due||b.priority-a.priority)
}
export function titleVariants(track){
 return [...new Set([...(track?.aliases||[]),...(track?.translations||[])])].filter(s=>norm(s)!==norm(track.title)&&norm(s).length>=2&&!paidRelease({title:s})&&!excluded({title:s}))
}
export function aliasMatch(row,x,track){
 return !!track&&!x.tv&&row.subjectId===x.id&&row.year===x.year&&row.episodes?.length===1&&['电影','动漫','纪录片'].includes(row.kind)&&titleVariants(track).some(s=>norm(row.title)===norm(s))
}
// Only use a feed language with two independent provider IDs for the same Douban movie.
export function consensus(values){
 const labels=Object.values(values).map(v=>String(v).split(/[,，/、\s]+/)[0])
 return ['法语','西班牙语'].find(name=>labels.filter(v=>v===name).length>=2&&labels.filter(v=>v===name).length>labels.length/2)
}
