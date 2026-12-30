import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewedMovies,reviewedFilms} from './reviewed-films.mjs'
import {digest} from './rules.mjs'
import {newTarget} from './run.mjs'
import {needsReference,referenceChecks} from './pairing.mjs'
import {screenedStandby} from './standby.mjs'
const now=Date.parse('2026-12-30T21:24:11Z')
const f={id:'fe7040d5f0d47a011d24',title:'四季来信',year:'1961',kind:'电影',area:'英国',episodeCount:1,
 actors:'Eva Kit,Rose Rae,Jo Hope,Pam May',director:'Ernest Day'}
const ep={key:'1',title:'英语',url:'https://svip11.czzyplay.com/sample/427/index.m3u8'}
const l={provider:'41',url:'https://b2.bdzybf22.com/example/427/index.m3u8',state:'ok'}
const entry={key:'1',title:'正片',lines:[l]}
const row={externalId:'890',subjectId:'123456789',title:f.title,year:f.year,kind:'电影',area:f.area,audio:'英语',
 director:f.director,actors:f.actors,episodes:[ep]}
const pin={id:f.id,title:f.title,year:f.year,area:f.area,region:row.area,subject:row.subjectId,code:row.externalId,
 cast:['evakit','roserae','johope','pammay'],director:row.director,audio:row.audio,minutes:78,prior:4570,next:4571,primary:digest(l.url),backup:digest(ep.url)}
const checked=reviewedMovies([pin])
const fixture=()=>({catalog:{films:[f]},items:{[f.id]:[entry]},timings:{}})
const valid={ok:true,frameChecks:3,overlay:false,width:1280,height:720,duration:4571}
test('An unrated historical film needs two verified files and a complete cast match to its pin',()=>{
 const s=fixture(),cards=checked.needed(s,now),[q]=checked.choices(cards,[row],now,new Set())
 assert.equal(cards.length,1)
 assert.equal(q.x.id,'local-'+f.id)
 assert(!f.doubanId)
 assert(checked.agrees(f,entry,q,valid,4570))
 assert(!reviewedFilms.agrees(f,entry,q,valid,4570))
 assert(!screenedStandby(f,entry,q,valid,4570))
 assert.equal(newTarget(q).samples,3)
 assert(needsReference(q))
 const refs=referenceChecks(s,[q])
 assert.equal(refs.length,1)
 assert.equal(refs[0].minimum,3600)
 assert.equal(refs[0].l.url,l.url)
 assert(!checked.choices(cards,[row,row],now,new Set()).length)
 assert(!checked.choices(cards,[row],now,new Set([ep.url])).length)
})
test('Reviewed movie pins reject a wrong cast, year, site, version, dub, address or missing primary evidence',()=>{
 const cards=checked.needed(fixture(),now),[q]=checked.choices(cards,[row],now,new Set())
 for(const change of [{year:'1960'},{area:'美国'},{audio:'国语'},{title:'同名续作'},{actors:'Rose Rae,Jo Hope,Pam May'},
   {director:'Ernie Day'},{externalId:'556'},{subjectId:''},{kind:'剧集'},{genres:'短剧'},
   {episodes:[ep,ep]},{episodes:[{...ep,title:'国语'}]},{episodes:[{...ep,url:ep.url.replace('427','428')}]}]){
  assert.equal(checked.choices(cards,[{...row,...change}],now,new Set()).length,0)
 }
 for(const change of [{num:23},{group:'fill'},{reviewedMovie:false},{omittedSeason:true},{x:{...q.x,localId:'other'}}])
  assert(!checked.agrees(f,entry,{...q,...change},valid,4570))
 for(const wrong of [undefined,0,4566,4680,NaN])assert(!checked.agrees(f,entry,q,valid,wrong))
 for(const change of [{ok:false},{frameChecks:2},{overlay:true},{duration:4500},{height:240}]){
  assert(!checked.agrees(f,entry,q,{...valid,...change},4570))
 }
})
test('Already served, held or ambiguous films do not use a directory request',()=>{
 for(const change of [{doubanId:row.subjectId},{actors:'Eva Kit'},{rating:'3.8'},{area:'日本'},{episodeCount:2}]){
  assert(!checked.needed({...fixture(),catalog:{films:[{...f,...change}]}},now).length)
 }
 const s=fixture()
 for(const fresh of [{catalog:{films:[f,{...f,id:'other'}]}},{failedParts:{[pin.backup]:now}},{overlayHits:{[pin.backup]:now}},
   {probeRetry:{[pin.backup]:now+60000}},{pilotTopics:{[digest(checked.topic)]:now}},{catalog:{films:[f],cinema:{retry:{[f.id]:now}}}}]){
  assert(!checked.needed({...s,...fresh},now).length)
 }
 for(const lines of [[{...l,url:l.url.replace('427','428')}],[l,{...l,url:ep.url,provider:'251'}],[]])
  assert(!checked.needed({...s,items:{[f.id]:[{...entry,lines}]}},now).length)
})
