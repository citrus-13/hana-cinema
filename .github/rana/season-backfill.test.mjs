import {test} from 'node:test'
import assert from 'node:assert/strict'
import {identifySeason,seasonsToScan,seasonRow,confirmedSeason} from './season-backfill.mjs'
import {discover,takeCandidates} from './discovery.mjs'
import {providers,charts} from './rules.mjs'
const now=Date.parse('2026-12-17T13:50:00Z')
const base={id:'a',title:'示例故事 第一季',year:'2020',kind:'剧集',doubanId:'555551',verified:2,actors:'陈演员,李演员',episodeCount:8}
const later={title:'示例故事第三季',year:'2022',kind:'剧集',subjectId:'555553',actors:'李演员,其他人',episodes:[{key:'1',title:'第1集'}]}
const stateOf=(films=[base])=>({catalog:{films,board:Object.fromEntries(charts.map(k=>[k,[]]))},items:{a:[{key:'1',title:'第1集',lines:[{state:'ok',url:'https://example.com/fixture.mp4'}]}]},retry:{},queue:[]})
test('search explicit first season and does not stop at an absent second season',()=>{
 const seed=seasonsToScan(stateOf(),now).selected[0]
 assert.equal(seed.name,'示例故事')
 assert.deepEqual(seasonRow(seed,later,now),{number:3})
 assert.equal(identifySeason('Example Show Season 12').number,12)
 assert.equal(identifySeason('示例故事 第十二季').number,12)
})
test('requires a working first season, rejects ambiguous first identities',()=>{
 assert.equal(seasonsToScan(stateOf([{...base,verified:0}]),now).eligible,0)
 const state=stateOf([base,{...base,id:'a2',doubanId:'333333'}])
 assert.equal(seasonsToScan(state,now).eligible,0)
 const noDefault=stateOf(); noDefault.items.a[0].lines[0].state='bad'
 assert.equal(seasonsToScan(noDefault,now).eligible,0)
})
test('rejects spin-offs, wrong categories, unrelated cast and future seasons',()=>{
 const seed=seasonsToScan(stateOf(),now).selected[0]
 for(const overrides of [{title:'示例故事外传 第三季'},{kind:'电影'},{year:'2027'},{actors:'别人'},{subjectId:''},{year:'2018'}]){
  assert.equal(seasonRow(seed,{...later,...overrides},now),null)
 }
 assert.ok(confirmedSeason(seed,3,{title:later.title,year:later.year,tv:true},now))
 assert.ok(!confirmedSeason(seed,3,{title:'示例故事 第二季',year:later.year,tv:true},now))
 assert.ok(!confirmedSeason(seed,3,{title:later.title,year:later.year,tv:true,premiere:'2027-01-01'},now))
})
test('known later seasons get re-scanned and provisional first needs a later year',()=>{
 const found={...base,id:'b',title:later.title,year:later.year,doubanId:later.subjectId}
 const seed=seasonsToScan(stateOf([base,found]),now).selected[0]
 assert.equal(seasonRow(seed,later,now).existing.id,'b')
 const implicit=seasonsToScan(stateOf([{...base,title:'示例故事'}]),now).selected[0]
 assert.ok(implicit.implicit)
 assert.equal(seasonRow(implicit,{...later,year:base.year},now),null)
 assert.ok(seasonRow(implicit,later,now))
})
test('discovery queues new season through existing gates, never directly inserts it',async()=>{
 const state=stateOf()
 state.ratingReview={updated:now}
 const p=providers.find(p=>p.line===22)
 const rules=await import('./rules.mjs')
 const seen=rules.allowedHosts.find(host=>rules.mediaOK('https://'+host+'/show/01/index.m3u8',p.line))
 assert.ok(seen)
 const good={...later,episodes:[{key:'1',title:'第1集',url:'https://'+seen+'/show/01/index.m3u8'}]}
 const stats={feedErrors:0}
 await discover(state,{dry:false,daily:false,charts:false},stats,now,{
  wait:async()=>{},
  fetcher:async(provider,job)=>provider.line===p.line&&job.query==='示例故事'?[good]:[],
  lookupSubject:async(row)=>row.subjectId===good.subjectId?{id:row.subjectId,title:row.title,year:row.year,tv:true}:null
 })
 assert.equal(stats.seasonMatched,1)
 assert.equal(takeCandidates(state,10).find(q=>q.x.id===good.subjectId)?.row.title,good.title)
 assert.equal(state.catalog.films.length,1)
})
