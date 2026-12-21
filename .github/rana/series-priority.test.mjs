import test from 'node:test'
import assert from 'node:assert/strict'
import {overseas,dramaOrder,seriesWindow} from './series-priority.mjs'
import {coveragePlan,pick,continuations} from './coverage.mjs'
import {seasonsToScan} from './season-backfill.mjs'
import {searchCursors} from './state.mjs'
import {regular} from './run.mjs'
import {charts} from './rules.mjs'
const now=Date.parse('2026-12-21T06:00:00Z')
const film=(id,area)=>({id:String(1000+id),title:'故事'+id+' 第一季',kind:'剧集',area,year:'2021',
 doubanId:String(100000+id),verified:1,episodeCount:2})
const films=Array.from({length:60},(_,i)=>film(i,i<30?'中国大陆':'美国 / 英国'))
const state=()=>({catalog:{films,board:Object.fromEntries(charts.map(k=>[k,[]]))},
 items:Object.fromEntries(films.map(f=>[f.id,['1','2'].map(key=>({key,title:'第'+key+'集',lines:[
  {url:'https://hd.kuktxu.com/play/'+f.id+key+'/index.m3u8',provider:'23',state:key==='1'?'ok':'unknown',checkedAt:key==='1'?now:0}]}))])),
 misses:{},queue:[]})
test('overseas drama uses production country, not audio, unknown origin or movie titles',()=>{
 for(const area of ['英国 / 爱尔兰','美国,英国','法国','韩国','Japan','South Korea','泰国 / 中国大陆','意大利'])assert(overseas(film(1,area)))
 for(const area of ['中国大陆','China','中国台湾','中国香港','其它','普通话','',undefined])assert(!overseas({...film(1,area),language:'英语'}))
 assert(!overseas({...film(1,'美国'),kind:'电影'}))
})
test('overseas and ordinary follow-up scans resume independently even after a manual release',()=>{
 const s=state(),before=seasonsToScan(s,now,10)
 assert.equal(before.selected.filter(t=>overseas(t.first)).length,8)
 const cursors=searchCursors(before.positions)
 assert.deepEqual(cursors,before.positions)
 const after=seasonsToScan({...s,...cursors},now+86400000,10)
 assert.equal(new Set([...before.selected,...after.selected].map(t=>t.key)).size,20)
 assert.equal(coveragePlan(s,now,true).follow.filter(overseas).length,8)
 assert.equal(regular(s,{},now).filter(t=>overseas(t.film)).length,20)
 assert.equal(seriesWindow({},'seasonAfter',films.slice(0,8),10,t=>t,t=>t.id).selected.length,8)
 assert.equal(seriesWindow({},'seasonAfter',films.slice(28,38),10,t=>t,t=>t.id).selected.length,10)
})
test('prioritize overseas within scripted slots, retain movie and variety positions and missing-before-mirror',()=>{
 const [local,world]=[films[0],films[30]]
 const movie={kind:'电影'},show={kind:'综艺'}
 assert.deepEqual(dramaOrder([local,movie,show,world],t=>t),[world,movie,show,local])
 const q=(f,key)=>({row:{...f,subjectId:f.doubanId},x:{id:f.doubanId,tv:true,year:f.year},
  group:'missing',ep:{key,title:'第'+key+'集',url:'https://hd.kuktxu.com/play/'+f.id+key+'/index.m3u8'}})
 const s=state()
 s.queue=[q(local,'2'),q(world,'2'),q(local,'3'),q(world,'3')]
 assert.equal(pick(s.queue,1,s)[0].x.id,world.doubanId)
 assert.equal(pick([q(world,'1'),q(local,'2')],1,s)[0].x.id,local.doubanId)
 assert.equal(continuations(s,s.queue.slice(0,2),1,now)[0].x.id,world.doubanId)
})
