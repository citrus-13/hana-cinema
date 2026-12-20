import {filmSeries,parsePart} from '../../next-in-series.mjs'
import {norm,episodeEligible,fits,premiereDate} from './rules.mjs'
import {excluded} from './selection.mjs'
import {identifySeason} from './season-backfill.mjs'

const supported=new Set(['电影','动漫'])
const similar=/番外|外传|外傳|衍生|重启版|翻拍|重制版|特别版|特别篇|特辑|幕后|花絮|解说|纪录片|预告|前传|短片|速看|付费|收费|试看|会员|\b(?:vip|remake|special|trailer)\b/i
const people=value=>new Set(String(value||'').split(/[、,，/|;；]/).map(norm).filter(s=>s.length>1&&!/^(未知|佚名|不详|暂无|none|null|na)$/.test(s)))
const shared=(a,b)=>{const set=people(a);return [...people(b)].filter(s=>set.has(s)).length}
const identity=f=>f.doubanId||f.subjectId
const grouped=new Map(filmSeries.flatMap(([name,ids])=>ids.flatMap((id,i)=>id?[[id,{name,ids,number:i+1}]]:[])))
const dateOK=(f,now)=>/^(19|20)\d{2}$/.test(f.year)&&Number(f.year)<=new Date(now).getUTCFullYear()
 &&(!premiereDate(f.premiere)||Date.parse(f.premiere)<=now)
const feature=(f,now)=>supported.has(f.kind)&&!excluded(f)&&!similar.test(f.title)&&dateOK(f,now)&&!identifySeason(f.title)

export function moviesToScan(state,now,limit=3){
 const groups=new Map()
 for(const f of state.catalog.films){
  if(!feature(f,now)||f.episodeCount!==1||f.credit||f.failed||!(f.verified>0))continue
  const ep=state.items[f.id]?.[0]
  if(!ep||!episodeEligible(f,ep)||!ep.lines.some(l=>l.state==='ok'))continue
  const explicit=grouped.get(identity(f)),part=parsePart(f.title)
  if((explicit?.number??part?.number??1)!==1)continue
  if(!explicit&&(!people(f.actors).size||!/^\d{5,10}$/.test(identity(f))))continue
  const name=explicit?.name||(part?f.title.replace(/(?:第\s*[零〇一两二三四五六七八九十0-9]+\s*部|(?:part\s*)?0?1)\s*(?:[:：].*)?$/iu,'').trim():f.title)
  const base=norm(name)
  if(base.length<2||/^\d+$/.test(base))continue
  const key=f.kind+'|'+base
  if(!groups.has(key))groups.set(key,{name,key,base,first:f,ids:explicit?.ids})
  else if(identity(groups.get(key)?.first||{})!==identity(f))groups.set(key,null)
 }
 const all=[...groups.values()].filter(Boolean).sort((a,b)=>a.key.localeCompare(b.key))
 const i=state.movieAfter?Math.max(0,all.findIndex(x=>x.key.localeCompare(state.movieAfter)>0)):Math.floor(now/10800000)*limit%Math.max(1,all.length)
 return {eligible:all.length,selected:all.slice(i).concat(all.slice(0,i)).slice(0,limit)}
}

export function movieRow(family,row,now){
 const first=family.first
 if(!feature(row,now)||row.kind!==first.kind||row.episodes?.length!==1||!episodeEligible(row,row.episodes[0])
   ||similar.test([row.alias,row.genres,row.episodes[0].title].join(' '))||row.year<=first.year
   ||!/^\d{5,10}$/.test(row.subjectId)||row.subjectId===identity(first))return null
 const part=parsePart(row.title)
 const explicit=grouped.get(row.subjectId)
 if(explicit){
  if(explicit.ids[0]!==identity(first)||explicit.number<2||part&&part.number!==explicit.number)return null
  return {number:explicit.number}
 }
 if(!part||part.number<2||part.base!==family.base||family.ids&&part.number<=family.ids.length)return null
 const cast=shared(first.actors,row.actors)
 if(!cast||cast<2&&!shared(first.director,row.director))return null
 return {number:part.number}
}
export function confirmedMovie(family,number,row,entry,now){
 return entry?.tv===false&&entry.id===row.subjectId&&dateOK(entry,now)&&!excluded(entry)
  &&!similar.test(entry.title)&&fits(row,entry,false)&&movieRow(family,row,now)?.number===number
}

// A skipped film in a curated collection has stronger evidence than a possible
// sequel. Keep the general cursor moving even when a particular hole persists.
export function collectionHoles(state,now,limit=2){
 const verified=new Set(state.catalog.films.filter(f=>f.verified&&!f.failed).map(identity))
 const families=moviesToScan(state,now,state.catalog.films.length).selected
   .filter(f=>f.ids?.some(id=>id&&!verified.has(id)))
   .sort((a,b)=>a.key.localeCompare(b.key))
 const i=Math.max(0,families.findIndex(f=>f.key.localeCompare(state.collectionAfter||'')>0))
 const result=families.slice(i).concat(families.slice(0,i)).slice(0,limit)
 if(result.length)state.collectionAfter=result.at(-1).key
 return result
}
