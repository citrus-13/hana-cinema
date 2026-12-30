import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {admitPair,discoverPairs,pairTotals,rememberPairs,rescuePairs,selectPairs,remainingPairs,referenceChecks,cachedPairs} from './pairing.mjs'
import {maintenanceMode,primaryChecks,newTarget,resultNew,mediaPauses,resultExisting} from './run.mjs'
import {charts,digest,plan,mediaOK,segmentHosts,allowedHosts} from './rules.mjs'
import {playQueue,createRequestPolicy} from './browser.mjs'
import {searchCursors} from './state.mjs'
import {pilotSearch,closePilots} from './standby.mjs'

const now=Date.parse('2026-12-30T12:00:00Z')
const hour=3600000
const sites=[{line:8},{line:22},{line:23}]
const good={width:1920,height:1080,duration:5625,ok:true,ms:600,frameChecks:3,overlay:false,adSignals:0}
const hosts={8:'bfikuncdn.com',22:'hn.bfvvs.com',23:'hd.kuktxu.com'}
function initial(n=2,len=18){
 const s={catalog:{films:[],board:Object.fromEntries(charts.map(c=>[c,[]]))},items:{},queue:[],retry:{},misses:{},timings:{}}
 for(let i=0;i<n;i++)for(const tv of [false,true]){
  const id=(1000+i*2+Number(tv)).toString().padStart(20,'0')
  const film={id,title:'测试'+(tv?'剧':'电影')+i,year:'2025',doubanId:String(1230000+i*2+Number(tv)),kind:tv?'剧集':'电影',area:'美国',verified:1,actors:'演员甲,演员乙,演员丙',episodeCount:tv?len:1}
  s.catalog.films.push(film)
  s.items[id]=Array.from({length:film.episodeCount},(_,j)=>({key:String(j+1),title:tv?'第'+(j+1)+'集':'正片',
   lines:[{url:'https://hd.kuktxu.com/old/'+id+'/'+(j+1)+'/index.m3u8',provider:'23',state:'ok',height:1080,width:1920,adSignals:0}]}))
 }
 return s
}
const makeRow=(s,f,p)=>({title:f.title,kind:f.kind,year:f.year,subjectId:f.doubanId,genres:'剧情',area:f.area,actors:f.actors,
 episodes:s.items[f.id].map(e=>({key:e.key,title:e.title,url:'https://'+hosts[p.line]+'/new/'+f.id+'/'+e.key+'/index.m3u8'}))})
async function run(s,change=x=>x,opt={},at=now){
 const stats={feeds:0,feedErrors:0}
 const fetcher=async(p,{query})=>s.catalog.films.filter(f=>f.title===query).map(f=>change(makeRow(s,f,p),f,p))
 const result=await discoverPairs(s,{pairs:true},stats,at,{fetcher,wait:async()=>{},sites,...opt})
 return {...result,stats}
}
test('Every local hour has exactly one existing scheduled maintenance window and one writer',()=>{
 const y=readFileSync(new URL('../workflows/rana.yml',import.meta.url),'utf8')
 const times=[...y.matchAll(/- cron: '23 ([0-9,-]+) \* \* \*'/g)]
 assert.equal(times.length,4)
 const hours=[]
 for(const [,part] of times){
  assert(y.includes('"23 '+part+' * * *") mode='))
  for(const entry of part.split(',')){
   const [start,end=start]=entry.split('-').map(Number)
   for(let h=start;h<=end;h++)hours.push(h)
  }
 }
 assert.deepEqual(hours.sort((a,b)=>a-b),Array.from({length:24},(_,i)=>i))
 assert.equal((y.match(/timezone: Europe\/Paris/g)||[]).length,4)
 assert(y.includes('group: rana-library')&&y.includes('cancel-in-progress: false'))
 assert(plan('pairs',now).publish&&!plan('pairs',now).charts)
 for(const [delta,mode] of [[hour,'pairs'],[hour*3,'discover'],[-1,'discover']])assert.equal(maintenanceMode('rotate',{lastDiscoveryAt:now-delta},now),mode)
 assert.equal(maintenanceMode('rotate',{},now),'discover')
 assert.equal(maintenanceMode('rotate',{lastRotation:'discover',lastDiscoveryAt:now-7*hour},now),'pairs')
 assert.equal(maintenanceMode('rotate',{lastRotation:'pairs',lastDiscoveryAt:now-7*hour},now),'discover')
 for(const mode of ['check','daily','bootstrap','publish','fill','charts'])assert.equal(maintenanceMode(mode,{},now),mode)
})
test('One title search covers all eligible numbered episodes, no duplicates or third lines',async()=>{
 const s=initial()
 const {pool,stats}=await run(s)
 assert.equal(stats.feeds,3)
 assert.equal(stats.backupSearches,4)
 assert.equal(stats.sources[23].matched,0)
 assert.equal(pool.length,2*38)
 const picked=selectPairs(pool,410)
 assert.equal(picked.length,38)
 assert(picked.some(q=>q.ep.key==='18'))
 assert.equal(selectPairs(pool,410,picked).length,0)
 const totals=pairTotals(s)
 assert.deepEqual(totals.movies,[0,2,0])
 assert.deepEqual(totals.overseas,[0,36,0])
 const adopted=resultNew(s,selectedTests(picked),{newLines:0,upgraded:0},now)
 assert.equal(adopted.size,38)
 assert.deepEqual(pairTotals(s),{movies:[0,0,2],overseas:[0,0,36]})
 assert.equal((await run(s)).pool.length,0)
 assert.equal(resultNew(s,selectedTests(pool),{},now).size,0)
})
const selectedTests=picked=>picked.map(q=>({q,r:good}))
test('Mismatched IDs, kind, season, release, forbidden labels, same origin, duplicate path and unknown hosts cannot be backups',async()=>{
 const s=initial(1,2)
 for(const delta of [{subjectId:'777777'},{kind:'动漫'},{year:'2002'},{title:'同名另一季'},{genres:'会员版'},{alias:'在线成人片'},{genres:'爽文短剧'}]){
  assert.equal((await run(s,r=>({...r,...delta}))).pool.length,0)
 }
 for(const change of [e=>({...e,url:e.url.replace('/new/','/old/')}),e=>({...e,key:'99'}),e=>({...e,title:'花絮'}),e=>({...e,url:e.url+'?auth=bad'}),e=>({...e,url:'https://unverified.invalid/index.m3u8'})]){
  assert.equal((await run(s,r=>({...r,episodes:r.episodes.map(change)}))).pool.length,0)
 }
})
test('Unidentified credits require an unambiguous exact match with two different cast names',async()=>{
 const s=initial(1,3)
 const change=r=>({...r,subjectId:undefined})
 assert.equal((await run(s,change)).pool.length,8)
 for(const actors of ['演员甲','演员甲，演员甲','未知,演员甲','演员乙 / 演员甲二']){
  assert.equal((await run(s,r=>({...change(r),actors}))).pool.length,0)
 }
 const f=s.catalog.films[0]
 delete f.doubanId
 const one=(await run(s,change)).pool.find(q=>q.x.localId)
 assert(one&&admitPair(f,s.items[f.id][0],one,good))
 const twin={...f,id:'991991'}
 s.catalog.films.push(twin)
 s.items[twin.id]=structuredClone(s.items[f.id])
 assert(!(await run(s,change)).pool.some(q=>!q.x.tv))
 assert(!f.doubanId)
})
test('Non-overseas dramas, incomplete evidence, untested frames and incorrect episode keys are rejected at adoption',async()=>{
 const s=initial(1,3),f=s.catalog.films[1],ep=s.items[f.id][0]
 const {pool}=await run(s)
 const q=pool.find(q=>q.x.tv&&q.ep.key==='1')
 assert(admitPair(f,ep,q,good))
 for(const change of [{ok:false},{width:520},{frameChecks:2},{overlay:true},{overlay:undefined},{frameChecks:undefined}])
  assert(!admitPair(f,ep,q,{...good,...change}))
 assert(!admitPair(f,s.items[f.id][1],q,good))
 f.area='中国大陆'
 assert(!admitPair(f,ep,q,good))
 assert(!(await run(s)).pool.some(t=>t.x.tv))
})
test('A provider rejection pauses its next checks without locking independent sites or skipping unsearched titles',async()=>{
 const s=initial(4,4)
 const fail=async()=>{throw Object.assign(Error('no access'),{httpStatus:429})}
 const first=await run(s,undefined,{fetcher:fail})
 assert.equal(first.stats.backupSearches,0)
 assert.equal(first.stats.feeds,0)
 assert.equal(first.stats.feedErrors,3)
 assert.equal(s.pairShowAfter,undefined)
 assert.equal((await run(s)).stats.pairSearch.cooled,3)
 assert((await run(s,undefined,{},now+25*hour)).pool.length)
 const keep=searchCursors(s)
 assert(keep.pairShowAfter&&keep.pairMovieAfter&&!keep.pairCooldown)
})
test('A failed candidate has one rescue, a deferred check remains eligible, holds and overrides stay out',async()=>{
 const s=initial(1,6)
 const {pool,stats}=await run(s)
 const picked=selectPairs(pool,6)
 const tests=picked.map((q,i)=>({q,r:i===0?good:i===1?{error:'deferred'}:{ok:false,error:'hlsError'}}))
 const rescue=rescuePairs(pool,tests,10)
 assert.equal(rescue.length,4)
 assert(rescue.every(q=>tests.some(t=>t.q.x.id===q.x.id&&t.q.ep.key===q.ep.key&&t.q.num!==q.num&&t.r.error==='hlsError')))
 rememberPairs(s,pool,tests.filter(t=>t.r.error!=='deferred'),new Set([picked[0].ep.url]),stats)
 assert(!s.pairQueue.some(q=>q.x.id===picked[0].x.id&&q.ep.key===picked[0].ep.key))
 assert(s.pairQueue.some(q=>q.ep.url===picked[1].ep.url))
 const [one,two,three]=s.pairQueue
 s.overlayHits={[digest(one.ep.url)]:now}
 s.failedParts={[digest(two.ep.url)]:now}
 s.probeRetry={[digest(three.ep.url)]:now+hour}
 const result=await run(s)
 for(const t of [one,two,three])assert(!result.pool.some(q=>q.ep.url===t.ep.url))
 assert(s.pairQueue.every(q=>!q.row.episodes))
})
test('A publisher-specific segment host cannot authorize a different publisher or a playlist',()=>{
 for(const [p,segments] of Object.entries(segmentHosts))for(const host of segments){
  const u='https://'+host+'/film.m3u8'
  assert(!mediaOK(u,p)&&!createRequestPolicy(allowedHosts).allows(u))
  assert(createRequestPolicy([...allowedHosts,...segments]).allows(u))
 }
 assert(!mediaOK('https://play.modujx12.com/unknown/film.m3u8',25))
})
test('Rate limiting persists across batches and stays out of metrics',async()=>{
 const paused=new Set(),m={},queue=[{target:{url:'https://video.cdn.com/_/1',provider:'8'},index:0}]
 await playQueue(queue,5,async()=>({error:'rateLimited'}),m,paused)
 await playQueue(queue,5,async(t,i,deferred)=>{assert(deferred)},m,paused)
 assert.equal(m.throttled,1)
 assert(!JSON.stringify(m).includes('cdn.com'))
})
test('A region-limited provider stays available and stops receiving additions after two other independent origins',async()=>{
 const s=initial(1,2),f=s.catalog.films[1],ep=s.items[f.id][0]
 ep.lines[0]={provider:'212',state:'ok',url:'https://mujizybf08.com/limited/1/index.m3u8'}
 const regional=(await run(s)).pool.filter(q=>q.need==='regional')
 assert(regional.length>1)
 assert.equal(selectPairs(regional,1).length,1)
 const q=regional[0],o=ep.lines[0]
 assert(resultNew(s,[{q,r:good}],{newLines:0,upgraded:0},now).size)
 assert(ep.lines.includes(o))
 const same=(await run(s)).pool.filter(q=>q.need==='secondOutside')
 assert.equal(same.length,0)
 const variant=r=>({...r,episodes:r.episodes.map(e=>({...e,url:e.url.replace('/new/','/separate/')}))})
 const extra=(await run(s,variant)).pool.filter(q=>q.need==='secondOutside')
 assert(extra.length)
 assert(extra.every(t=>t.num!==q.num))
 assert.equal(resultNew(s,[{q:extra[0],r:good}],{newLines:0,upgraded:0},now).size,1)
 assert.equal(ep.lines.length,3)
 assert(ep.lines.includes(o))
 assert(!(await run(s,variant)).pool.some(t=>t.ep.key===ep.key&&t.x.id===f.doubanId))
})
test('Regional priority cannot monopolize a round or starve normal first alternatives',async()=>{
 const s=initial(3,24)
 const {pool}=await run(s)
 for(const q of pool)if(q.x.tv)q.need=Number(q.ep.key)%2?'regional':'single'
 const selected=selectPairs(pool,30)
 assert.equal(selected.length,30)
 assert.equal(selected.filter(q=>q.need==='regional').length,12)
 assert(selected.some(q=>!q.x.tv))
 assert.equal(new Set(selected.map(q=>q.x.id+'|'+q.ep.key)).size,30)
})
test('Media cooldown honors only approved hosts, expires, and never downgrades a protected working line',()=>{
 const s=initial(1),approved='bfikuncdn.com'
 s.mediaCooldown={[approved]:now+hour,'notapproved.invalid':now+hour,'hd.kuktxu.com':now+30*hour}
 const pause=mediaPauses(s,now)
 assert.deepEqual([...pause.pausedHosts],[approved])
 pause.pausedHosts.add('hn.bfvvs.com')
 pause.pausedHosts.add('other.invalid')
 pause.save()
 assert.equal(s.mediaCooldown[approved],now+hour)
 assert(!s.mediaCooldown['other.invalid'])
 assert.equal(s.mediaCooldown['hn.bfvvs.com'],now+24*hour)
 assert(!mediaPauses(s,now+25*hour).pausedHosts.size)
 const film=s.catalog.films[1],ep=s.items[film.id][0],l=ep.lines[0]
 s.misses[digest(l.url)]={count:1,stamp:now-23*hour}
 const second=s.items[film.id][1]
 resultExisting(s,[{film,ep,l,r:{error:'accessDenied'}},{film,ep:second,l:second.lines[0],r:good}],{confirmed:0,down:0},now)
 assert.equal(l.state,'ok')
 assert.equal(s.misses[digest(l.url)].count,1)
})
test('A 120 minute remake cannot be attached to a 1994 animation with a copied subject number',async()=>{
 const {expectedRuntime}=await import('./backlog.mjs')
 const animation={id:'1301753',year:'1994',tv:false}
 for(const seconds of [88*60+11,94*60])assert(expectedRuntime(animation,seconds,'1'))
 for(const seconds of [7217,118*60,180])assert(!expectedRuntime(animation,seconds,'1'))
 const movie={id:'25977027',year:'2016',tv:false}
 for(const minutes of [144,145,168])assert(expectedRuntime(movie,minutes*60,'1'))
 assert(!expectedRuntime(movie,110*60,'1'))
})

test('Spare runner time tests distinct unclaimed episodes without revisiting paused hosts',async()=>{
 const s=initial(5,60), {pool}=await run(s)
 const pending=selectPairs(pool,31), occupied=new Set(pending.map(q=>q.x.id+'|'+q.ep.key))
 const q=pool.find(q=>q.x.tv&&!occupied.has(q.x.id+'|'+q.ep.key))
 const review=[{film:s.catalog.films.find(f=>f.id===q.x.film.id),ep:q.ep}]
 occupied.add(q.x.id+'|'+q.ep.key)
 const more=(count,elapsed,left)=>remainingPairs(pool,pending,review,new Set([hosts[8]]),
  [...Array(count).fill(good),...Array(100).fill({error:'deferred'})],elapsed,left)
 assert.equal(more(8,40000,700000).length,0)
 assert.equal(more(400,1000000,59000).length,0)
 assert.equal(more(400,1000000,85000).length,10)
 const extra=more(420,820000,530000)
 assert.equal(extra.length,168)
 for(const c of extra){
  const k=c.x.id+'|'+c.ep.key
  assert(!occupied.has(k));occupied.add(k)
  assert.equal(c.num,22)
 }
})

test('An animated movie requires its exact subject, kind history, two credits, edition and a measured runtime',async()=>{
 const s=initial(1,2),f=s.catalog.films[0],entry=s.items[f.id][0],primary=entry.lines[0]
 s.catalog.films=[f]
 const animation=r=>({...r,kind:'动漫'})
 assert.equal((await run(s,animation)).pool.length,0)
 f.genres='冒险,动画,家庭'
 const {pool}=await run(s,animation)
 assert.equal(pool.length,2)
 const q=pool[0]
 assert.equal(q.row.kind,'动漫')
 assert.equal(referenceChecks(s,pool).length,1)
 assert.equal(referenceChecks(s,pool,0).length,0)
 assert.equal(resultNew(s,[{q,r:good}],{},now).size,0)
 for(const change of [{year:'2024'},{actors:'演员甲,演员甲'},{title:'同年电影'},{subjectId:undefined},{kind:'剧集'},{kind:'纪录片'}]){
  assert.equal((await run(s,r=>({...animation(r),...change}))).pool.length,0)
 }
 assert.equal((await run(s,r=>({...animation(r),episodes:[...r.episodes,r.episodes[0]]}))).pool.length,0)
 assert.equal((await run(s,r=>({...animation(r),episodes:[{...r.episodes[0],title:'幕后特典'}]}))).pool.length,0)
 s.timings[digest(primary.url)]=5700
 assert.equal(referenceChecks(s,pool).length,0)
 for(const t of [{...q,group:'standby'},{...q,row:{...q.row,actors:'演员甲'}},{...q,row:{...q.row,subjectId:'99999'}}]){
  assert.equal(resultNew(s,[{q:t,r:good}],{},now).size,0)
 }
 for(const change of [{duration:3180},{duration:6100},{frameChecks:2},{overlay:true}]){
  assert.equal(resultNew(s,[{q,r:{...good,...change}}],{},now).size,0)
 }
 assert.equal(resultNew(s,[{q,r:good}],{newLines:0,upgraded:0},now).size,1)
 assert.equal(f.kind,'电影')
 assert.equal(entry.lines.length,2)
 assert.equal(s.items[f.id].length,1)
})
test('Double episodes keep the saved selector, require equal spans and cannot replace split or special episodes',async()=>{
 for(const [key,title] of [['1-2','第01-02集'],['第2324集','第23-24集']]){
  const s=initial(1,1),f=s.catalog.films[1],entry=s.items[f.id][0]
  Object.assign(entry,{key,title})
  const incoming=async change=>(await run(s,r=>({...r,episodes:r.episodes.map(e=>({...e,url:e.url.replace(key,'joint')})),...change}))).pool.filter(t=>t.x.tv)
  const [q]=await incoming({})
  assert(q,key)
  assert.equal(newTarget(q).samples,3)
  assert.equal((await incoming({subjectId:undefined})).length,0)
  assert.equal((await incoming({episodes:[{...q.ep,title:'第23-25集'}]})).length,0)
  assert.equal((await incoming({episodes:[{...q.ep,title:'特别篇'}]})).length,0)
  assert.equal((await incoming({episodes:[{...q.ep,key:'1',title:'第01集'}]})).length,0)
  assert.equal(resultNew(s,[{q,r:good}],{},now).size,0)
  s.timings[digest(entry.lines[0].url)]=5700
  for(const change of [{duration:3400},{duration:6100},{frameChecks:2}]){
   assert.equal(resultNew(s,[{q,r:{...good,...change}}],{},now).size,0)
  }
  assert.equal(resultNew(s,[{q,r:good}],{newLines:0,upgraded:0},now).size,1)
  assert.equal(entry.lines.length,2)
  assert.equal(entry.key,key)
  assert.equal(s.items[f.id].length,1)
 }
})

test('A mixed refresh reads only current, matching spare candidates without changing search positions',async()=>{
 const s=initial(2,8),{pool}=await run(s)
 s.pairQueue=pool
 const copy=structuredClone(s)
 assert.equal(cachedPairs(s,now).length,pool.length)
 assert.deepEqual(s,copy)
 assert.equal(cachedPairs(s,now+37*hour).length,0)
 const q=pool[0]
 s.items[q.x.film.id][0].lines.push({provider:String(q.num),url:q.ep.url,state:'ok'})
 const left=cachedPairs(s,now)
 assert(left.length<pool.length)
 assert(!left.some(t=>t.x.id===q.x.id&&t.ep.key===q.ep.key))
 s.catalog.films[1].year='2023'
 assert(!cachedPairs(s,now).some(t=>t.x.id===s.catalog.films[1].doubanId))
})

test('A verified redirect is scoped to one directory. Other holds and the two-item pilot gate remain effective',async()=>{
 const at=Date.parse('2026-12-30T18:00:00Z')
 const until=Date.parse('2026-12-31T16:55:46.914Z')
 const s=initial(6,18)
 const targets=s.catalog.films.map(f=>({film:{id:f.id}}))
 const calls={large:true,wait:async()=>{},fetcher:async(p,{query})=>{
  if(p.line!==19)return []
  const f=s.catalog.films.find(f=>f.title===query)
  return [makeRow(s,f,{line:8})].map(row=>({...row,episodes:row.episodes.map(e=>({...e,url:e.url.replace(hosts[8],p.hosts[0])}))}))
 }}
 const current={proven:false,misses:1,until}
 s.pilotHealth={'19':{...current,until:until+1}}
 assert.equal((await pilotSearch(s,targets,at,{},calls)).length,0)
 s.pilotHealth={'19':{...current}}
 s.mediaCooldown={'ts1.yhzybf.com':at+hour}
 assert.equal((await pilotSearch(s,targets,at,{},calls)).length,0)
 s.mediaCooldown={}
 const stats={},small=await pilotSearch(s,targets,at,stats,calls)
 assert(stats.pilots[19].redirectRecheck)
 assert.equal(small.length,2)
 assert.equal(s.pilotHealth[19].until,0)
 closePilots(s,stats,small.map(q=>({q,r:good})),new Set(small.map(q=>q.ep.url)),at)
 const large=await pilotSearch(s,targets,at+hour,{},calls)
 assert.equal(large.length,48)
 s.pilotHealth[19].adopted=1
 assert.equal((await pilotSearch(s,targets,at+hour,{},calls)).length,24)
 assert(!allowedHosts.includes('ts1s.yhzyv.com'))
 assert(segmentHosts[19].includes('ts1s.yhzyv.com'))
 assert(!mediaOK('https://ts1s.yhzyv.com/test/index.m3u8',19))
})

test('Comparable start and seek results favour a clean HD candidate without masking persistent failures',async()=>{
 const s=initial(1,4)
 const pick=async()=>selectPairs((await run(s)).pool,1)[0].num
 s.pairPerformance={'8':{tried:100,saved:97,clear:0,quiet:0},'22':{tried:100,saved:90,clear:80,quiet:90}}
 assert.equal(await pick(),22)
 s.pairPerformance['22']={tried:100,saved:39,clear:39,quiet:39}
 assert.equal(await pick(),8)
 s.pairPerformance['22']={tried:2,saved:2,clear:2,quiet:2}
 assert.equal(await pick(),8)
 s.pairPerformance={'8':{tried:60,saved:58,clear:56,quiet:58},'22':{tried:60,saved:58,clear:56,quiet:58,ultra:54}}
 assert.equal(await pick(),22)
 const state={},stats={pairSearch:{}}
 const q=(await run(s)).pool[0]
 rememberPairs(state,[],[{q,r:{...good,width:3840,height:1608}}],new Set([q.ep.url]),stats)
 assert.deepEqual(state.pairPerformance[q.num],{tried:1,saved:1,quiet:1,clear:1,ultra:1})
})
test('Original checks are bounded, skip recent and held hosts and never send a regional source to the worker',async()=>{
 const s=initial(1,96)
 const {pool}=await run(s)
 const old=s.items[s.catalog.films[1].id]
 for(const e of Object.values(s.items).flat())e.lines[0].checkedAt=now-72*hour
 const list=(limit=900000,skip=[],paused=[])=>primaryChecks(s,selectedTests(pool),now,limit,skip,new Set(paused))
 assert.equal(list().length,64)
 assert.equal(list(60000).length,0)
 assert.equal(list(74300).length,2)
 assert.equal(list(900000,[],[hosts[23]]).length,0)
 old[0].lines[0].checkedAt=now
 old[1].lines[0].provider='212'
 assert(!list().some(t=>t.ep===old[0]||t.ep===old[1]))
 const skip=list().map(t=>t.l.url)
 assert(!list(900000,skip).some(t=>skip.includes(t.l.url)))
 const a=list()
 assert.equal(new Set(a.map(t=>t.l.url)).size,a.length)
})
