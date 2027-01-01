import {readFileSync} from 'node:fs'
import {digest,acceptable,checkPlayback,episodeEligible,flagged,mediaOK,onHold} from './rules.mjs'
import {mainPart,paidRelease,readyRoutes} from './coverage.mjs'
import {excluded} from './selection.mjs'

// A legacy season without a subject ID cannot enter the normal ID search.
// Bind the old selectors and the complete reviewed edition, never a title alone.
const record=JSON.parse(readFileSync(new URL('./legacy-rescue.json',import.meta.url),'utf8'))
const id='270404a81bc285ed9975',subject='30346946',code='5807'
const count=13,hour=3600000
function exact(f){
 return f?.id===id&&!f.doubanId&&f.title==='功夫第一季'&&f.kind==='剧集'&&f.year==='2021'&&
  f.area==='美国'&&!f.credit&&f.episodeCount===count&&f.director&&f.actors&&!excluded(f)&&!paidRelease(f)
}
function selector(entry,i){
 return i>=0&&i<count&&entry?.key===String(i+1)&&entry.title==='第'+String(i+1).padStart(2,'0')+'集'
}
function missing(f,e,i,now){
 return selector(e,i)&&mainPart(f,e,now)&&episodeEligible(f,e)&&!paidRelease(e)&&
  e.lines?.length===1&&e.lines[0].provider==='10'&&e.lines[0].state==='unknown'&&
  digest(e.lines[0].url)===record.parts[i][0]&&!readyRoutes(e,f).length
}
function cooled(s,hash,now){
 return s.overlayHits?.[hash]>now-336*hour||s.failedParts?.[hash]>now-24*hour||s.probeRetry?.[hash]>now
}
function needed(s,now){
 const found=s.catalog.films.filter(f=>f.id===id||f.doubanId===subject)
 const entries=s.items[id],f=found[0]
 if(found.length!==1||!exact(f)||entries?.length!==count||record.parts.length!==count||
    !entries.every(selector)||s.legacySeasonAt>now-6*hour||s.pilotHealth?.[251]?.until>now||
    ['svip11.czzyplay.com','xgplay1.dibgrt.com'].some(h=>s.mediaCooldown?.[h]>now))return []
 const gaps=entries.map((e,i)=>missing(f,e,i,now)&&!cooled(s,record.parts[i][1],now)?i:-1).filter(i=>i>=0)
 return gaps.length?[{f,entries,code,gaps}]:[]
}
function edition(f,row,now){
 if(!exact(f)||row?.subjectId!==subject||row.externalId!==code||row.kind!==f.kind||row.title!==f.title||
    row.year!==f.year||row.area!==f.area||row.alias!==f.alias||row.actors!==f.actors||row.director!==f.director||
    row.audio!=='英语'||row.audioEdition||!Array.isArray(row.episodes)||row.episodes.length!==count||
    excluded(row)||paidRelease(row)||!acceptable(row,251))return false
 const binding=digest(JSON.stringify([f.id,f.title,f.year,f.area,f.alias,f.actors,f.director,f.genres,row.externalId,row.subjectId,
  row.kind,row.title,row.year,row.area,row.actors,row.director,row.audio,row.genres,row.alias]))
 return binding===record.binding&&row.episodes.every((p,i)=>selector(p,i)&&!paidRelease(p)&&mainPart(row,p,now)&&
  episodeEligible(f,p)&&!flagged(f,p)&&mediaOK(p.url,251)&&!onHold(p.url)&&digest(p.url)===record.parts[i][1])
}
function agrees(f,entry,q,r){
 const {ep,row,x}=q
 if(q.legacyRescue!==true||q.group!=='standby'||q.num!==251||!Number.isSafeInteger(q.at)||q.reviewedMovie||
    q.runtimeReview||q.showEdition||q.omittedSeason||q.seasonRepair||q.animatedStandby||q.episodeCut||q.localEdition||
    x?.tv!==true||x.id!=='local-'+id||x.localId!==id||x.film?.id!==id||x.year!==f?.year||x.title!==f?.title||
    !edition(f,row,q.at))return false
 const i=Number(ep?.key)-1
 if(!missing(f,entry,i,q.at)||!selector(ep,i)||ep.url!==row.episodes[i].url||paidRelease(ep))return false
 if(r===undefined)return true
 return checkPlayback(r,'剧集')&&r.frameChecks===3&&r.overlay===false&&r.adSignals===0&&
  Math.abs(r.duration-record.parts[i][2])<=3
}
function choices(cards,rows,now,seen){
 if(cards.length!==1)return []
 const {f,entries,gaps}=cards[0],matches=rows.filter(t=>t.externalId===code)
 if(matches.length!==1||!edition(f,matches[0],now))return []
 const row=matches[0],x={id:'local-'+id,localId:id,title:f.title,year:f.year,tv:true,film:{id}}
 return gaps.flatMap(i=>{
  const ep=row.episodes[i]
  if(!ep||seen.has(ep.url))return []
  const q={x,row,ep,num:251,group:'standby',at:now,score:0,legacyRescue:true}
  return agrees(f,entries[i],q)?[q]:[]
 })
}
export const rescue={needed,choices,agrees}
