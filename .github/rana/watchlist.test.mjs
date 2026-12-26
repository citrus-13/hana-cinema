import test from 'node:test'
import assert from 'node:assert/strict'
import {expandWatchlist,watchQueries,watchMatch,pagesFor,readWatchlist,recoverWatchlist,checkedSubject} from './watchlist.mjs'
import {groupRequests,discover} from './discovery.mjs'
import {plan} from './rules.mjs'
import {resultNew} from './run.mjs'
const now=Date.parse('2026-12-20T00:00:00Z')
const movie={id:'99882311',rate:'7.6',title:'河边的蓝屋',year:'2026',tv:false}
const tv={id:'99716577',rate:'7.8',title:'林下人家 第一季',year:'2026',tv:true}
const entry=x=>({id:x.id,title:x.title,rate:x.rate,url:'https://movie.douban.com/subject/'+x.id+'/'})
const doc=x=>({id:x.id,type:x.tv?'tv':'movie',title:x.title,year:x.year,is_released:true,
 rating:{value:Number(x.rate),max:10},countries:['加拿大'],actors:[{name:'方云'},{name:'李河'}],genres:['剧情'],
 durations:[x.tv?'45分钟':'90分钟'],pubdate:['2026-02-01(加拿大)'],original_title:x.tv?'Forest Season 1':'Blue Cabin',...(x.tv?{episodes_count:3}:{})})
const state=()=>({catalog:{board:{movie:[],fresh:[],tv:[],showing:[],top250:[]},films:[]},items:{},queue:[],retry:{},misses:{},timings:{}})
const wait=async()=>{}
const fake=async u=>{
 let url=new URL(u)
 if(url.pathname==='/j/search_subjects')return {subjects:[entry(url.searchParams.get('type')==='tv'?tv:movie)]}
 if(url.pathname.endsWith(movie.id))return doc(movie)
 if(url.pathname.endsWith(tv.id))return doc(tv)
 throw Error('unexpected subject')
}
const ep={key:'1',title:'正片',url:'https://bfikuncdn.com/demo/blue.m3u8'}
const row={title:'Blue Cabin',year:'2026',kind:'电影',subjectId:movie.id,episodes:[ep],area:'加拿大'}
test('Additional rankings rotate 51 through 250 without altering any display chart',async()=>{
 const s=state(),before=structuredClone(s.catalog),stats={}
 const cycle=Array.from({length:16},(_,i)=>pagesFor(i))
 assert.equal(new Set(cycle.flatMap(a=>a.map(e=>e.url))).size,24)
 assert(cycle.flat().every(x=>x.start>=50&&x.start<=200&&x.start%50===0))
 const result=await expandWatchlist(s,{},stats,now,{get:fake,wait})
 assert.deepEqual(result.map(t=>t.id),[movie.id,tv.id])
 assert.deepEqual(before,s.catalog)
 assert.equal(stats.watch.verified,2)
 const queries=watchQueries(result,0)
 assert(queries.has('河边的蓝屋')&&queries.has('Blue Cabin')&&queries.has('林下人家'))
 assert.deepEqual(await expandWatchlist(s,{},stats,now+3600000,{get:fake,wait}),[])
 assert.equal(stats.watch.lookups,0)
 assert.equal((await expandWatchlist(s,{},stats,now+2*86400000,{get:fake,wait})).length,2)
})
test('Cache entries are only title hints and are rechecked after a manual site update',async()=>{
 const old=state(),base=state()
 old.catalog.films.push({...movie,kind:'电影',doubanId:movie.id,rating:movie.rate,verified:1,poster:'https://invalid.example/path'})
 old.items.bad=[{lines:[{url:'https://invalid.example/private'}]}]
 old.watchlist={entries:[{...tv,seen:now-29*86400000},{...tv,title:'https://invalid.example',seen:now},{...movie,rate:'4.9',seen:now}]}
 base.watchlist=recoverWatchlist(old,base,now)
 assert.equal(base.watchlist.entries.length,1)
 assert.equal(base.watchlist.entries[0].carry,true)
 assert(!JSON.stringify(base.watchlist).includes('http'))
 assert.equal((await expandWatchlist(base,{}, {},now,{get:fake,wait}))[0].id,movie.id)
 assert.equal(base.catalog.films.length,0)
 const entries=Array.from({length:800},(_,i)=>({...movie,id:String(100000+i),tv:!!(i%2),seen:now}))
 assert(readWatchlist({round:-1,entries},now).entries.length<=520)
 assert.equal(readWatchlist({round:-1},now).round,0)
})
test('Paid, low-rated, wrong, future and unconfirmed shows cannot enter through a chart extension',()=>{
 for(const patch of [{rating:{value:4.9}},{rating:{value:11}},{is_released:false},{is_released:null},
  {id:movie.id},{year:'2023'},{type:'movie'},{episodes_count:401},{episodes_count:0},{episodes_count:1},
  {genres:['微短剧']},{genres:['音乐会']},{countries:['中国大陆']},{countries:['西班牙']},{countries:[]},
  {pubdate:['2027-01-01']},{durations:['9分钟']},{title:'同名剧 第二季'}])
   assert.equal(checkedSubject(tv,{...doc(tv),...patch},now),undefined,JSON.stringify(patch))
 const paid={...movie,title:'付费专享版'}
 assert(!checkedSubject(paid,doc(paid),now))
 assert(!checkedSubject({...movie,year:'2019'},doc({...movie,year:'2019'}),now))
})
test('Alternative title needs identical subject, release year, medium and a single feature',()=>{
 const x=checkedSubject(movie,doc(movie),now)
 assert.equal(watchMatch(row,x).title,x.title)
 assert.equal(row.title,'Blue Cabin')
 for(const patch of [{subjectId:''},{subjectId:tv.id},{year:'2025'},{title:'Blue Cabin 2'},{kind:'剧集'},{episodes:[ep,ep]},{title:'会员专享'}])
  assert(!watchMatch({...row,...patch},x))
})
test('An omitted first season needs matching cast and complete episode numbering',()=>{
 const x=checkedSubject(tv,doc(tv),now)
 const series={...row,kind:'剧集',subjectId:tv.id,actors:'方云,李河',title:'林下人家',
   episodes:[1,2,3].map(n=>({...ep,key:String(n),title:'第'+n+'集'}))}
 assert.equal(watchMatch(series,x).episodes.length,3)
 for(const patch of [{area:'中国大陆'},{title:'林下人家 第二季'},{actors:'李河,李河'},{episodes:series.episodes.slice(1)}])
   assert(!watchMatch({...series,...patch},x))
})
test('An inaccessible page stops this pass, preserving titles without a destructive edit',async()=>{
 const s=state(),stats={}
 s.watchlist={round:1,entries:[{...tv,seen:now}]}
 let calls=0
 const list=await expandWatchlist(s,{},stats,now,{wait,get:async()=>{calls++;throw Error('offline')}})
 assert.equal(calls,1);assert.equal(stats.watch.errors,1);assert.deepEqual(list,[])
 assert.equal(s.watchlist.entries[0].id,tv.id)
 const snapshot=structuredClone(s)
 assert.deepEqual(await expandWatchlist(s,{dry:true},{},now,{get:fake,wait}),[])
 assert.deepEqual(s,snapshot)
})
test('Only a matching public ranking link can initiate subject verification',async()=>{
 const stats={},s=state()
 const lines=[{...entry(movie),url:'https://wrong.example/foo'},{...entry(movie),rate:'4.9'},
   {...entry(movie),id:'../test'},{...entry(movie),title:'测试 预告片'}]
 const list=await expandWatchlist(s,{},stats,now,{get:async()=>({subjects:lines}),wait})
 assert.deepEqual(list,[]);assert.equal(stats.watch.lookups,0)
})
test('One network read can serve different searches and preserve both seasons',()=>{
 const jobs=[{mode:'latest',page:1},{mode:'latest',page:2},{mode:'search',query:'林下人家',target:tv},{mode:'search',query:'林下人家',family:{}},{mode:'search',query:'林下人家',watch:new Map()}]
 const groups=groupRequests(jobs)
 assert.equal(groups.length,3);assert.deepEqual(groups[2],jobs.slice(2))
})
test('Discovery through the original title is staged once, with a timed feature required before publication',async()=>{
 const s=state(),stats={feedErrors:0}
 let hits=0
 await discover(s,plan('discover'),stats,now,{wait,get:fake,lookupSubject:async()=>null,
  fetcher:async(p,task)=>{if(p.line===8&&task.query==='Blue Cabin'){hits++;return [row]}return []}})
 assert.equal(hits,1);assert.equal(s.queue.length,1);assert.equal(stats.watch.candidates,1)
 const q=s.queue[0]
 assert.equal(q.x.title,movie.title);assert.deepEqual(q.minutes,[90]);assert.equal(s.catalog.films.length,0)
 const r={ok:true,width:1920,height:1080,duration:5400,ms:200,adSignals:0}
 for(const patch of [{duration:3750},{ok:false},{overlay:true}])resultNew(s,[{q,r:{...r,...patch}}],{},now)
 assert.equal(s.catalog.films.length,0)
 resultNew(s,[{q,r}],{added:0,episodes:0,upgraded:0,newLines:0},now)
 assert.equal(s.catalog.films[0].doubanId,movie.id)
 assert(!('watchlist' in s.catalog))
})
test('Original-language titles need a verified season, credits and matching identity',()=>{
 const x={...checkedSubject(tv,doc(tv),now),aliases:['Forest Season 1','Forest','Forest Season 2']}
 const series={...row,kind:'剧集',subjectId:tv.id,actors:'方云,李河',title:'Forest Season 1',
   episodes:[1,2,3].map(n=>({...ep,key:String(n),title:'第'+n+'集'}))}
 assert.equal(watchMatch(series,x).title,x.title)
 assert.equal(watchMatch({...series,title:'Forest'},x).episodes.length,3)
 for(const patch of [{title:'Forest Season 2'},{title:'Forest',episodes:series.episodes.slice(1)},
    {actors:'方云,方云'},{title:'Forest S1'},{year:'2024'},{subjectId:''}])
  assert(!watchMatch({...series,...patch},x))
 assert(!watchMatch({...series,title:'Forest'},{...x,title:'林下人家 第二季'}))
 assert.equal(series.title,'Forest Season 1')
})
