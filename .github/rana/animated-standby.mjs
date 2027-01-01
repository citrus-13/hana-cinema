import {digest,acceptable,checkPlayback,episodeEligible,flagged,mediaOK,onHold} from './rules.mjs'
import {mainPart,paidRelease,readyRoutes,distinctOrigin} from './coverage.mjs'
import {excluded} from './selection.mjs'
import {expectedRuntime} from './backlog.mjs'

// A single existing Top 250 card is filed as animation, not a series.
// Some directories incorrectly list the two-hour remake under this ID.
const record={
 "binding": "87710d9b4e85459086cbb6cd837e2d82fec5d47b44832dbb433de5e5bf0bfee6",
 "backup": "5a50cc511eaeca230ce353d03a19d21ccae06dd12ca9e7dc8bcc54b6cf6be5e3",
 "main": "01af43ce0581ebdb8764015d62edce3eb7118da08beaaa047d4185accab98ec4"
}
const id='48e520fc19c32ef806f2',subject='1301753',code='103809'
const topic='animation-1994|'+record.backup
function exact(f,entry){
 if(f?.id!==id||f.doubanId!==subject||f.title!=='狮子王'||f.year!=='1994'||f.area!=='美国'||
    f.kind!=='动漫'||f.credit||f.episodeCount!==1||!f.director||!f.actors||excluded(f)||paidRelease(f)||
    entry?.key!=='1'||entry.title!=='正片'||!episodeEligible(f,entry)||paidRelease(entry)||
    !Array.isArray(entry.lines)||entry.lines.length!==1)return false
 const l=entry.lines[0]
 return l.provider==='12'&&mediaOK(l.url,12)&&digest(l.url)===record.main&&!onHold(l.url)&&readyRoutes(entry,f).length<=1
}
function needed(s,now){
 const found=s.catalog.films.filter(f=>f.doubanId===subject)
 const entries=s.items[id],f=found[0],entry=entries?.[0]
 if(found.length!==1||entries?.length!==1||!exact(f,entry)||!mainPart(f,entry,now)||
    !s.catalog.board?.top250?.some(t=>t.id===subject&&t.film?.id===id)||
    s.pilotTopics?.[digest(topic)]>now-6*3600000||s.overlayHits?.[record.backup]>now-14*86400000||
    s.failedParts?.[record.backup]>now-86400000||s.probeRetry?.[record.backup]>now)return []
 return [{f,entry,code}]
}
function agrees(f,entry,q,r){
 const {ep,row,x}=q
 if(!exact(f,entry)||q.animatedStandby!==true||q.group!=='standby'||q.num!==251||
    !Number.isSafeInteger(q.at)||q.reviewedMovie||q.runtimeReview||q.showEdition||q.omittedSeason||q.seasonRepair||
    x?.tv!==false||x.id!==subject||x.year!==f.year||x.title!==f.title||x.localId||x.film?.id!==id||
    row?.subjectId!==subject||row.kind!==f.kind||row.title!=='狮子王1994'||row.externalId!==code||
    row.year!==f.year||row.area!==f.area||row.actors!==f.actors||row.director!==f.director||row.audio!=='英语'||
    row.audioEdition||!Array.isArray(row.episodes)||row.episodes.length!==1||row.episodes[0]?.url!==ep?.url||
    row.episodes[0].key!==ep?.key||row.episodes[0].title!==ep?.title||ep?.key!=='1'||ep.title!=='英语'||
    excluded(row)||paidRelease(row)||paidRelease(ep)||!mainPart(row,ep,q.at)||!episodeEligible(f,ep)||
    !acceptable(row,251)||onHold(ep.url)||flagged(f,ep)||!mediaOK(ep.url,251)||
    digest(ep.url)!==record.backup||!distinctOrigin(entry.lines[0],{provider:251,url:ep.url})||
    new URL(entry.lines[0].url).pathname===new URL(ep.url).pathname)return false
 const key=digest(JSON.stringify([f.id,f.title,f.year,f.area,f.actors,f.director,row.externalId,row.subjectId,
  row.kind,row.title,row.year,row.area,row.actors,row.director,row.audio,row.genres,row.alias,ep.key,ep.title,ep.url]))
 if(key!==record.binding)return false
 if(r===undefined)return true
 return checkPlayback(r,'电影')&&r.frameChecks===8&&r.overlay===false&&r.adSignals===0&&
  r.width>=960&&r.height>=540&&expectedRuntime(x,r.duration,ep.key)
}
function choices(cards,rows,now,seen){
 if(cards.length!==1)return []
 const {f,entry}=cards[0],matches=rows.filter(t=>t.externalId===code)
 if(matches.length!==1)return []
 const row=matches[0],ep=row.episodes?.[0]
 if(!ep||seen.has(ep.url))return []
 const x={id:subject,title:f.title,year:f.year,tv:false,film:{id:f.id}}
 const q={x,row,ep,num:251,group:'standby',at:now,score:0,animatedStandby:true}
 return agrees(f,entry,q)?[q]:[]
}
export const animation={needed,choices,agrees,topic}
