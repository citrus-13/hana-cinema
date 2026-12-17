import test from 'node:test'
import assert from 'node:assert/strict'
import {moviesToScan,movieRow,confirmedMovie} from './movie-backfill.mjs'
import {discover,takeCandidates} from './discovery.mjs'
import {resultNew} from './run.mjs'
import {charts} from './rules.mjs'
import {recommendNext} from '../../next-in-series.mjs'
const now=Date.parse('2026-12-17T14:00:00Z')
const first={id:'a',title:'示例电影',year:'2015',kind:'电影',actors:'张一,张二',director:'张三',episodeCount:1,doubanId:'500001',verified:2}
const ep={title:'正片',key:'1',url:'https://hn.bfvvs.com/feature/3/index.m3u8'}
const row={...first,subjectId:'500003',title:'示例电影3：归来',year:'2023',episodes:[ep]}
const subject={id:row.subjectId,title:row.title,year:row.year,rate:'8.2',tv:false}
const make=(films=[first])=>({catalog:{board:Object.fromEntries(charts.map(k=>[k,[]])),films},items:Object.fromEntries(films.map(f=>[f.id,[{key:'1',title:'正片',lines:[{state:'ok',url:'https://example.com/'+f.id+'.mp4'}]}]])),queue:[],retry:{},timings:{}})
const seed=f=>moviesToScan(make([f]),now).selected[0]
test('rotates distinct verified first films separately from seasons',()=>{
 const list=Array.from({length:6},(_,i)=>({...first,id:'f'+i,doubanId:'70000'+i,title:'系列'+String.fromCharCode(65+i)}))
 const s=make(list),a=moviesToScan(s,now)
 assert.equal(a.eligible,6)
 s.movieAfter=a.selected.at(-1).key
 assert.equal(new Set([...a.selected,...moviesToScan(s,now+86400000).selected].map(t=>t.key)).size,6)
 for(const patch of [{verified:0},{failed:true},{kind:'剧集'},{episodeCount:2},{title:'电影第三部'},{title:'电影 第三季'}])
  assert.equal(seed({...first,...patch}),undefined)
 const broken=make()
 broken.items.a[0].lines[0].state='bad'
 assert.equal(moviesToScan(broken,now).eligible,0)
 assert.equal(moviesToScan(make([first,{...first,id:'b',doubanId:'500011',year:'2019'}]),now).eligible,0)
})
test('numeric titles require verified identity, cast and later release, with no spin-offs',()=>{
 const f=seed(first)
 for(const title of ['示例电影 第三部','示例电影3：归来','示例电影 Part 3'])
  assert.deepEqual(movieRow(f,{...row,title},now),{number:3})
 for(const patch of [{title:'示例电影3：外传'},{title:'示例电影2023'},{title:'示例电影 第三季'},{title:'示例电影'},{year:'2015'},{year:'2029'},{kind:'剧集'},{actors:'李四'},{subjectId:''},{subjectId:first.doubanId},{episodes:[ep,ep]},{genres:'短剧'},{title:'示例电影3：付费版'}])
  assert.equal(movieRow(f,{...row,...patch},now),null)
 for(const patch of [{id:'500004'},{tv:true},{title:'其他电影3'},{rate:'4.9'},{year:'2022'},{premiere:'2026-12-22'}])
  assert(!confirmedMovie(f,3,row,{...subject,...patch},now))
})
test('pinned different titles require exact subjects and never jump a gap in playback recommendations',()=>{
 const a={...first,title:'黑客帝国',year:'1999',doubanId:'1291843'},f=seed(a)
 const m={...row,title:'黑客帝国：矩阵重启',year:'2021',subjectId:'34801038'}
 assert.deepEqual(movieRow(f,m,now),{number:4})
 assert.equal(movieRow(f,{...m,subjectId:'333333'},now),null)
 assert.equal(recommendNext(a,[a,{...a,id:'b',title:m.title,year:m.year,doubanId:m.subjectId}]),null)
 const ice={...first,kind:'动漫',title:'冰川时代',doubanId:'1291578',year:'2002'}
 assert.deepEqual(movieRow(seed(ice),{...row,kind:'动漫',title:'冰川时代3',year:'2009',subjectId:'2357162'},now),{number:3})
})
test('an unresolved second film does not block the third, only successful feature playback inserts a film',async()=>{
 const state=make(),stats={feedErrors:0,episodes:0,added:0,newLines:0,upgraded:0}
 const second={...row,title:'示例电影2',year:'2019',subjectId:'500002',episodes:[{...ep,url:ep.url.replace('/3/','/2/')}]}
 await discover(state,{dry:false},stats,now,{fetcher:async(p,job)=>p.line===22&&job.movie?[second,row]:[],lookupSubject:async r=>r.subjectId===row.subjectId?subject:null,wait:async()=>{}})
 assert.equal(stats.movieLookups,2)
 assert.equal(stats.movieMatched,1)
 const [q]=takeCandidates(state,3)
 assert.equal(q.x.id,subject.id)
 const r={ok:true,width:1920,height:1080,duration:6400,ms:600,adSignals:0}
 for(const test of [{ok:false},{...r,duration:90},{...r,height:0}])resultNew(state,[{q,r:test}],stats,now)
 assert.equal(state.catalog.films.length,1)
 resultNew(state,[{q,r}],stats,now)
 resultNew(state,[{q,r}],stats,now)
 assert.equal(stats.added,1)
 assert.equal(state.catalog.films[1].doubanId,subject.id)
 assert.equal(state.items[state.catalog.films[1].id][0].lines[0].url,ep.url)
})
test('a dubbed title listed before an exact movie match does not hide the matching release',async t=>{
 const state=make(),stats={feedErrors:0}
 const dub={...row,title:row.title+'（普通话版）',episodes:[{...ep,url:ep.url.replace('/3/','/dub/')}]}
 const request=t.mock.method(globalThis,'fetch',async()=>Response.json({...subject,rating:{value:8.2}}))
 await discover(state,{dry:true},stats,now,{fetcher:async(p,job)=>p.line===22&&job.movie?[dub,row]:[],wait:async()=>{}})
 assert.equal(request.mock.callCount(),1)
 assert.equal(stats.movieMatched,1)
 assert.deepEqual(takeCandidates(state,3).map(q=>q.ep.url),[ep.url])
})
