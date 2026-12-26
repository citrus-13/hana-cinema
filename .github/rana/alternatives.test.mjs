import test from 'node:test'
import assert from 'node:assert/strict'
import {alternatives,durationMatches,candidatePassed,preferMeasured} from './alternatives.mjs'
import {digest} from './rules.mjs'
const now=Date.parse('2026-12-10T12:00Z')
const movie={title:'山间小路',year:'2026',tv:false,id:'99887632',rate:'7.1'}
const first={x:movie,num:8,ep:{key:'1',title:'正片',url:'https://bfikuncdn.com/demo/a.m3u8'},
 row:{title:movie.title,subjectId:movie.id,kind:'电影',year:movie.year}}
const other={...first,num:15,ep:{...first.ep,url:'https://vod1.maowushi.com/demo/b.m3u8'}}
const spare={...other,ep:{...other.ep,url:'https://vod2.maowushi.com/demo/c.m3u8'}}
const good={ok:true,width:1920,height:1080,duration:5400,ms:200,adSignals:0}
const s=()=>({catalog:{board:{movie:[movie],showing:[],fresh:[],tv:[],top250:[]},films:[]},items:{},queue:[first,other,spare]})
const pick=(state,report=first,limit=8,r={ok:false})=>alternatives(state,[{q:report,r}],now,limit)
test('Same pass tries one different provider after a failed, lower quality or interrupted movie',()=>{
 for(const r of [{ok:false},{...good,width:1280,height:720},{...good,adSignals:3},{...good,overlay:true}])
  assert.deepEqual(pick(s(),first,8,r),[other])
 assert.deepEqual(pick(s(),first,0),[])
 assert.deepEqual(pick({...s(),queue:[first,{...first,ep:{...first.ep,url:first.ep.url.replace('a.m3u8','b.m3u8')}}]}),[])
 const state=s();state.failedParts={[digest(other.ep.url)]:now}
 assert.deepEqual(pick(state),[spare])
})
test('No change of subject, series, episode, paid status, year or allowed source',()=>{
 for(const change of [{x:{...movie,id:'90909090'}},{x:{...movie,tv:true}},{x:{...movie,title:'下一部'}},
  {x:{...movie,year:'2025'}},{row:{...other.row,kind:'剧集'}},{row:{...other.row,year:'2025'}},
  {row:{...other.row,subjectId:'99887633'}},{row:{...other.row,genres:'短剧'}},{row:{...other.row,title:'付费专享版'}},
  {ep:{...other.ep,key:'2'}},{ep:{...other.ep,url:'https://outside.example/test.m3u8'}},
  {ep:{...other.ep,title:'预告片'}}])
  assert.deepEqual(pick({...s(),queue:[{...other,...change}]}),[])
})
test('No extra mirror request for a successful HD episode, keep a second source for a new movie',()=>{
 const make=q=>({...q,x:{...q.x,tv:true},row:{...q.row,kind:'剧集',area:'美国'},ep:{...q.ep,title:'第01集'}})
 assert.deepEqual(pick({...s(),queue:[make(other)]},make(first),8,good),[])
 assert.deepEqual(pick(s(),first,8,good),[other])
 assert.deepEqual(alternatives(s(),[{q:first,r:good},{q:other,r:good}],now,8),[])
})
test('Cited runtimes reject trailers and wrong cuts, but allow a regular TV broadcast slot',()=>{
 assert(durationMatches({...first,minutes:[90]},5400))
 assert(!durationMatches({...first,minutes:[90]},4000))
 assert(!durationMatches({...first,minutes:[0,Infinity]},5400))
 assert(durationMatches({...first,x:{...movie,tv:true},minutes:[60]},42*60))
 assert(!durationMatches({...first,x:{...movie,tv:true},minutes:[45]},13*60))
 assert(!candidatePassed({q:first,r:{...good,overlay:true}}))
 assert(!candidatePassed({q:first,r:{...good,duration:81}}))
})
test('Prefer measured clean HD, preserve a useful fallback only when no clean HD version passed',()=>{
 const a={q:first,r:{...good,adSignals:3}},b={q:other,r:good},c={q:spare,r:{...good,width:3840,height:2160}}
 assert.deepEqual(preferMeasured([a,b,c]),[c,b])
 assert.deepEqual(preferMeasured([a,{q:other,r:{ok:false}}]),[a])
 assert.deepEqual(preferMeasured([{q:other,r:{...good,overlay:true}}]),[])
})

import {overlayHolds,rememberFailures} from './coverage.mjs'
import {backlog} from './backlog.mjs'
test('Confirmed banners stay out for 14 days while a failed OCR worker is retried',()=>{
 const state=s(),day=86400000
 rememberFailures(state,[{q:first,r:{ok:false,overlay:true}},{q:other,r:{ok:false,error:'screenUnavailable'}},
  {q:spare,r:{ok:false,error:'buffer'}}],now)
 const id=digest(first.ep.url)
 assert.deepEqual(state.overlayHits,{[id]:now})
 assert(!state.failedParts[digest(other.ep.url)])
 assert.equal(state.failedParts[digest(spare.ep.url)],now)
 assert.deepEqual(overlayHolds({...state.overlayHits,unsafe:now,[digest('future')]:now+2*day},now+day),{[id]:now})
 assert.deepEqual(overlayHolds(state.overlayHits,now+14*day),{})
 const large=Object.fromEntries(Array.from({length:2005},(_,i)=>[digest(String(i)),now]))
 assert.equal(Object.keys(overlayHolds(large,now)).length,2000)
})
test('One near-complete search also considers missing seasons, even after a season gap',()=>{
 const state=s()
 state.episodeTotals={}
 for(const [i,n] of [1,2,3,4].entries()){
  const id=String(99201210+n)
  const title='海岛追踪 第'+'一二三四'[i]+'季'
  state.catalog.films.push({doubanId:id,id,title,kind:'剧集',area:'美国',rating:'7.6',year:'2023'})
  state.episodeTotals[id]=8
  const count=[7,0,1,8][i]
  state.items[id]=Array.from({length:count},(_,j)=>({key:String(j+1),title:'第'+(j+1)+'集',lines:[{state:'ok',url:first.ep.url}]}))
 }
 const choices=backlog(state,now,false).queries.get('海岛追踪')
 assert.equal(state.finishAfter,'99201211')
 assert.deepEqual([...choices.keys()],['99201211','99201212','99201213'])
 assert.equal(choices.get('99201211').keys.size,7)
})
