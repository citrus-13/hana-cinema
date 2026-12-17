import {norm,episodeEligible,premiereDate} from './rules.mjs'

const supported=new Set(['剧集','动漫','纪录片','综艺'])
const digits='零一二三四五六七八九'
const hint=/番外|外传|花絮|特辑|剧场版|衍生|重启|解说|\bspecials?\b/i
const yearOf=(f)=>/^\d{4}$/.test(f?.year)?Number(f.year):0
const seasonNo=raw=>{
 const s=raw.replaceAll('〇','零').replaceAll('两','二')
 if(/^\d+$/.test(s))return Number(s)
 if(/^[一二三四五六七八九]$/.test(s))return digits.indexOf(s)
 const m=s.match(/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/)
 return m?(m[1]?digits.indexOf(m[1]):1)*10+(m[2]?digits.indexOf(m[2]):0):0
}
export function identifySeason(title){
 const value=String(title||'').normalize('NFKC').trim()
 const m=value.match(/^(.*?)\s*(?:第\s*([0-9零〇一二两三四五六七八九十]+)\s*季|\bseason\s*(\d{1,2})|\bs(\d{1,2}))\s*$/iu)
 if(!m)return null
 const name=m[1].trim().replace(/[:：·\-–]+$/u,'').trim()
 const number=seasonNo(m[2]||m[3]||m[4])
 return norm(name).length>=2&&!hint.test(name)&&number>=1&&number<=99?{name,key:norm(name),number}:null
}
const people=f=>String(f?.actors||'').split(/[、,，/|;]/u).map(norm).filter(x=>x.length>=2&&!/^(?:未知|演员|佚名|不详|暂无)$/.test(x))
const overlap=(a,b)=>{const cast=new Set(people(a));return people(b).some(x=>cast.has(x))}
const trustedEpisode=(f,items)=>!f.failed&&Number(f.verified)>0&&items[f.id]?.some(e=>episodeEligible(f,e)&&e.lines.some(l=>l.state==='ok'))
const seasonKey=(f,s)=>f.kind+'|'+s.key
export function seasonsToScan(state,now,limit=5){
 const all=state.catalog.films,groups=new Map()
 for(const f of all){
  const s=identifySeason(f.title)
  if(!supported.has(f.kind)||!s||!yearOf(f))continue
  const k=seasonKey(f,s)
  if(!groups.has(k))groups.set(k,[])
  groups.get(k).push({f,s})
 }
 // Some first seasons have no suffix. Accept a verified episodic title with a
 // metadata ID as a search seed, but require corroborating cast and a strictly
 // later release to admit a previously unseen season from this provisional seed.
 for(const f of all){
  if(!supported.has(f.kind)||identifySeason(f.title)||Number(f.episodeCount)<2||!yearOf(f)
     ||!/^\d{5,10}$/.test(f.doubanId)||hint.test(f.title)||!people(f).length
     ||/第.{1,5}[季部篇]|\bseason\b|\bpart\b/iu.test(f.title)||!trustedEpisode(f,state.items))continue
  const s={name:f.title,key:norm(f.title),number:1,implicit:true}
  if(s.key.length<2)continue
  const k=seasonKey(f,s),group=groups.get(k)
  if(!group)groups.set(k,[{f,s}])
  else if(!group.some(x=>x.s.number===1&&!x.s.implicit)&&
          (group.some(x=>x.s.implicit)||group.some(x=>x.s.number>1&&yearOf(x.f)>=yearOf(f)&&overlap(f,x.f))))group.push({f,s})
 }
 const eligible=[]
 for(const [key,group] of groups){
  const first=group.filter(x=>x.s.number===1)
  if(first.length!==1||!trustedEpisode(first[0].f,state.items))continue
  const {f,s}=first[0]
  eligible.push({key,name:s.name,base:s.key,first:f,implicit:Boolean(s.implicit),known:group.filter(x=>x.s.number>1)})
 }
 eligible.sort((a,b)=>a.key.localeCompare(b.key))
 // Resume after the last series even if a scheduled run was delayed or the batch size changed.
 const next=state.seasonAfter?eligible.findIndex(f=>f.key.localeCompare(state.seasonAfter)>0):-1
 const offset=state.seasonAfter?Math.max(next,0):(Math.floor(now/10800000)*limit)%Math.max(1,eligible.length)
 return {eligible:eligible.length, selected:eligible.slice(offset).concat(eligible.slice(0,offset)).slice(0,limit)}
}
export function seasonRow(seed,row,now){
 const s=identifySeason(row.title),y=yearOf(row)
 const date=premiereDate(row.premiere)
 if(!s||s.number<=1||seed.base!==s.key||row.kind!==seed.first.kind
    ||y<yearOf(seed.first)||y>new Date(now).getUTCFullYear()
    ||date&&Date.parse(date)>now)return null
 const same=seed.known.filter(v=>v.s.number===s.number)
 if(same.length>1)return null
 if(same.length===1){
  const f=same[0].f
  if(row.subjectId&&f.doubanId&&row.subjectId!==f.doubanId)return null
  return row.year===f.year&&(row.subjectId&&f.doubanId&&row.subjectId===f.doubanId
    ||norm(row.title)===norm(f.title)&&overlap(f,row))?{number:s.number,existing:f}:null
 }
 // For unknown titles require a separately resolvable metadata ID and a shared
 // cast member with the first season or another previously verified season.
 if(seed.implicit&&y<=yearOf(seed.first)||!/^\d{5,10}$/.test(row.subjectId)||row.subjectId===seed.first.doubanId
    ||seed.known.some(({f})=>f.doubanId===row.subjectId)
    ||!overlap(seed.first,row)&&!seed.known.some(({f})=>f.verified&&!f.failed&&overlap(f,row)))return null
 return {number:s.number}
}
export function confirmedSeason(seed,number,entry,now){
 const s=identifySeason(entry?.title)
 return entry?.tv&&s?.key===seed.base&&s.number===number
  &&yearOf(entry)>=yearOf(seed.first)&&yearOf(entry)<=new Date(now).getUTCFullYear()
  &&(!premiereDate(entry.premiere)||Date.parse(entry.premiere)<=now)
}

// A visit to a large series must not consume every lookup or always start with season two.
export function seasonLookups(candidates,last={}){
 const families=new Map()
 for(const choices of candidates.values()){
  if(choices.size!==1)continue
  const rows=choices.values().next().value
  const key=rows[0].family.key
  if(!families.has(key))families.set(key,[])
  families.get(key).push(rows)
 }
 const lists=[]
 for(const key of [...families.keys()].sort()){
  const rows=families.get(key).sort((a,b)=>a[0].number-b[0].number)
  const i=rows.findIndex(r=>r[0].number>(last[key]||0))
  lists.push(i>0?rows.slice(i).concat(rows.slice(0,i)):rows)
 }
 const schedule=[]
 for(let i=0;lists.some(list=>i<list.length);i++)for(const list of lists)if(list[i])schedule.push(list[i])
 return schedule
}
