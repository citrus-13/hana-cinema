import {seriesWindow,dramaOrder} from './series-priority.mjs'
import {episodeEligible,onHold,premiereDate,digest} from './rules.mjs'
import {excluded} from './selection.mjs'

const paid=/(?:付费|收费|付費|收費|付钱|购买|会员专享|会员版|会员抢先|會員|付费点播|点映|超前点播|试看|試看|VIP|VVIP|SVIP|paywall|premium)/i
const extra=/预告|回顾|花絮|纯享|加更|加码|抢先|超前|番外|特辑|陪看|陪你看|集锦|彩蛋|衍生|先导|幕后|精编|高光|先行|正片片段|专访|未播|体验版|预热|特别企划|第.{1,5}季合集/
export const paidRelease=r=>paid.test([r.title,r.alias,r.genres].join(' '))
export const comedy=r=>r.kind==='综艺'&&/喜剧|脱口秀|单口|喜人奇妙夜|笑有新生|相声|爆笑|哈哈哈哈哈|现在就出发|喜综/.test([r.title,r.genres].join(' '))
export const recent=(r,now)=>Number(r.year)>=new Date(now).getUTCFullYear()-1&&Number(r.year)<=new Date(now).getUTCFullYear()
// Keep main performances distinct from bonuses and split editions on the same day.
export const datedPart=e=>/^20\d{6}/.test(e.key)
export function sameNumbering(eps,ep){
 const addressable=eps.filter(e=>/^\d/.test(e.key))
 return !addressable.length||addressable.some(e=>datedPart(e)===datedPart(ep))
}
export function mainPart(r,e,now){
 if(paid.test(e.title)||!episodeEligible(r,e))return false
 if(r.kind==='剧集'&&/特别篇|特辑|先行|加更|彩蛋|合集|幕后|精编/.test(e.title))return false
 if(r.kind!=='综艺')return true
 if(extra.test(e.title)||/特别篇|加更版|纯享版|精编版|花絮|衍生版/.test(r.title))return false
 const day=e.key.match(/^(20\d\d)(\d\d)(\d\d)/)
 if(day){
  const date=premiereDate(day.slice(1).join('-'))
  if(!date||Date.parse(date)>now+28800000)return false
 }
 return /^\d{1,8}(?:上|中|下|-[1-9])?$/.test(e.key)&&
   /^(?:第?\d{1,8}(?:期|集)?(?:第\d+期)?(?:[上中下]|[（(][一二三四五六七八九1-9][)）]|-0?[1-9])?|第?[一二三四五六七八九十]+期[上中下]?|EP?\d+|正片)$/i.test(e.title.normalize('NFKC').replace(/\s/g,''))
}
export const playable=e=>e?.lines.some(l=>l.state==='ok'&&!onHold(l.url))
export function rotateById(state,key,list,n){
 const sorted=[...list].sort((a,b)=>a.id.localeCompare(b.id))
 const {selected,positions}=seriesWindow(state,key,sorted,n,f=>f,f=>f.id)
 Object.assign(state,positions)
 return selected
}
// A few existing seasons use a single playable file for two consecutive
// episodes. Keep the saved key (and watch history) intact for these files.
export function coveredParts(ep){
 if(ep.key==='1-2')return ['1','2']
 const m=String(ep.title||'').normalize('NFKC').trim().match(/^第(0*\d{1,3})[-+至](0*\d{1,3})集$/)
 if(!m||ep.key!=='第'+m[1]+m[2]+'集'||+m[1]<1||+m[2]!==+m[1]+1)return [ep.key]
 return [String(+m[1]),String(+m[2])]
}
// Keep one selector per episode even when other sources split or merge parts.
export function overlapsPair(entries,ep){
 const incoming=coveredParts(ep)
 return entries.some(e=>{
  if(e.key===ep.key)return false
  if(incoming.length===1&&e.key!=='1-2'&&!e.key.startsWith('第'))return false
  return coveredParts(e).some(key=>incoming.includes(key))
 })
}
export function coveragePlan(state,now,large=false){
 const list=state.catalog.films.filter(f=>!f.credit&&f.doubanId&&f.year&&!excluded(f)&&!paidRelease(f))
 const series=list.filter(f=>f.kind==='剧集'||f.episodeCount>1&&['动漫','纪录片','综艺'].includes(f.kind))
 const hot=list.filter(f=>comedy(f)&&recent(f,now))
 const holes=series.filter(f=>{
  const nums=state.items[f.id].flatMap(coveredParts).filter(k=>/^[1-9]\d{0,2}$/.test(k)).map(Number)
  return f.kind==='剧集'&&nums.length&&Math.max(...nums)>nums.length
 })
 const gaps=series.filter(f=>{
  const eps=state.items[f.id]
  return state.unfinished?.[f.doubanId]>now||eps.some(e=>mainPart(f,e,now)&&!playable(e))
 })
 const keywords=['喜剧','脱口秀','喜人奇妙夜','单口','笑有新生','相声','现在就出发','哈哈哈哈哈']
 const offset=state.comedyOffset||0,n=large?keywords.length:3
 state.comedyOffset=(offset+n)%keywords.length
 const shows=rotateById(state,'varietyAfter',hot,large?10:4)
 const follow=[...rotateById(state,'holeAfter',holes,large?5:2),...rotateById(state,'incompleteAfter',gaps,large?10:4)]
 // Recheck even apparently complete seasons. Missing tail episodes leave no holes.
 const all=rotateById(state,'seriesAfter',series,large?12:6)
 return {keywords:keywords.concat(keywords).slice(offset,offset+n),shows,follow,all,gaps:new Set([...gaps,...holes]).size}
}
export const queryFor=f=>f.title.replace(/\s+第([一二三四五六七八九十\d]+)季$/,'第$1季').trim()
export function candidateGroup(q){
 return q.group||'general'
}
// Reserve a share for each kind of missing release. A dozen mirrors of episode 1
// must not crowd episodes 2–12 out of either the draft or the playback checks.
function roundRobin(queue,limit){
 const ordered=[],chosen=new Set(),parts=new Set(),counts=new Map()
 const add=(q,round,unique)=>{
  if(ordered.length>=limit||chosen.has(q))return
  const k=q.x.id+'|'+q.ep.key
  if(unique&&parts.has(k)||(counts.get(q.x.id)||0)>=round)return
  ordered.push(q);chosen.add(q);parts.add(k);counts.set(q.x.id,(counts.get(q.x.id)||0)+1)
 }
 const lanes=['premiere','comedy','season','movie','missing','general']
 const bins=lanes.map(g=>dramaOrder(queue.filter(q=>candidateGroup(q)===g),q=>q.row))
 for(const unique of [true,false]){
  for(let n=1;n<=(unique?8:10)&&ordered.length<limit;n++){
   const pending=bins.map(b=>b.filter(q=>!chosen.has(q)&&(!unique||!parts.has(q.x.id+'|'+q.ep.key))&&(counts.get(q.x.id)||0)<n))
   while(ordered.length<limit&&pending.some(b=>b.length)){
    for(const b of pending)while(b.length){
     const before=ordered.length
     add(b.shift(),n,unique)
     if(before!==ordered.length)break
    }
   }
  }
 }
 return ordered
}
export function overlayHolds(records,now){
 return Object.fromEntries(Object.entries(records||{}).filter(([id,at])=>
  /^[0-9a-f]{64}$/.test(id)&&Number.isSafeInteger(at)&&at>now-14*86400000&&at<=now).slice(-2000))
}
export function rememberFailures(state,results,now){
 const cutoff=now-24*3600000
 const failed=Object.entries(state.failedParts||{}).filter(([,at])=>at>cutoff)
 const held=overlayHolds(state.overlayHits,now)
 for(const {q,r} of results)if(!r?.ok){
  const key=digest(q.ep.url)
  if(r?.overlay===true)held[key]=now
  if(r?.error!=='screenUnavailable')failed.push([key,now])
 }
 state.overlayHits=overlayHolds(held,now)
 state.failedParts=Object.fromEntries(failed.slice(-1500))
}

const partOrder={上:'1',中:'2',下:'3'}
const ordinal=key=>key.replace(/([上中下])$/,(_,part)=>'-'+partOrder[part])
export function compareParts(a,b){
 return ordinal(coveredParts(a)[0]).localeCompare(ordinal(coveredParts(b)[0]),'zh-Hans',{numeric:true})
}
export function orderParts(film,eps,now){
 eps.sort((a,b)=>film.kind==='综艺'
   ? Number(mainPart(film,a,now))-Number(mainPart(film,b,now))||compareParts(a,b)
   :compareParts(a,b))
}

// A warmed draft can contain yesterday's gaps. Reclassify every candidate
// from the current episode lines before both trimming and probing the draft.
export function coverageIndex(state){
 const films=new Map()
 for(const f of state.catalog.films){
  films.set('local-'+f.id,f)
  if(f.doubanId&&(!films.has(f.doubanId)||films.get(f.doubanId).verified<f.verified))films.set(f.doubanId,f)
 }
 const charts=state.catalog.board
 const featured=new Set(['movie','fresh','showing'].flatMap(k=>charts[k].map(x=>x.id)))
 return q=>{
  const film=films.get(q.x.id)
  const episodes=film&&state.items[film.id]
  const part=episodes?.find(e=>e.key===q.ep.key)||(!q.x.tv&&episodes?.length===1?episodes[0]:null)
  if(!part&&film?.kind==='剧集'&&episodes&&overlapsPair(episodes,q.ep))return {tier:2,featured:false,overlap:true}
  const count=state.catalog.cinema?.retry?.[film?.id]?0:part?.lines.filter(l=>l.state==='ok'&&!onHold(l.url)).length||0
  return {tier:Math.min(count,2),featured:!q.x.tv&&featured.has(q.x.id)}
 }
}
export function pick(queue,limit,state){
 if(!state)return roundRobin(queue,limit)
 const classify=coverageIndex(state)
 const pools=[[],[],[]]
 const original=new Map()
 for(const q of queue){
  const {tier,featured,overlap}=classify(q)
  if(overlap)continue
  const candidate=featured?{...q,group:'premiere'}:q
  original.set(candidate,q)
  pools[tier].push(candidate)
 }
 const picked=[]
 for(const pool of pools){
  if(picked.length>=limit)break
  picked.push(...roundRobin(pool,limit-picked.length).map(q=>original.get(q)))
 }
 return picked
}

// After giving each lane a turn, finish short runs of unserved episodes.
// Only consider the already screened queue, one URL per season and episode.
export function continuations(state,chosen,limit,now){
 const classify=coverageIndex(state)
 const eligible=q=>q.x.tv&&!q.x.localId&&q.row?.kind==='剧集'&&q.x.id===q.row.subjectId&&
   q.x.year===q.row.year&&/^[1-9]\d{0,2}$/.test(q.ep.key)&&!onHold(q.ep.url)&&
   !paidRelease(q.row)&&mainPart(q.row,q.ep,now)&&classify(q).tier===0
 const groups=new Map(chosen.filter(eligible).map(q=>[q.x.id,new Map()]))
 if(!groups.size)return []
 const used=new Set(chosen.map(q=>q.x.id+'|'+q.ep.key))
 for(const q of state.queue){
  const group=groups.get(q.x.id)
  if(!group||group.has(q.ep.key)||used.has(q.x.id+'|'+q.ep.key)||!eligible(q))continue
  group.set(q.ep.key,q)
 }
 const ordered=[...groups.values()].sort((a,b)=>a.size-b.size)
   .flatMap(group=>[...group.values()].sort((a,b)=>compareParts(a.ep,b.ep)))
 return dramaOrder(ordered,q=>q.row).slice(0,limit)
}
