import test from 'node:test'
import assert from 'node:assert/strict'
import {firstSeason,firstSeasonCheck,completeSeason,firstSeasonRelease} from './season-identity.mjs'
import {digest,standbyProviders} from './rules.mjs'
import {needsReference,referenceChecks} from './pairing.mjs'
import {trialRows,screenedStandby} from './standby.mjs'
import {newTarget} from './run.mjs'
const now=Date.parse('2026-12-30T20:00:00Z')
const provider=standbyProviders.find(p=>p.line===251)
const ok={ok:true,width:1920,height:1080,duration:3010,frameChecks:3,overlay:false,adSignals:0,ms:235}
function fixture(){
 const id='a'.repeat(20)
 const f={id,doubanId:'80123456',title:'测试剧情 第一季',year:'2021',kind:'剧集',area:'美国',genres:'剧情',
   actors:'演员甲,主演乙,演员丙',episodeCount:3,verified:3}
 const eps=[1,2,3].map(i=>({title:'第0'+i+'集',key:String(i),url:'https://svip11.czzyplay.com/test-series/'+i+'/index.m3u8'}))
 const episodes=eps.map(t=>({title:t.title,key:t.key,lines:[{provider:'23',state:'ok',url:'https://hd.kuktxu.com/season/'+t.key+'/index.m3u8'}]}))
 const s={catalog:{films:[f]},items:{[id]:episodes},timings:{},retry:{},misses:{}}
 const row={title:'测试剧情',year:f.year,kind:'剧集',area:'美国,英国',actors:'演员甲,演员丙,演员丁',genres:'剧情',
  externalId:'553020',subjectId:f.doubanId,episodes:eps}
 return {s,f,row,episodes,trial:()=>trialRows(s,f,provider,row,now,new Set())}
}
test('An omitted first season must match the subject, region, cast, year and all episode numbers',()=>{
 const {s,f,row,episodes,trial}=fixture()
 assert(firstSeason(f,row))
 assert(completeSeason(f,row,now))
 assert(firstSeasonRelease(f,row,251,now))
 assert(!firstSeasonRelease(f,row,25,now))
 assert(!firstSeasonRelease({...f,title:'测试剧情 第二季'},row,251,now))
 assert(!firstSeasonRelease({...f,episodeCount:4},row,251,now))
 for(const m of [{subjectId:undefined},{subjectId:'11111111'},{area:'日本'},{year:'2022'},{actors:'演员甲,未知,其它'},{externalId:'45a'},
  {title:'测试剧情 第二季'},{title:'测试剧情 新版'},{kind:'电影'}]){
  assert(!firstSeasonRelease(f,{...row,...m},251,now))
  assert.equal(trialRows(s,f,provider,{...row,...m},now,new Set()).length,0)
 }
 const parts=trial()
 assert.equal(parts.length,3)
 for(const q of parts){
  assert(q.omittedSeason)
  assert(needsReference(q))
  assert.equal(newTarget(q).samples,3)
  assert(screenedStandby(f,episodes[Number(q.ep.key)-1],q))
 }
 assert.equal(referenceChecks(s,parts).length,3)
 s.timings[digest(episodes[0].lines[0].url)]=3100
 assert.equal(referenceChecks(s,parts).length,2)
})
test('Partial, duplicated, reordered, special or stale first seasons cannot pass as full runs',()=>{
 const {f,row,trial}=fixture(),eps=row.episodes
 const q=trial()[1];assert(q)
 for(const changed of [eps.slice(0,2),eps.slice().reverse(),[eps[0],eps[0],eps[2]],eps.map((e,i)=>i===1?{...e,url:eps[0].url}:e),
  eps.map((e,i)=>i===2?{...e,title:'特别篇'}:e)]){
  assert(!firstSeasonRelease(f,{...row,episodes:changed},251,now))
  assert(!firstSeasonCheck(f,{...q,row:{...row,episodes:changed}},ok,3000))
 }
 assert.equal(q.ep.key,'2')
 assert(firstSeasonCheck(f,q,ok,3000))
 for(const delta of [{ep:{...q.ep,url:eps[0].url}},{ep:{...q.ep,title:'另一集'}},{omittedSeason:false},
  {num:25},{group:'pair'},{x:{...q.x,title:'测试剧情 第二季'}}])assert(!firstSeasonCheck(f,{...q,...delta},ok,3000))
})
test('A matching first season still needs three clear frames, a primary duration and independent origin',()=>{
 const {f,episodes,trial}=fixture(),q=trial()[1],ep=episodes[1];assert(q)
 assert(screenedStandby(f,ep,q,ok,3000))
 assert(!screenedStandby(f,ep,{...q,omittedSeason:false},ok,3000))
 for(const bad of [{ok:false},{duration:Infinity},{duration:3151},{duration:2849},{overlay:true},{frameChecks:2},{width:160}])
  assert(!screenedStandby(f,ep,q,{...ok,...bad},3000))
 for(const time of [undefined,0,899,NaN,Infinity,3600])assert(!screenedStandby(f,ep,q,ok,time))
 ep.lines[0].provider='251'
 assert(!screenedStandby(f,ep,q,ok,3000))
})
test('Normal explicit seasons keep their own rules and do not require a synthetic suffix',()=>{
 const {row,trial}=fixture()
 row.title+=' 第一季'
 const candidates=trial()
 assert.equal(candidates.length,3)
 assert(candidates.every(t=>!t.omittedSeason))
})
