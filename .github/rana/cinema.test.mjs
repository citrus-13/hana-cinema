import test from 'node:test'
import assert from 'node:assert/strict'
import {cadence,tracksFrom,eventLog,refreshCinema,movieSearches,markMarkets,consensus,aliasMatch} from './cinema.mjs'
import {market,coming,localTitles,crosswalk,details} from './cinema-sources.mjs'
import {discover} from './discovery.mjs'
import {resultNew} from './run.mjs'
import {plan} from './rules.mjs'
const now=Date.parse('2026-12-21T07:00:00Z')
const x={id:'1234567',title:'示例电影',year:'2026',tv:false,rate:'6.5'}
const ep={key:'1',title:'正片',url:'https://bfikuncdn.com/demo/feature.m3u8'}
const row={title:'Version française',year:x.year,kind:'电影',subjectId:x.id,episodes:[ep]}
const r={ok:true,width:1920,height:1080,duration:5400,ms:980,adSignals:3,bitrate:2500000}
const state=()=>({catalog:{board:{movie:[{...x}],fresh:[],tv:[],showing:[],top250:[]},films:[],publishedAt:now-86400000},items:{},misses:{},timings:{},retry:{},queue:[]})
test('unreleased calendar uses China day, supports reissues across January and drops junk and invalid dates',()=>{
 const f={...x,type:'movie',release_date:'01.02',year:'2009'}
 const rows=coming([f,f,{...f,id:'3333333',release_date:'02.30'},{...f,id:'2222222',rating:{value:4.9}},{...f,id:'4444444',title:'某某短剧'}],now)
 assert.deepEqual(rows.map(t=>[t.id,t.date]),[[x.id,'2027-01-02']])
})
test('ID mapping requires one matching active Douban statement and keeps only validated foreign IDs',()=>{
 const ref=value=>({mainsnak:{datavalue:{value}}})
 const entry={labels:{fr:{value:row.title}},claims:{P4529:[ref(x.id)],P345:[ref('tt1234567')],P4947:[ref('url')]}}
 assert.deepEqual(crosswalk([x.id],{entry})[x.id],{imdb:'tt1234567',translations:[row.title]})
 assert.deepEqual(crosswalk([x.id],{entry,other:entry}),{})
 entry.claims.P4529.push(ref('1234568'))
 assert.deepEqual(crosswalk([x.id],{entry}),{})
})
test('foreign language needs two provider votes, secondary dialogue alone does not count',()=>{
 assert.equal(consensus({a:'英语,法语',b:'法语'}),undefined)
 assert.equal(consensus({a:'法语 / 英语',b:'法语',c:'英语'}),'法语')
})
test('metadata must match title and year, release dates and digital dates stay separate',()=>{
 const doc={...x,pubdate:['2026-10-12(电影节)','2026-12-15(中国大陆)','2026-12-21(网络)'],aka:['译名甲(港)'],languages:['英语','法语']}
 const t=details(x,doc,now)
 assert.equal(t.date,'2026-12-15');assert.equal(t.digital,'2026-12-21')
 assert.deepEqual(t.aliases,['译名甲']);assert.deepEqual(t.languages,[])
 assert.equal(details(x,{...doc,year:'1999'},now),null)
})
test('regional signals change search frequency only, and never make an item playable',()=>{
 const t={...x,translations:[row.title],date:'2026-10-15'}
 const titles=localTitles('streamFR','<a href="/fr/film/exemple"><img alt="Version française"></a>')
 assert.equal(cadence(t,0,now),12)
 markMarkets({id:t},{streamFR:titles},now)
 assert.equal(cadence(t,0,now),3);assert.equal(t.digital,undefined);assert.equal(t.film,undefined)
 assert.equal(cadence(t,0,now+3*86400000),12)
})
test('search schedule follows release age, singles, backups and confirmed digital dates',()=>{
 for(const [date,h] of [['2026-12-21',3],['2026-12-14',6],['2026-11-21',12],['2026-09-01',24]])assert.equal(cadence({date},0,now),h)
 assert.equal(cadence({date:'2025-01-01',digital:'2026-12-20'},0,now),3)
 assert.equal(cadence({},1,now),24);assert.equal(cadence({},2,now),168)
})
test('preserve last good calendar on failure and defer unreleased films',async()=>{
 const s=state(),stats={}
 const soon={...x,date:'2027-01-02'}
 s.catalog.cinema={tracks:{},soon:[soon]}
 const fail=async()=>{throw Error('offline')}
 await refreshCinema(s,now,stats,{getSoon:fail,getDetails:fail,getMarkets:fail,getIDs:fail,wait:async()=>{}})
 assert.deepEqual(s.catalog.cinema.soon,[soon])
 assert.equal(movieSearches(s,now).length,0)
 assert.equal(movieSearches(s,Date.parse('2027-01-02')).length,1)
})
test('look up more than four theatrical gaps, do not repeat until due, and allow only confirmed aliases',async()=>{
 const s=state()
 s.catalog.board.showing=Array.from({length:18},(_,i)=>({...x,id:String(2345678+i),title:'院线电影'+i}))
 const tracks=tracksFrom(s.catalog,now)
 const t=tracks[x.id];t.aliases=[row.title]
 assert(aliasMatch(row,x,t))
 assert(!aliasMatch({...row,subjectId:undefined},x,t))
 assert(!aliasMatch({...row,year:'2024'},x,t))
 const requests=[]
 await discover(s,plan('discover'),{feedErrors:0},now,{fetcher:async(p,o)=>{
  if(p.line!==8||o.mode!=='search')return []
  requests.push(o.query)
  return o.query===row.title?[row]:[]
 },wait:async()=>{}})
 assert.equal(requests.filter(q=>q.startsWith('院线电影')).length,18)
 assert.equal(movieSearches(s,now+3600000).length,0)
 assert.equal(s.queue.length,1)
 resultNew(s,[{q:s.queue[0],r}],{added:0,episodes:0,upgraded:0,newLines:0},now)
 assert.equal(s.catalog.films[0].title,x.title)
})
test('do not publish a cached mismatched runtime, future release or low score',()=>{
 for(const t of [{minutes:150},{date:'2027-01-01'},{rate:'4.9'}]){
  const s=state()
  Object.assign(tracksFrom(s.catalog,now)[x.id],t)
  resultNew(s,[{q:{row,ep,x,num:8},r}],{},now)
  assert.equal(s.catalog.films.length,0)
 }
})
test('first playable date survives an upgrade and failed checks suppress recommendations until recovered',()=>{
 const s=state(),previous=state()
 const f={...x,id:'f',doubanId:x.id,kind:'电影',episodeCount:1}
 s.catalog.films=[f];s.items.f=[{lines:[{...r,state:'ok',height:360,width:640,url:ep.url,checkedAt:now}]}]
 eventLog(s,previous,now)
 const before=structuredClone(s)
 Object.assign(s.items.f[0].lines[0],{width:1920,height:1080})
 eventLog(s,before,now+1)
 const news=s.catalog.cinema
 assert.equal(news.first.f,now);assert.equal(news.up.f,now+1)
 news.retry.f=now+2;eventLog(s,before,now+3);assert.equal(news.play.length,0)
 s.items.f[0].lines[0].checkedAt=now+4;eventLog(s,before,now+4);assert.deepEqual(news.play,['f'])
})

test('a series with only episode one must never enter the movie carousel',()=>{
 const s=state()
 s.catalog.films=[{...x,id:'f',doubanId:x.id,kind:'动漫',episodeCount:1}]
 s.items.f=[{title:'第01集',lines:[{...r,state:'ok',url:ep.url}]}]
 eventLog(s,state(),now)
 assert.deepEqual(s.catalog.cinema.play,[])
 s.items.f[0].title='正片'
 eventLog(s,state(),now)
 assert.deepEqual(s.catalog.cinema.play,['f'])
})

test('regional lookups use only the two French listings',async()=>{
 const calls=[]
 await market(async key=>{calls.push(key);return ''})
 assert.deepEqual(calls.sort(),['fr','streamFR'])
 const t={title:'Exemple'}
 markMarkets({id:t},{other:['exemple']},now)
 assert.equal(t.theaterUntil,undefined)
})
