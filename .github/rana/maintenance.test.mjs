import test from 'node:test'
import assert from 'node:assert/strict'
import {charts,standbyProviders,allProviders,mediaOK,plan,digest} from './rules.mjs'
import {discover,lookup} from './discovery.mjs'
import {priorityWindow,screenedStandby,trialRows,pilotSearch,mergePilots,closePilots} from './standby.mjs'
import {readyRoutes,chooseBackups,rememberFailures} from './coverage.mjs'
import {resultNew,fillControls,checkAvailability,playbackFailures} from './run.mjs'
import {searchCursors} from './state.mjs'

const now=Date.parse('2026-12-30T11:00:00Z')
const day=86400000
function fixture(n=1){
 const s={catalog:{films:[],board:Object.fromEntries(charts.map(c=>[c,[]]))},items:{},misses:{},timings:{},queue:[],retry:{}}
 for(let i=0;i<n;i++)for(const type of ['电影','剧集']){
  const tv=type==='剧集',id=(1000+i*2+Number(tv)).toString().padStart(20,'0')
  const film={id,title:'测试'+type+i,year:'2025',doubanId:String(1230000+i*2+Number(tv)),kind:type,area:'美国',verified:1,episodeCount:1}
  s.catalog.films.push(film)
  s.items[id]=[{key:'1',title:tv?'第01集':'正片',lines:[{url:'https://hd.kuktxu.com/old/'+id+'/index.m3u8',provider:'23',state:'ok',height:1080,width:1920,adSignals:0}]}]
 }
 return s
}
function row(f,p){
 return {title:f.title,kind:f.kind,year:f.year,subjectId:f.doubanId,genres:'剧情',area:f.area,
  episodes:[{key:'1',title:f.kind==='电影'?'正片':'第01集',url:'https://'+p.hosts[0]+'/new/'+f.id+'/index.m3u8'}]}
}
const good={width:1920,height:1080,duration:6400,ms:600,ok:true,adSignals:0,overlay:false,frameChecks:3}
test('Trial directories are pinned to separate HTTPS origins and only supply a verified second line',()=>{
 assert(standbyProviders.length>=3)
 assert.equal(new Set(allProviders.map(p=>p.line)).size,allProviders.length)
 for(const p of standbyProviders){
  const s=fixture(),f=s.catalog.films[0],entry=s.items[f.id][0],r=row(f,p)
  const [q]=trialRows(s,f,p,r,now,new Set())
  assert(q)
  assert(!mediaOK(q.ep.url,23))
  assert(!mediaOK(q.ep.url.replace('https://','http://'),q.num))
  assert(!mediaOK(q.ep.url.replace('/new/',':9000/new/'),q.num))
  assert(screenedStandby(f,entry,q,good))
  for(const change of [{year:'2024'},{subjectId:''},{subjectId:'3333333'},{title:'同名续作'},{kind:'剧集'},{genres:'会员版'}])
   assert.equal(trialRows(s,f,p,{...r,...change},now,new Set()).length,0)
  for(const change of [{key:'2'},{url:entry.lines[0].url.replace('hd.kuktxu.com',p.hosts[0])}])
   assert.equal(trialRows(s,f,p,{...r,episodes:[{...r.episodes[0],...change}]},now,new Set()).length,0)
  for(const change of [{ok:false},{width:320},{overlay:true},{overlay:undefined},{frameChecks:1},{duration:90}])
   resultNew(s,[{q,r:{...good,...change}}],{newLines:0,upgraded:0},now)
  assert.equal(entry.lines.length,1)
  const adopted=resultNew(s,[{q,r:good}],{newLines:0,upgraded:0},now)
  assert(adopted.has(q.ep.url))
  assert.equal(readyRoutes(entry,f).length,2)
  assert.equal(entry.lines.find(l=>l.url===q.ep.url).label,p.provider)
  assert.equal(trialRows(s,f,p,r,now,new Set()).length,0)
 }
})
test('Pilot cannot create a title or a new episode even when playback succeeds',()=>{
 const s=fixture(),f=s.catalog.films[1],p=standbyProviders[0],r=row(f,p)
 const [q]=trialRows(s,f,p,r,now,new Set())
 assert(q)
 const alt={...q,ep:{...q.ep,key:'2'}}
 assert.equal(resultNew(s,[{q:alt,r:good}],{},now).size,0)
 const empty=fixture(0)
 assert.equal(resultNew(empty,[{q,r:good}],{},now).size,0)
 assert.equal(empty.catalog.films.length,0)
 assert.equal(s.items[f.id].length,1)
})
test('Movie and overseas standby positions only advance through completed searches',()=>{
 const s=fixture(25),idx=lookup(s.catalog)
 const run=()=>priorityWindow(s,idx.byId,now,false)
 const a=run()
 assert.equal(a.ordered.filter(x=>x.tv).length,10)
 assert.equal(a.ordered.filter(x=>!x.tv).length,6)
 a.commit(new Set(a.ordered.filter(x=>x.tv).map(x=>x.id)))
 assert.equal(s.movieSpareAfter,undefined)
 assert(searchCursors(s).foreignSpareAfter)
 const b=run()
 assert.equal(b.ordered[0].id,a.ordered[0].id)
 assert(!a.ordered.some(x=>x.tv&&b.ordered.includes(x)))
 assert(!b.ordered.filter(x=>x.tv).some(x=>a.ordered.some(t=>t.id===x.id)))
 b.commit(new Set(b.ordered.map(x=>x.id)))
 assert(searchCursors(s).movieSpareAfter)
})
test('Unreachable directories do not skip any targeted previously verified movie or show',async()=>{
 const s=fixture(2),stats={feedErrors:0}
 await discover(s,plan('discover',now),stats,now,{fetcher:async()=>{throw Object.assign(Error('no response'),{httpStatus:429})},wait:async()=>{},get:null,lookupSubject:async()=>null})
 assert(stats.backupPlanned>0)
 assert.equal(stats.backupSearches,0)
 for(const k of ['foreignSpareAfter','movieSpareAfter','spareSeriesAfterOverseas','spareMovieAfter'])assert.equal(s[k],undefined)
})
test('Both movies and foreign dramas get turns in an overloaded standby batch',()=>{
 const batch=fixture(25).catalog.films.map(f=>({row:f,x:{id:f.doubanId},ep:{key:'1'}}))
 const selected=chooseBackups([...batch.filter(q=>q.row.kind==='剧集'),...batch.filter(q=>q.row.kind==='电影')],12)
 assert.equal(selected.length,12)
 assert(selected.filter(q=>q.row.kind==='电影').length>=4)
 assert(selected.filter(q=>q.row.kind==='剧集').length>=6)
 assert.equal(new Set(selected).size,12)
})
test('Failed pilot providers cool down and do not mix addresses into the regular queue',async()=>{
 const s=fixture(8),stats={},targets=priorityWindow(s,lookup(s.catalog).byId,now,true).ordered
 const calls={fetcher:async(p,o)=>s.catalog.films.filter(f=>f.title===o.query).map(f=>row(f,p)),wait:async()=>{}}
 const pending=await pilotSearch(s,targets,now,stats,calls)
 assert(pending.length>=3)
 assert.equal(s.queue.length,0)
 const merged=mergePilots(pending,[pending[0]])
 assert(!merged.some(t=>t.x.id===pending[0].x.id))
 assert.equal(new Set(merged.map(t=>t.x.id)).size,merged.length)
 closePilots(s,stats,pending.map(q=>({q,r:{ok:false}})),new Set(),now)
 assert.equal((await pilotSearch(s,targets,now+3600000,{},calls)).length,0)
 assert((await pilotSearch(s,targets,now+day+1,{},calls)).length>0)
})
test('A rejected runtime cools down, a deferred job stays eligible, a screen outage backs off briefly',()=>{
 const s=fixture(2)
 const qs=s.catalog.films.map(f=>({ep:s.items[f.id][0].lines[0]}))
 rememberFailures(s,qs.map((q,i)=>({q,r:[good,{ok:false,error:'deferred'},{ok:false,error:'screenUnavailable'},good][i]})),now,new Set([qs[3].ep.url]))
 const key=i=>digest(qs[i].ep.url)
 assert.equal(s.failedParts[key(0)],now)
 assert(!s.failedParts[key(1)]&&!s.probeRetry[key(1)])
 assert.equal(s.probeRetry[key(2)],now+10800000)
 assert(!s.failedParts[key(3)])
 rememberFailures(s,[],now+day+1)
 assert.equal(Object.keys(s.failedParts).length,0)
 assert.equal(Object.keys(s.probeRetry).length,0)
})

test('Fill controls prefer recent established sources and never retest the review sample',()=>{
 const s=fixture(4),lines=s.catalog.films.map(f=>s.items[f.id][0].lines[0])
 lines.forEach((l,i)=>{l.checkedAt=now-20+i})
 lines[7].checkedAt=now+1
 lines[6].state='bad'
 s.misses[digest(lines[5].url)]={count:1,stamp:now-1}
 lines[3].checkedAt=now-8*day
 lines[1].provider='8'
 lines[1].url=lines[1].url.replace('hd.kuktxu.com','bfikuncdn.com')
 const controls=fillControls(s,[{l:lines[4]}],now)
 assert.deepEqual(controls.map(c=>c.url).sort(),[lines[2].url,lines[1].url].sort())
 assert(controls.every(c=>c.priority< -1))
})
test('Keep the last publication if playback fails across controls, ignore deferred reports',()=>{
 const bad={ok:false,error:'hlsError'},deferred={ok:false,error:'deferred'}
 const gap=Array(20).fill({r:bad})
 assert.throws(()=>checkAvailability(gap,[]),/Playback checks unavailable/)
 assert.throws(()=>checkAvailability(gap,[deferred]),/Playback checks unavailable/)
 assert.throws(()=>checkAvailability([...gap,{r:good}],[good,bad,bad,bad,bad]),/Playback controls unavailable/)
 assert.doesNotThrow(()=>checkAvailability(gap,[good,good,bad,bad,deferred]))
 assert.deepEqual(playbackFailures([good,deferred,bad,bad,{error:'__proto__'},{error:'https://redacted.invalid'}]),{hlsError:2,other:2})
})
