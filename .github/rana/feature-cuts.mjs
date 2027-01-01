import {readFileSync} from 'node:fs'
import {digest,acceptable,mediaOK,onHold,flagged,episodeEligible} from './rules.mjs'
import {readyRoutes,paidRelease,distinctOrigin} from './coverage.mjs'
import {excluded} from './selection.mjs'

// A few release names include an alternate title, audio label or the
// distributor's subtitle. Bind the exact public listing and credits. No
// fuzzy title comparison, trimming suffixes or accepting arbitrary dubs.
const rows=JSON.parse(readFileSync(new URL('./feature-cuts.json',import.meta.url)))
// The festival year differs from the later theatrical release year on
// this card. The exact film, director, credits and address are still required.
const festival=a=>a.site===27&&a.code==='144153'&&a.subject==='33432655'
// The BIFAN listing supplies the 123-minute reference. This runtime
// cannot substitute for the live primary measurement in verified().
const chaser=a=>a.site===27&&a.code==='150794'&&a.subject==='3006309'&&
 a.title==='追击者'&&a.label==='追击者 추격자'&&a.seconds===7341&&a.reference===7380
// Arrow lists an original English track. Only this listing has an
// independently checked audio label despite missing country information.
const ludwig=a=>a?.site===251&&a.code==='106458'&&a.subject==='1428007'&&
 a.title==='路德维希'&&a.label===a.title&&a.seconds===14151&&a.reference===14210
export function featureCuts(records){
 const index=new Map()
 for(const a of records){
  const key=a.site+'|'+a.code
  if(index.has(key)||![8,15,23,251].includes(a.site)&&!festival(a)&&!chaser(a)&&!(a.site===27&&a.subject==='36988706'&&a.code==='157896')||!/^[1-9]\d{0,11}$/.test(a.code)||
    !/^[1-9]\d{4,9}$/.test(a.subject)||!a.title||!a.label||a.title===a.label&&!ludwig(a)||
    ![a.pin,a.main].every(v=>/^[a-f0-9]{64}$/.test(v))||
    ![a.seconds,a.reference].every(v=>Number.isSafeInteger(v)&&v>=3600&&v<28800)||
    Math.abs(a.seconds-a.reference)>120)throw Error('Invalid reviewed feature metadata')
  index.set(key,a)
 }
 const lookup=(site,row)=>index.get(site+'|'+row?.externalId)
 function agrees(f,site,row,ep){
  const a=lookup(site,row)
  if(!a||!f||a.site!==site||a.code!==row.externalId||a.subject!==f.doubanId||a.subject!==row.subjectId||
    a.title!==f.title||a.label!==row.title||
    (festival(a)?f.year!=='2021'||row.year!=='2020':f.year!==row.year)||f.credit||f.kind!=='电影'||
    f.episodeCount!==1||ep?.key!=='1'||!['电影','动漫'].includes(row.kind)||
    row.kind==='动漫'&&(!/动画|动漫/.test(f.genres)||!/动画|动漫/.test(row.genres))||
    excluded(f)||excluded(row)||paidRelease(f)||paidRelease(row)||paidRelease(ep)||
    !episodeEligible(f,ep)||!mediaOK(ep.url,site)||onHold(ep.url)||flagged(f,ep)||
    !acceptable({...row,episodes:[ep]},site))return false
  if(row.episodes!==undefined&&(!Array.isArray(row.episodes)||row.episodes.length!==1||
    row.episodes[0]?.key!==ep.key||row.episodes[0]?.title!==ep.title||row.episodes[0]?.url!==ep.url))return false
  return a.pin===digest(JSON.stringify([f.id,f.doubanId,f.kind,f.year,f.title,f.area,f.actors,f.director,
   site,row.externalId,row.subjectId,row.kind,row.year,row.title,row.area,row.actors,row.director,row.audio,row.genres,
   ep.key,ep.title,ep.url]))
 }
 function verified(f,entry,q,r,prior){
  const a=lookup(q.num,q.row)
  if(!a||q.group!==(q.num===251?'standby':'pair')||!agrees(f,q.num,q.row,q.ep)||entry?.key!=='1'||
    q.x?.tv!==false||q.x.id!==a.subject||q.x.title!==f.title||q.x.year!==f.year||
    q.num===251&&!q.row.audioEdition?.single)return false
  const lines=readyRoutes(entry,f)
  return lines.length===1&&digest(lines[0].url)===a.main&&distinctOrigin(lines[0],{provider:q.num,url:q.ep.url})&&
   r?.ok===true&&r.overlay===false&&r.frameChecks===3&&r.width>=640&&r.height>=360&&
   Number.isFinite(r.duration)&&Math.abs(r.duration-a.seconds)<=3&&Number.isFinite(prior)&&prior>=3600&&
   Math.abs(prior-a.reference)<=a.reference*.05&&Math.abs(prior-r.duration)<=prior*.05
 }
 function originalEnglish(f,site,row,ep){
  return ludwig(lookup(site,row))&&ep?.title==='英语'&&row?.audio==='英语'&&row.area==='其它'&&
   f?.year==='1973'&&row.director===f.director&&agrees(f,site,row,ep)
 }
 return {lookup,agrees,verified,originalEnglish}
}
export const cuts=featureCuts(rows)
