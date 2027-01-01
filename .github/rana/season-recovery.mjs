import {readFileSync} from 'node:fs'
import {digest,acceptable,episodeEligible,flagged,mediaOK,onHold} from './rules.mjs'
import {paidRelease,mainPart,readyRoutes,distinctOrigin} from './coverage.mjs'
import {excluded} from './selection.mjs'

// A legacy season uses an Arabic numeral and has no attached subject.
// The distributor lists ten episodes. Each catalog must still identify the
// exact two already verified opening episodes and all ten reviewed URLs.
const stamp=(f,n,r)=>digest(JSON.stringify([f.id,f.title,f.year,f.area,f.actors,f.director,n,
 r.externalId,r.subjectId,r.kind,r.title,r.year,r.area,r.actors,r.director,r.audio,r.genres]))
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const label=i=>'第'+String(i).padStart(2,'0')+'集'
export function bindSeason(card){
 const editions=new Map(),urls=new Set()
 if(!card||card.id!=='5c59c50600e6ea168e98'||card.year!=='2026'||card.total!==10||
    card.subject!=='38422790'||card.title!=='美味的校餐第4季'||card.name!=='美味的校餐第四季'||
    card.term!=='美味的校餐'||card.area!=='日本'||card.editions?.length!==2)throw Error('Unreviewed season')
 for(const e of card.editions){
  if(editions.has(e.site)||![8,13].includes(e.site)||!hash(e.binding)||!/^\d{1,10}$/.test(e.code)||
     e.parts?.length!==card.total)throw Error('Invalid season catalog')
  for(const [i,[pin,seconds]] of e.parts.entries()){
   if(!hash(pin)||urls.has(pin)||!Number.isInteger(seconds)||
      (i<2?seconds!==0:seconds<1460||seconds>1550))throw Error('Invalid season episode')
   urls.add(pin)
  }
  editions.set(e.site,e)
 }
 function stateOf(s,site){
  const e=editions.get(site)
  if(!e)return
  const f=s.catalog.films.find(t=>t.id===card.id)
  if(f?.title!==card.title||f.doubanId||f.kind!=='剧集'||f.credit||f.area!==card.area||
     f.year!==card.year||paidRelease(f)||excluded(f)||
     s.catalog.films.some(t=>t.doubanId===card.subject||t.id!==card.id&&t.year===card.year&&
      t.kind==='剧集'&&[card.title,card.name].includes(t.title)))return
  const items=s.items[f.id]
  if(![9,10].includes(items?.length)||items.some((p,i)=>p.key!==String(i+1)||p.title!==label(i+1)))return
  for(let i=0;i<2;i++){
   if(!readyRoutes(items[i],f).some(l=>l.provider===String(site)&&digest(l.url)===e.parts[i][0]&&mediaOK(l.url,site)))return
  }
  return {e,f,items}
 }
 function gaps(s,site,now){
  const v=stateOf(s,site)
  if(!v)return []
  const {f,e,items}=v
  const out=[]
  for(let i=2;i<card.total;i++){
   const episode=items[i],pin=e.parts[i][0]
   if(episode&&(!mainPart(f,episode,now)||!episodeEligible(f,episode)||paidRelease(episode)||
    readyRoutes(episode,f).length>=2||episode.lines.some(l=>digest(l.url)===pin)))continue
   if((s.overlayHits?.[pin]||0)>now-14*86400000||s.probeRetry?.[pin]>now||
      (s.failedParts?.[pin]||0)>now-86400000)continue
   out.push(i)
  }
  return out
 }
 function valid(f,e,row,ep,i,now){
  return row?.kind==='剧集'&&row.title===card.name&&row.year===card.year&&row.area===card.area&&
   row.audio==='日语'&&row.subjectId===card.subject&&row.externalId===e.code&&stamp(f,e.site,row)===e.binding&&
   ep?.key===String(i+1)&&ep.title===label(i+1)&&mediaOK(ep.url,e.site)&&
   digest(ep.url)===e.parts[i][0]&&!onHold(ep.url)&&!flagged(f,ep)&&episodeEligible(f,ep)&&
   !excluded(row)&&!paidRelease(row)&&!paidRelease(ep)&&mainPart(row,ep,now)&&
   acceptable({...row,episodes:[ep]},e.site)
 }
 function lookup(s,site,now){
  if(!editions.has(site)||!gaps(s,site,now).length)return ''
  if(s.seasonReviewAt?.[site]>now-6*3600000&&s.seasonReviewAt[site]<=now)return ''
  return card.term
 }
 function candidates(s,site,row,now){
  const v=stateOf(s,site)
  if(!v||row?.episodes?.length!==card.total||!row.episodes.every((ep,i)=>valid(v.f,v.e,row,ep,i,now)))return []
  const {externalId,subjectId,kind,title,year,area,actors,director,audio,genres}=row
  const info={externalId,subjectId,kind,title,year,area,actors,director,audio,genres}
  const out=[]
  for(const i of gaps(s,site,now)){
   const ep=row.episodes[i],current=readyRoutes(v.items[i],v.f)
   if(current.some(l=>!distinctOrigin(l,{provider:site,url:ep.url})))continue
   out.push({seasonRepair:true,group:current.length?'general':'missing',score:current.length?78:109,
    x:{id:'local-'+v.f.id,localId:v.f.id,title:v.f.title,year:v.f.year,tv:true},
    row:info,num:site,at:now,ep:{key:ep.key,title:ep.title,url:ep.url}})
  }
  return out
 }
 function accepts(s,q,r,now){
  if(q?.seasonRepair!==true||!Number.isSafeInteger(q.at)||q.at>now||now-q.at>=36*3600000||
    q.x?.localId!==card.id||q.x.id!=='local-'+card.id||q.x.year!==card.year||q.x.tv!==true||
    q.x.title!==card.title||!['missing','general'].includes(q.group)||
    r?.ok!==true||r.overlay!==false||r.frameChecks!==3||!Number.isFinite(r.duration)||
    !Number.isFinite(r.width)||r.width<640||!Number.isFinite(r.height)||r.height<360)return false
  const v=stateOf(s,q.num),i=Number(q.ep?.key)-1
  if(!v||!gaps(s,q.num,now).includes(i)||!valid(v.f,v.e,q.row,q.ep,i,now))return false
  return Math.abs(v.e.parts[i][1]-r.duration)<=3&&readyRoutes(v.items[i],v.f).every(l=>
   distinctOrigin(l,{provider:q.num,url:q.ep.url})&&new URL(l.url).pathname!==new URL(q.ep.url).pathname)
 }
 return {id:card.id,lookup,candidates,accepts}
}
export const seasonRecovery=bindSeason(JSON.parse(readFileSync(new URL('./season-recovery.json',import.meta.url))))
