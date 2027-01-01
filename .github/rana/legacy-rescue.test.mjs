import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {rescue} from './legacy-rescue.mjs'
import {newTarget} from './run.mjs'
import {screenedStandby} from './standby.mjs'
const now=Date.parse('2027-01-01T14:00:00Z')
const f={id:'270404a81bc285ed9975',title:'功夫第一季',year:'2021',kind:'剧集',area:'美国',
 episodeCount:13,actors:'A,B',director:'C',alias:'少林和尚在美国',genres:'欧美剧'}
const entries=Array.from({length:13},(_,i)=>({key:String(i+1),title:'第'+String(i+1).padStart(2,'0')+'集',
 lines:[{provider:'10',state:'unknown',url:'https://example.org/old/'+i}]}))
const row={...f,externalId:'5807',subjectId:'30346946',audio:'英语',
 episodes:entries.map((e,i)=>({key:e.key,title:e.title,url:'https://svip11.czzyplay.com/fixture/'+i+'/index.m3u8'}))}
test('one approved season has thirteen unique selectors, different alternative addresses and measured TV runtimes',()=>{
 const {binding,parts}=JSON.parse(readFileSync(new URL('./legacy-rescue.json',import.meta.url)))
 assert.match(binding,/^[a-f0-9]{64}$/)
 assert.equal(parts.length,13)
 assert.equal(new Set(parts.flatMap(([a,b])=>[a,b])).size,26)
 for(const [a,b,t] of parts){
  for(const stamp of [a,b])assert.match(stamp,/^[a-f0-9]{64}$/)
  assert(Number.isSafeInteger(t)&&t>=2400&&t<2600)
 }
})
test('unverified season, changed episodes and competing IDs cannot enter local recovery',()=>{
 const s={catalog:{films:[f]},items:{[f.id]:entries}}
 assert.deepEqual(rescue.needed(s,now),[])
 const cards=[{f,code:'5807',entries,gaps:[0,1]}]
 for(const rows of [[],[row],[row,row],[{...row,year:'1972'}],[{...row,episodes:row.episodes.slice(1)}]]){
  assert.deepEqual(rescue.choices(cards,rows,now,new Set()),[])
 }
 s.catalog.films.push({...f,id:'two',doubanId:row.subjectId})
 assert.deepEqual(rescue.needed(s,now),[])
})
test('legacy recovery checks three frames independently even on the last episode',()=>{
 const q={x:{id:'local-'+f.id,localId:f.id,title:f.title,tv:true,year:f.year,film:{id:f.id}},group:'standby',
  ep:row.episodes[12],num:251,row,at:now}
 assert.equal(newTarget(q).samples,2)
 const trial={...q,legacyRescue:true}
 assert.equal(newTarget(trial).samples,3)
 assert(!screenedStandby(f,entries[12],trial,{ok:true,frameChecks:3,duration:2546,width:1920,height:1080,adSignals:0,ms:25,overlay:false}))
 assert(!rescue.agrees(undefined,entries[12],trial))
})
