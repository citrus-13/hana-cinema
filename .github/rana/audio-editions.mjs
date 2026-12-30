import {readFileSync} from 'node:fs'
import {acceptable,digest,episodeEligible,flagged,mediaOK,norm,onHold} from './rules.mjs'
import {paidRelease} from './coverage.mjs'
import {excluded} from './selection.mjs'

// A few directories put two audio tracks in the episode field. This can
// only produce one candidate for an existing, identified feature. Keep
// explicit evidence for a second identity check after any queue restore.
const languages=new Map([['英语',/^(?:美国|英国|澳大利亚|新西兰)(?:$|[ /,，、])/u],
 ['日语',/^日本(?:$|[ /,，、])/u],['韩语',/^韩国(?:$|[ /,，、])/u]])
const original=/^(?:HD(?:高清)?原声版|英语|日语|韩语)$/u
const dub=/^(?:HD(?:高清)?(?:中文|国语)版|国语)$/u
const actors=a=>new Set(String(a||'').split(/[、,，/|;]/u).map(norm).filter(x=>x.length>1&&!['未知','其他','主演','不详','佚名'].includes(x)))
function matches(f,row,num,kind,voice,other){
 if(![13,25,251].includes(num)||f?.kind!=='电影'||f.credit||f.episodeCount!==1||!f.doubanId||
    row?.subjectId!==f.doubanId||row.year!==f.year||norm(row.title)!==norm(f.title)||
    !['电影','动漫'].includes(kind)||kind==='动漫'&&!/(动画|动漫)/u.test([f.genres,row.genres].join(' '))||
    excluded(f)||excluded(row)||paidRelease(f)||paidRelease(row)||
    !original.test(voice)||!dub.test(other))return false
 const language=languages.get(voice)
 if(language&&(!language.test(f.area)||!language.test(row.area)))return false
 const cast=actors(row.actors)
 return [...actors(f.actors)].filter(a=>cast.has(a)).length>=2
}
const stamp=(f,num,row,ep,proof)=>digest(JSON.stringify([f.id,f.doubanId,num,row.year,row.title,row.externalId,
 proof.kind,ep.title,ep.url,proof.dub,proof.other]))
export function movieTrack(f,row,num){
 if(!Array.isArray(row?.episodes)||row.episodes.length!==2||row.audioEdition)return
 const voice=row.episodes.find(e=>original.test(e?.title)),second=row.episodes.find(e=>dub.test(e?.title))
 if(!voice||!second||voice.url===second.url||!matches(f,row,num,row.kind,voice.title,second.title))return
 if(!row.episodes.every(e=>e.key===norm(e.title)&&episodeEligible(f,e)&&!paidRelease(e)&&!flagged(f,e)&&
    !onHold(e.url)&&acceptable({...row,episodes:[e]},num)))return
 const ep={key:'1',title:voice.title,url:voice.url}
 const proof={kind:row.kind,dub:second.title,other:digest(second.url)}
 proof.check=stamp(f,num,row,ep,proof)
 return {...row,kind:'电影',audioEdition:proof,episodes:[ep]}
}
export function audioIdentity(f,row,ep,num){
 const proof=row?.audioEdition
 if(!proof)return !original.test(ep?.title)&&!dub.test(ep?.title)
 return ep?.key==='1'&&row.kind==='电影'&&matches(f,row,num,proof.kind,ep.title,proof.dub)&&
   /^[a-f0-9]{64}$/.test(proof.other)&&proof.other!==digest(ep.url)&&
   proof.check===stamp(f,num,row,ep,proof)&&mediaOK(ep.url,num)&&!onHold(ep.url)&&!flagged(f,ep)&&
   episodeEligible(f,ep)&&acceptable({...row,episodes:[ep]},num)
}
export function confirmedTrack(f,entry,q,report,prior){
 return entry?.key==='1'&&!!q.row.audioEdition&&audioIdentity(f,q.row,q.ep,q.num)&&
  report?.ok&&report.overlay===false&&Number.isInteger(report.frameChecks)&&report.frameChecks>=3&&
  report.width>=640&&report.height>=360&&Number.isFinite(prior)&&Number.isFinite(report.duration)&&
  prior>=3600&&report.duration>=3600&&Math.abs(report.duration-prior)<=Math.max(120,prior*.05)
}

// Public subject hints observed in the catalog audit. These only set the
// order of a few searches, never admit an edition or supply an address.
const originalLeads=new Set(['2357711','25837262','26340419','1827955','2357703','2279152','2286642'])
const hints=JSON.parse(readFileSync(new URL('./standby-leads.json',import.meta.url)))
const englishLeads=new Set(hints.dualAudio)
export const movieLeads=new Set(hints.movies||[])
export const complementarySubjects=new Set([...hints.complement,...englishLeads])
export const audioLead=(id,num)=>num===251?englishLeads.has(id):originalLeads.has(id)||englishLeads.has(id)
