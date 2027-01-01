import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

// The library already includes both a split and an unsplit sitcom finale.
// Never create new keys, pair a single episode to a double, or infer a split
// from duration. Require the exact existing item, original and catalog row.
const hash=s=>createHash('sha256').update(s).digest('hex')
const fingerprint=(num,r,ep)=>hash(JSON.stringify([num,r.externalId,r.subjectId,r.kind,r.title,r.year,r.area,r.actors,ep.key,ep.title,ep.url]))
const checksum=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const titles=new Map([
 ['6395245',['23','24','第2324集']],
 ['30454227',['第1718集','第告别篇集']],
 ['2150220',['第sp05集']]
])
export function bindCuts(cards){
 const bySource=new Map(),origins=new Map(),urls=new Set(),legacy=[]
 const lookup=(site,row,ep)=>bySource.get(site+'|'+row?.externalId+'|'+ep?.key)
 for(const c of cards){
  const key=c.subject+'|'+c.key
  if(!titles.get(c.subject)?.includes(c.key)||origins.has(key)||!checksum(c.main)||
    !/^[0-9a-f]{20}$/.test(c.id)||!/^(19|20)\d\d$/.test(c.year)||!c.title||!c.area||!c.caption||
    !Number.isInteger(c.reference)||c.reference<1200||c.reference>7500||
    !Array.isArray(c.entries)||!c.entries.length)throw Error('Invalid original episode')
  origins.set(key,c)
  for(const a of c.entries){
   const k=a.num+'|'+a.code+'|'+c.key
   if(![8,13,23,25].includes(a.num)||!/^\d{1,12}$/.test(a.code)||!checksum(a.pin)||!checksum(a.listing)||
      bySource.has(k)||urls.has(a.pin)||c.main===a.pin||!Number.isInteger(a.seconds)||
      Math.abs(c.reference-a.seconds)>c.reference*.05)throw Error('Invalid episode alternative')
   bySource.set(k,{c,a});urls.add(a.pin)
   if(a.num===25)legacy.push([a.pin,{id:c.id,subject:c.subject,key:c.key,year:c.year,kind:'剧集'}])
  }
 }
 function existing(f,entry,l){
  const c=origins.get(f?.doubanId+'|'+entry?.key)
  return c&&f.id===c.id&&f.kind==='剧集'&&f.title===c.title&&f.year===c.year&&f.area===c.area&&
   entry.title===c.caption&&l?.url&&hash(l.url)===c.main?c:null
 }
 function matches(f,entry,l,num,row,ep){
  const b=lookup(num,row,ep)
  return !!b&&existing(f,entry,l)===b.c&&ep.key===entry.key&&ep.title===entry.title&&
    row.subjectId===b.c.subject&&row.year===b.c.year&&row.area===b.c.area&&row.kind==='剧集'&&
    typeof ep.url==='string'&&hash(ep.url)===b.a.pin&&fingerprint(num,row,ep)===b.a.listing
 }
 function verified(f,entry,l,q,r,prior){
  if(q?.group!=='pair'||q.episodeCut!==true||!matches(f,entry,l,q.num,q.row,q.ep)||
     q.x?.tv!==true||q.x.id!==f.doubanId||q.x.year!==f.year||q.x.title!==f.title||
     !r?.ok||r.overlay!==false||r.frameChecks!==3||!Number.isFinite(r.duration))return false
  const {c,a}=lookup(q.num,q.row,q.ep)
  if(Math.abs(r.duration-a.seconds)>3)return false
  // Two older 404s still had complete duration metadata. Only those two
  // individual episodes may be recovered without a live reference.
  if(!prior)return prior==null&&c.subject==='6395245'&&['23','24'].includes(c.key)
  return Number.isFinite(prior)&&Math.abs(prior-c.reference)<=4&&Math.abs(prior-r.duration)<=prior*.05
 }
 function runtime(f,ep,l,seconds){
  const c=origins.get(f?.doubanId+'|'+ep?.key)
  if(!c||!l?.url||!Number.isFinite(seconds)||c.id!==f.id||c.year!==f.year||c.title!==f.title||
     c.caption!==ep.title||f.kind!=='剧集'||c.area!==f.area)return false
  const fingerprint=hash(l.url)
  const length=c.main===fingerprint?c.reference:c.entries.find(t=>t.pin===fingerprint&&String(t.num)===l.provider)?.seconds
  return !!length&&Math.abs(seconds-length)<=4
 }
 return {legacy,lookup,existing,matches,verified,runtime}
}
export const episodeCuts=bindCuts(JSON.parse(readFileSync(new URL('./episode-cuts.json',import.meta.url))))
