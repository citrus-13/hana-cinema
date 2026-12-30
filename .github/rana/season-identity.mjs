import {norm,episodeEligible} from './rules.mjs'
import {mainPart} from './coverage.mjs'
import {identifySeason} from './season-backfill.mjs'

export const titleID=f=>norm(f.title)+'|'+f.year+'|'+f.kind
export const names=s=>new Set(String(s||'').split(/[、,，/|;]/u).map(norm).filter(x=>x.length>=2&&!['未知','佚名','不详','其他','主演'].includes(x)))

// Missing identifiers require one unambiguous exact edition plus at least
// two independently matching credits. Never infer or write a subject ID.
export function sameCredits(f,row){
 if(titleID(f)!==titleID(row))return false
 const credits=names(row.actors)
 return [...names(f.actors)].filter(a=>credits.has(a)).length>=2
}
// Some season-one listings only use the series title. Accept omission
// of that single suffix on a complete, consecutively numbered season
// with an exact type, year, subject and two shared cast credits.
export function firstSeason(f,row){
 if(!f?.doubanId||row?.subjectId!==f.doubanId||f.kind!=='剧集'||row.kind!==f.kind||row.year!==f.year||
   !(f.episodeCount>=2&&f.episodeCount<=200))return false
 const season=identifySeason(f.title)
 return season?.number===1&&season.key===norm(row.title)&&!identifySeason(row.title)&&
   sameCredits(f,{...row,title:f.title})
}

export function completeSeason(f,row,now){
 return Array.isArray(row?.episodes)&&row.episodes.length===f.episodeCount&&row.episodes.every((e,i)=>
  e?.key===String(i+1)&&typeof e.url==='string'&&e.url&&mainPart(row,e,now)&&episodeEligible(f,e))&&
  new Set(row.episodes.map(e=>e.url)).size===f.episodeCount
}
// The trial directory sometimes omits only the first-season suffix.
// Unlike normal cached rows, the complete response is still available
// after playback. Check the exact release and all numbered parts again.
export function firstSeasonRelease(f,row,num,now){
 if(num!==251||!firstSeason(f,row)||!/^\d{1,12}$/.test(row.externalId)||!completeSeason(f,row,now))return false
 const regions=names(row.area)
 return [...names(f.area)].some(a=>regions.has(a)&&!['其它','海外','欧美','大陆地区'].includes(a))
}
export function firstSeasonCheck(f,q,r,prior){
 if(q?.omittedSeason!==true||q.group!=='standby'||!q.x.tv||q.x.title!==f?.title||q.x.year!==f?.year||
    !firstSeasonRelease(f,q.row,q.num,q.at))return false
 const expected=q.row.episodes[Number(q.ep.key)-1]
 if(!expected||expected.key!==q.ep.key||expected.title!==q.ep.title||expected.url!==q.ep.url)return false
 if(r===undefined)return true
 return r?.ok===true&&r.overlay===false&&r.frameChecks===3&&
  Number.isFinite(prior)&&prior>=900&&Number.isFinite(r.duration)&&r.duration>=900&&
  Math.abs(prior-r.duration)<=Math.max(45,prior*.05)
}
