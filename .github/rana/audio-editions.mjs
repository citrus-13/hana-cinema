import {cuts} from './feature-cuts.mjs'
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
// This catalog also uses a language in place of "正片" for a single
// feature. It must not be interpreted as one part of a series, a second
// cut or a paired dub. The catalog's audio field is independent evidence.
const territories=value=>new Set(String(value||'').split(/[\s/、,，;]+/u)
 .map(v=>v.replace(/^中国(台湾|大陆)$/u,'$1')).filter(v=>v&&!/^(?:未知|欧美|亚洲|海外|其他|其它|不详)$/u.test(v)))
const spoken=new Map([['英语',new Set(['美国','英国','加拿大','新西兰','澳大利亚','爱尔兰'])],
 ['国语',new Set(['大陆','台湾'])],['日语',new Set(['日本'])],['韩语',new Set(['韩国'])]])
function singleProof(f,row,num,ep,kind){
 if(num!==251||f?.kind!=='电影'||f.credit||f.episodeCount!==1||!f.doubanId||
    !/^\d{5,10}$/u.test(f.doubanId)||row?.subjectId!==f.doubanId||row.year!==f.year||
    !/^(?:19|20)\d{2}$/u.test(f.year)||norm(f.title).length<2||
    norm(row.title)!==norm(f.title)&&!cuts.agrees(f,num,row,ep)||
    !/^\d{1,12}$/u.test(row.externalId)||!['电影','动漫'].includes(kind)||
    !ep||ep.key!=='1'||row.episodes?.length!==1||row.episodes[0].url!==ep.url||
    row.episodes[0].key!==ep.key||row.episodes[0].title!==ep.title||
    excluded(f)||excluded(row)||paidRelease(f)||paidRelease(row)||paidRelease(ep)||
    !mediaOK(ep.url,num)||onHold(ep.url)||flagged(f,ep)||!episodeEligible(f,ep)||!acceptable(row,num))return
 if(kind==='动漫'&&(!/动画|动漫/u.test(f.genres||'')||!/动画|动漫/u.test(row.genres||'')))return
 const areas=territories(row.area),same=[...territories(f.area)].filter(a=>areas.has(a)),language=spoken.get(ep.title)
 const reviewed=!same.length&&cuts.originalEnglish(f,num,row,ep)
 if(!same.length&&!reviewed)return
 if(language){
  if(row.audio!==ep.title||!reviewed&&!same.some(a=>language.has(a)))return
 }else if(kind!=='动漫'||ep.title!=='正片')return
 const cast=actors(row.actors)
 if([...actors(f.actors)].filter(a=>cast.has(a)).length<2)return
 return digest(JSON.stringify(['single-v1',num,f.id,f.doubanId,kind,row.externalId,row.year,row.title,
  row.genres,row.actors,row.area,row.audio,ep.key,ep.title,ep.url]))
}
export function singleFeature(f,row,num){
 if(row?.audioEdition||row?.episodes?.length!==1)return
 const check=singleProof(f,row,num,row.episodes[0],row.kind)
 if(check)return {...row,kind:'电影',audioEdition:{single:true,kind:row.kind,check}}
}
export function audioIdentity(f,row,ep,num){
 const proof=row?.audioEdition
 if(!proof)return !original.test(ep?.title)&&!dub.test(ep?.title)
 if(proof.single===true)return row.kind==='电影'&&typeof proof.check==='string'&&
  proof.check===singleProof(f,row,num,ep,proof.kind)&&!('other' in proof)&&!('dub' in proof)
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
// Only a lookup preference. Each subsequent result must qualify again.
const mediaHashes=new Map(Object.entries(hints.featureChecks||{}))
export const featureHints=new Set(mediaHashes.keys())
export function preferredFeature(row){
 const hash=mediaHashes.get(row?.subjectId)
 return !!hash&&Array.isArray(row?.episodes)&&row.episodes.some(e=>typeof e.url==='string'&&digest(e.url)===hash)
}
export const firstSeasonHints=new Set(hints.firstSeasons||[])
// These hints affect search order only. Two or more gap episodes had
// reachable playlist and segment metadata on a second network.
export const sampledSeries=new Set(hints.sampledSeries||[])
export const complementarySubjects=new Set([...hints.complement,...englishLeads,...featureHints,...firstSeasonHints,...sampledSeries])
export const audioLead=(id,num)=>num===251?englishLeads.has(id):originalLeads.has(id)||englishLeads.has(id)
