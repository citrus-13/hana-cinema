import {test} from 'node:test'
import assert from 'node:assert/strict'
import {identifySeason,seasonsToScan,seasonRow,confirmedSeason,seasonLookups} from './season-backfill.mjs'
import {discover,takeCandidates,sameSeasonEdition} from './discovery.mjs'
import {resultNew} from './run.mjs'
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
 const q=takeCandidates(state,1)[0]
 state.timings={}
 Object.assign(stats,{added:0,episodes:0,upgraded:0,newLines:0})
 const r={ok:true,width:1920,height:1080,duration:2650,ms:330,adSignals:0}
 for(const failure of [{ok:false},{...r,duration:45},{...r,width:0}]){
  resultNew(state,[{q,r:failure}],stats,now)
  assert.equal(state.catalog.films.length,1)
  assert.equal(stats.added,0)
 }
 resultNew(state,[{q,r}],stats,now)
 resultNew(state,[{q,r}],stats,now)
 assert.equal(stats.added,1)
 assert.equal(stats.newLines,1)
 assert.equal(state.catalog.films[1].doubanId,later.subjectId)
 assert.equal(state.catalog.films[1].verified,1)
 assert.equal(state.items[state.catalog.films[1].id][0].lines[0].state,'ok')
})
test('season ten and adjacent ordinals are parsed without accepting malformed numbers',()=>{
 for(const [suffix,number] of [['十',10],['十一',11],['二十',20],['九十九',99],['１０',10]])
  assert.equal(identifySeason('老友记 第'+suffix+'季').number,number)
 for(const suffix of ['十十','十二十','三三十','0','100'])
  assert.equal(identifySeason('示例故事 第'+suffix+'季'),null)
})
test('any playable regular episode qualifies a first season, but a bonus alone does not',()=>{
 const state=stateOf()
 state.items.a.unshift({title:'第01集',lines:[{state:'bad'}]})
 state.items.a[1].title='第03集'
 assert.equal(seasonsToScan(state,now).eligible,1)
 state.items.a[1].title='番外'
 assert.equal(seasonsToScan(state,now).eligible,0)
})
test('do not merge two implicit first seasons or link a reused or conflicting subject ID',()=>{
 const first={...base,title:'示例故事'}
 const state=stateOf([first,{...first,id:'b',doubanId:'555552',year:'2021'}])
 state.items.b=state.items.a
 assert.equal(seasonsToScan(state,now).eligible,0)
 const found={...base,id:'c',title:later.title,year:later.year,doubanId:later.subjectId}
 const seed=seasonsToScan(stateOf([first,found]),now).selected[0]
 assert.equal(seasonRow(seed,{...later,subjectId:'555554'},now),null)
 assert.equal(seasonRow(seed,{...later,title:'示例故事 第四季'},now),null)
})
test('rotation resumes after the last series even across delayed runs and changing batch sizes',()=>{
 const state=stateOf(Array.from({length:13},(_,i)=>({...base,title:'示例'+i+' 第一季'})))
 const first=seasonsToScan(state,now,5).selected
 state.seasonAfter=first.at(-1).key
 const second=seasonsToScan(state,now+2*86400000,8).selected
 assert.equal(new Set([...first,...second].map(t=>t.key)).size,13)
})
test('fair lookup budget rotates past unresolved or missing seasons and ignores ambiguous IDs',()=>{
 const row=(key,number)=>[{family:{key},number}]
 const m=new Map()
 for(const n of [10,3,7,2,9,4,8])m.set('a'+n,new Map([['x',row('a',n)]]))
 m.set('b3',new Map([['z',row('b',3)]]))
 m.set('a6',new Map([['x',row('a',6)],['y',row('a',6)]]))
 const order=last=>seasonLookups(m,last).map(([v])=>v.family.key+v.number)
 assert.deepEqual(order({}),['a2','b3','a3','a4','a7','a8','a9','a10'])
 assert.deepEqual(order({a:7}).slice(0,4),['a8','b3','a9','a10'])
})
test('alternative numbering requires a matching TV subject, season, series and year',()=>{
 const release={id:later.subjectId,title:'示例故事 第3季',tv:true,year:later.year}
 assert(sameSeasonEdition(later,release))
 assert(sameSeasonEdition({...later,title:'示例故事 S03'},release))
 for(const overrides of [{tv:false},{id:'555552'},{year:'2021'},{title:'示例故事 第4季'},{title:'另一个故事 第3季'}])
  assert(!sameSeasonEdition(later,{...release,...overrides}))
})
test('read-only diagnostics exercise the scan without advancing the scheduled rotation',async()=>{
 const state=stateOf(),stats={feedErrors:0}
 const row={...later,episodes:[{key:'1',title:'第01集',url:'https://hn.bfvvs.com/show/01/index.m3u8'}]}
 await discover(state,{dry:true},stats,now,{
  wait:async()=>{},
  fetcher:async(p,job)=>p.line===22&&job.family?[row]:[],
  lookupSubject:async()=>({id:later.subjectId,title:later.title,tv:true,year:later.year})
 })
 assert.equal(stats.seasonScanned,1)
 assert.equal(stats.seasonMatched,1)
 assert.equal(state.seasonAfter,undefined)
 assert.equal(state.seasonNumbers,undefined)
 assert.equal(state.catalog.films.length,1)
})
