import {readFileSync} from 'node:fs'
import {digest,acceptable,flagged,mediaOK,onHold,checkPlayback,differentCut} from './rules.mjs'
import {paidRelease,mainPart,readyRoutes,distinctOrigin} from './coverage.mjs'
import {excluded} from './selection.mjs'

// These old cards have no local subject number. The two hosts carry
// the same cut. Only Signal's last eight numbered positions can be new.
// https://www.bomanbridge.tv/programme/734/2323
// Never apply this map to a remake, a conflicting card or an unreviewed episode.
const signal='3a78ce1881deb2dc4e6a'
const seasons=new Map([
 [signal,['35460201','2023',18,'8']],
 ['63c3dacbf2c3af08d0d9',['35196946','2024',8,'10']],
 ['1776cae4774466c5baa8',['38521091','2026',6,'19']],
 ['aaba21f216775d88bdde',['37896801','2026',6,'19']]
])
const sites=[22,23],hour=3600000
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const rowKey=(id,num,row)=>digest(JSON.stringify([id,num,row.externalId,row.subjectId,row.kind,row.title,row.year,row.area,row.actors,
 row.director,row.audio,row.genres,row.alias]))
const approved=(p,i)=>p?.key===String(i+1)&&['第'+(i+1)+'集','第'+(i+1)+'集完结'].includes(p.title)

export function bindCatalogSeasons(list){
 if(!Array.isArray(list)||list.length>seasons.size||!list.length)throw Error('Missing season map')
 const cards=new Map(),addresses=new Set(),codes=new Set()
 for(const c of list){
  const found=seasons.get(c?.id)
  if(!found||cards.has(c.id)||c.subject!==found[0]||c.original!==found[3]||
    c.parts?.length!==found[2]||!hash(c.old)||c.sources?.length!==2||!Array.isArray(c.anchors)||
    (c.id===signal?JSON.stringify(c.anchors)!=='[[0,8],[9,8]]':
     c.anchors.some(([i,p])=>!Number.isInteger(i)||i<0||i>=found[2]||!sites.includes(p)))||
    new Set(c.anchors.map(a=>a[0])).size<2)throw Error('Invalid season map')
  for(const [i,t] of c.sources.entries()){
   const key=sites[i]+'|'+t.code
   if(!/^\d{4,9}$/.test(t.code)||codes.has(key)||!hash(t.binding)||
      c.id===signal&&t.code!==['80581','49240'][i])throw Error('Invalid season record')
   codes.add(key)
  }
  for(const [a,b,sec] of c.parts){
   if(!hash(a)||!hash(b)||a===b||addresses.has(a)||addresses.has(b)||
     !Number.isInteger(sec)||sec<(c.id===signal?3100:2250)||sec>4000)throw Error('Invalid reviewed episode')
   addresses.add(a);addresses.add(b)
  }
  cards.set(c.id,c)
 }
 function current(s,c){
  if(!c)return
  const f=s.catalog.films.find(t=>t.id===c.id),indexed=s.items[c.id]
  const extend=c.id===signal,known=extend?10:c.parts.length
  if(!f||f.credit||f.doubanId||f.kind!=='剧集'||excluded(f)||paidRelease(f)||f.year!==seasons.get(c.id)[1]||
     s.catalog.films.some(t=>t.doubanId===c.subject||t.id!==c.id&&t.year===f.year&&
      (t.title===f.title||extend&&t.title==='信号 2323')&&t.kind===f.kind)||
     !Array.isArray(indexed)||indexed.length<known||indexed.length>c.parts.length||f.episodeCount!==indexed.length)return
  const items=Array(c.parts.length).fill(undefined),local=[]
  for(const [pos,e] of indexed.entries()){
   const i=Number(e.key)-1
   if(!Number.isInteger(i)||i<0||i>=items.length||items[i]||e.key!==String(i+1)||
      e.title!=='第'+String(i+1).padStart(2,'0')+'集'||!Array.isArray(e.lines))return
   if(pos<known){
    const line=e.lines.find(l=>l.provider===c.original)
    if(i!==pos||!line)return
    local.push(digest(line.url))
   }else if(!extend||!e.lines.some(l=>{
    const slot=sites.indexOf(Number(l.provider))
    return slot>=0&&digest(l.url)===c.parts[i][slot]
   }))return
   items[i]=e
  }
  if(digest(JSON.stringify([f.id,f.title,f.year,f.area,f.actors,f.director,f.alias,f.genres,local]))!==c.old)return
  for(const [i,p] of c.anchors){
   const expected=extend?local[i]:c.parts[i][sites.indexOf(p)]
   if(!readyRoutes(items[i],f).some(l=>l.provider===String(p)&&mediaOK(l.url,p)&&digest(l.url)===expected))return
  }
  return {f,items}
 }
 function gaps(s,c,site,now){
  const v=current(s,c),slot=sites.indexOf(site)
  if(!v||slot<0)return []
  const indices=[]
  for(const [i,e] of v.items.entries()){
   const pin=c.parts[i][slot]
   if(!e&&(c.id!==signal||i<10))continue
   if(e&&(!mainPart(v.f,e,now)||paidRelease(e)||readyRoutes(e,v.f).length>1||
      e.lines.some(l=>digest(l.url)===pin)))continue
   if(s.overlayHits?.[pin]>now-336*hour||s.failedParts?.[pin]>now-24*hour||
      s.probeRetry?.[pin]>now||s.misses?.[pin])continue
   indices.push(i)
  }
  return indices
 }
 function valid(c,site,row,ep,i,now){
  const slot=sites.indexOf(site),rec=c.sources[slot]
  return rec&&row?.externalId===rec.code&&row.kind==='剧集'&&row.year===seasons.get(c.id)[1]&&
   (site===23?row.subjectId===c.subject:!row.subjectId)&&rowKey(c.id,site,row)===rec.binding&&
   !row.audioEdition&&!excluded(row)&&!paidRelease(row)&&!differentCut(row,site)&&approved(ep,i)&&
   !paidRelease(ep)&&mainPart(row,ep,now)&&!flagged(row,ep)&&mediaOK(ep.url,site)&&!onHold(ep.url)&&
   digest(ep.url)===c.parts[i][slot]&&(!ep.title.endsWith('完结')||i===c.parts.length-1)&&
   acceptable({...row,episodes:[ep]},site)
 }
 function request(s,site,now){
  if(!sites.includes(site))return
  const ids=[]
  for(const c of cards.values()){
   const code=c.sources[sites.indexOf(site)].code
   const last=s.catalogSeasonAt?.[site+'|'+code]??(c.id===signal?0:s.catalogSeasonAt?.[site])
   if(last>now-6*hour||!gaps(s,c,site,now).length)continue
   ids.push(code)
  }
  if(ids.length)return {mode:'detail',ids,catalogSeason:true}
 }
 function collect(s,site,rows,now){
  const plan=request(s,site,now)
  if(!plan)return []
  const out=[]
  for(const c of cards.values()){
   const rec=c.sources[sites.indexOf(site)]
   if(!plan.ids.includes(rec.code))continue
   const matches=rows.filter(t=>t.externalId===rec.code)
   if(matches.length!==1)continue
   const row=matches[0],v=current(s,c)
   if(!v||!Array.isArray(row.episodes)||row.episodes.length!==c.parts.length||
      !row.episodes.every((p,i)=>valid(c,site,row,p,i,now)))continue
   const {f,items}=v
   const {externalId,subjectId,kind,title,year,area,actors,director,audio,genres,alias}=row
   const info={externalId,subjectId,kind,title,year,area,actors,director,audio,genres,alias}
   for(const i of gaps(s,c,site,now)){
    const ep=row.episodes[i],current=readyRoutes(items[i],f)
    if(current.some(l=>!distinctOrigin(l,{provider:site,url:ep.url})))continue
    out.push({catalogSeason:true,group:current.length?'general':'missing',score:current.length?77:109,
     x:{id:'local-'+c.id,localId:c.id,title:f.title,year:f.year,tv:true},num:site,at:now,row:info,
     ep:{key:ep.key,title:ep.title,url:ep.url}})
   }
  }
  return out
 }
 function eligible(s,q,now){
  if(q?.catalogSeason!==true||!q.row||!q.ep||!sites.includes(q.num))return false
  const c=cards.get(q?.x?.localId),v=current(s,c),i=Number(q?.ep?.key)-1
  if(!v||q.seasonRepair||q.legacyRescue||q.reviewedMovie||q.showEdition||q.episodeCut||
     !['missing','general'].includes(q.group)||q.x.id!=='local-'+c.id||q.x.title!==v.f.title||
     !v.items[i]&&(c.id!==signal||i<10||q.group!=='missing')||
     q.x.tv!==true||q.x.year!==v.f.year||!Number.isSafeInteger(q.at)||q.at>now||now-q.at>=36*hour||
     !gaps(s,c,q.num,now).includes(i)||!valid(c,q.num,q.row,q.ep,i,now))return false
  if(c.id===signal&&i>=10&&!v.items[i])return true
  return readyRoutes(v.items[i],v.f).every(l=>distinctOrigin(l,{provider:q.num,url:q.ep.url})&&
   new URL(l.url).pathname!==new URL(q.ep.url).pathname)
 }
 function accepts(s,q,r,now){
  if(!eligible(s,q,now))return false
  const c=cards.get(q.x.localId),i=Number(q.ep.key)-1
  return checkPlayback(r,'剧集')&&r.width>=640&&r.height>=360&&r.overlay===false&&r.frameChecks===3&&
   r.adSignals===0&&Math.abs(c.parts[i][2]-r.duration)<=3
 }
 // Keep both addresses in the bounded cache. When filling unused playback
 // slots, only one new address per episode may run in this extra pass.
 function spare(s,pool,now,limit,{store=false,pending=[],reviews=[],paused=new Set()}={}){
  if(!Number.isSafeInteger(limit)||limit<1)return []
  const key=(id,ep)=>id+'|'+ep.key
  const parts=new Set(pending.map(q=>key(q.x.id,q.ep)))
  const urls=new Set(pending.map(q=>q.ep.url))
  for(const t of reviews){
   parts.add(key('local-'+t.film.id,t.ep))
   urls.add(t.l.url)
  }
  const first=[],backup=[]
  for(const q of pool){
   if(!q?.catalogSeason||!q.ep||urls.has(q.ep.url)||!eligible(s,q,now))continue
   const k=key(q.x.id,q.ep)
   if(parts.has(k)||paused.has(new URL(q.ep.url).hostname))continue
   const e=s.items[q.x.localId].find(t=>t.key===q.ep.key)
   const f=s.catalog.films.find(t=>t.id===q.x.localId)
   if(!store)parts.add(k)
   urls.add(q.ep.url)
   const list=readyRoutes(e,f).length?backup:first
   list.push(q)
  }
  return first.concat(backup).slice(0,limit)
 }
 // Unrelated candidates stay under their original filters. A cached
 // second copy can become unnecessary after a primary recovers.
 const keep=(s,q,now)=>!q?.catalogSeason||eligible(s,q,now)
 return {request,collect,accepts,spare,keep}
}
export const catalogSeasons=bindCatalogSeasons(JSON.parse(readFileSync(new URL('./catalog-seasons.json',import.meta.url))))
