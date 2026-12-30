import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {digest} from './rules.mjs'
import {reviewedSeries,localTiming,localEditions} from './local-editions.mjs'
import {needsReference} from './pairing.mjs'
import {newTarget} from './run.mjs'
import {lookupTerm} from './standby.mjs'

const cast='演员甲,演员乙,演员丙,演员丁,演员戊'
const f={title:'山间故事第一辑',id:'00112233445566778899',year:'2024',kind:'剧集',area:'日本',actors:cast}
const row={title:'山间故事 第一季',externalId:'4591',year:'2024',kind:'剧集',area:'日本',actors:cast,subjectId:'9999998'}
const ep={key:'2',title:'第02集',url:'https://test.example/media/2/index.m3u8'}
const line={provider:'15',state:'ok',url:'https://original.example/season/2/index.m3u8'}
const original={key:'2',lines:[line]}
const copy=digest(JSON.stringify([22,row.externalId,row.title,row.year,row.kind,row.subjectId,ep.key,ep.title,ep.url]))
const rec={id:f.id,title:f.title,term:'山间故事',year:f.year,area:f.area,subject:row.subjectId,size:10,parts:[['2',digest(line.url),22,copy]]}
const index=reviewedSeries([rec]),binding=index.binding(22,row,ep)
test('A reviewed season checks both exact routes, identity and the precise part again',()=>{
 assert(binding)
 const same=(a=f,b=original,c=row,d=ep,n=22)=>index.same(binding,a,b,c,d,n)
 assert(same())
 assert(!same({...f,doubanId:rec.subject}))
 for(const update of [{id:'modified'},{title:'同名电影'},{year:'2014'},{area:'泰国'},{kind:'电影'},{actors:'演员甲,演员乙,演员丙,演员丙'}]){
  assert(!same({...f,...update}))
 }
 for(const change of [{subjectId:'9999999'},{kind:'电影'},{year:'2026'},{externalId:'4581'},{alias:'VIP'},{area:'法国'},{actors:'演员甲,演员乙,未知,不详'}]){
  assert(!same(f,original,{...row,...change}))
 }
 for(const change of [{title:'第02集完结'},{key:'5'},{url:ep.url+'?copy=1'}]){
  assert(!index.binding(22,row,{...ep,...change}))
  assert(!same(f,original,row,{...ep,...change}))
 }
 assert(!same(f,{...original,key:'4'}))
 assert(!same(f,{...original,lines:[{...line,state:'failed'}]}))
 assert(!same(f,{...original,lines:[{...line,url:line.url+'?copy=1'}]}))
 assert(!same(f,{...original,lines:[line,{...line,provider:'22',url:ep.url}]}))
 assert(!same(f,original,row,ep,8))
})
test('Legacy release maps reject ambiguous, invalid, contradictory and duplicate entries',()=>{
 assert.throws(()=>reviewedSeries([rec,rec]))
 for(const change of [{term:''},{id:''},{size:1},{year:'0'},{area:''},{subject:'none'},{parts:[...rec.parts,...rec.parts]},
  {parts:[['9',digest('test'),99,copy]]},{parts:[['11',digest('other'),22,copy]]},{parts:[['2','',22,copy]]}]){
  assert.throws(()=>reviewedSeries([{...rec,...change}]))
 }
})
test('Confirmed historical spellings can only change a lookup for that exact local card',()=>{
 const list=JSON.parse(readFileSync(new URL('./local-editions.json',import.meta.url)))
 assert(list.length>0)
 for(const x of list){
  const item={localId:x.id,tv:true,title:x.title,year:x.year}
  assert.equal(lookupTerm(item),x.term)
  for(const change of [{tv:false},{localId:''},{year:'2022'},{title:'另一部'}])assert(!localEditions.term({...item,...change}))
  for(const part of x.parts)assert.equal(part.length,4)
 }
})
test('Alternate episode needs a real primary duration, comparable length and three frame samples',()=>{
 const q={x:{id:'local-'+f.id,tv:true},ep,localEdition:true,num:22}
 assert(needsReference(q))
 assert.equal(newTarget(q).samples,3)
 assert(localTiming({duration:2650,frameChecks:3},2700))
 for(const prior of [undefined,0,800,5400,Infinity,NaN])assert(!localTiming({duration:2700,frameChecks:3},prior))
 for(const duration of [500,2450,3000,NaN,Infinity])assert(!localTiming({duration,frameChecks:3},2700))
 assert(!localTiming({duration:2700,frameChecks:2},2700))
})
