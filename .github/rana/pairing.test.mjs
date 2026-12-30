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

test('Extra series lookups group seasons, preserve the normal cursors and exclude covered and recently queried shows',async()=>{
 const state=initial(68,10)
 const shows=state.catalog.films.filter(f=>f.kind==='剧集')
 const seasons=shows.slice(-2)
 for(const [i,f] of seasons.entries())f.title='隔岸花开 第'+(i?'二':'一')+'季'
 const fetcher=async(p,{query})=>state.catalog.films.filter(f=>f.title===query||
  query==='隔岸花开'&&seasons.includes(f)).map(f=>makeRow(state,f,p))
 const original=structuredClone(state)
 const {stats,pool,focusIds}=await run(state,undefined,{fetcher,sites:[sites[0]]})
 assert.equal(stats.pendingMovies,36)
 assert.equal(stats.pendingTV,56)
 assert.equal(stats.pairSearch.focusTerms,8)
 assert.equal(stats.pairSearch.focusGaps,90)
 assert.equal(stats.pairSearch.focusFound,90)
 assert(seasons.every(f=>focusIds.has(f.doubanId)))
 assert.equal(state.pairShowAfter,shows[47].id)
 assert.equal(stats.sources[8].requests,92)
 assert(Object.keys(state.pairSearched).every(k=>/^[a-f0-9]{64}$/.test(k)))
 const again={...structuredClone(original),pairSearched:state.pairSearched}
 const second=await run(again,undefined,{fetcher,sites:[sites[0]]},now+hour)
 assert(![...second.focusIds].some(id=>focusIds.has(id)))
 assert.equal(second.stats.pendingMovies,36)
 assert.equal(again.pairShowAfter,state.pairShowAfter)
 original.pairQueue=pool.filter(q=>seasons.some(f=>q.x.id===f.doubanId))
 const cached=await run(structuredClone(original),undefined,{fetcher,sites:[sites[0]]},now+7*hour)
 assert(seasons.every(f=>!cached.focusIds.has(f.doubanId)))
 const later=await run({...original,pairQueue:[],pairSearched:state.pairSearched},undefined,
  {fetcher,sites:[sites[0]]},now+7*hour)
 assert(seasons.every(f=>later.focusIds.has(f.doubanId)))
})

test('Unanswered catalog requests never occupy the recent series history',async()=>{
 const state=initial(51,9)
 const miss=async()=>{throw Object.assign(new Error('Unreachable'),{httpStatus:403})}
 const result=await run(state,undefined,{fetcher:miss,sites:[sites[0]]})
 assert.equal(result.stats.backupSearches,0)
 assert.equal(result.stats.pairSearch.focusTerms,3)
 assert.deepEqual(state.pairSearched,{})
 assert.equal(state.pairShowAfter,undefined)
})

test('Extra capacity expands only for fast successful pairing runs and preserves a primary reserve',async()=>{
 const {pool}=await run(initial(10,65))
 const measure=(n,failures,elapsed,left,ext=true)=>remainingPairs(pool,[],[],new Set(),[
  ...Array(n).fill(good),...Array(failures).fill({error:'hlsError'}),...Array(60).fill({error:'deferred'})
 ],elapsed,left,ext)
 assert.equal(measure(220,0,320000,930000,false).length,168)
 assert.equal(measure(179,0,300000,930000).length,168)
 assert.equal(measure(320,180,320000,930000).length,168)
 assert.equal(measure(220,0,550000,670000).length,175)
 assert.equal(measure(200,0,300000,50000).length,0)
 const extra=measure(350,20,370000,930000)
 assert.equal(extra.length,360)
 assert.equal(new Set(extra.map(q=>q.x.id+'|'+q.ep.key)).size,360)
})

test('An original/dub feature pair is a single verified candidate, never two episodes',async()=>{
 const {movieTrack,audioIdentity,confirmedTrack}=await import('./audio-editions.mjs')
 const {trialRows}=await import('./standby.mjs')
 const s=initial(1),f=s.catalog.films[0],entry=s.items[f.id][0],l=entry.lines[0]
 f.genres='动画,剧情'
 const p={line:13},site={line:251}
 const row={...makeRow(s,f,p),kind:'动漫',genres:'动画',episodes:[
  {title:'HD中文版',key:'hd中文版',url:'https://play.ly166.com:65/other/dub/index.m3u8'},
  {title:'HD原声版',key:'hd原声版',url:'https://play.ly166.com:65/other/main/index.m3u8'}]}
 const fetcher=async(p,{query})=>query===f.title?[row]:[]
 const {pool}=await run(s,undefined,{sites:[p],fetcher})
 assert.equal(pool.length,1)
 const q=pool[0]
 assert.equal(q.ep.key,'1')
 assert.equal(q.ep.url,row.episodes[1].url)
 assert.equal(q.row.audioEdition.kind,'动漫')
 assert.equal(q.row.episodes,undefined)
 assert.equal(referenceChecks(s,pool).length,1)
 assert.equal(cachedPairs({...s,pairQueue:pool},now).length,1)
 assert(admitPair(f,entry,q,good,5650))
 assert(!admitPair(f,entry,q,good,undefined))
 assert(!admitPair(f,entry,q,good,6500))
 assert(!confirmedTrack(f,entry,q,{...good,overlay:true},5650))
 assert(!confirmedTrack(f,entry,q,{...good,frameChecks:2},5650))
 const [dub,voice]=row.episodes
 assert(!audioIdentity(f,q.row,{...q.ep,url:dub.url},13))
 assert(!audioIdentity(f,{...q.row,audioEdition:undefined},q.ep,13))
 for(const wrong of [
  {...row,episodes:[voice,voice]},{...row,episodes:[dub,voice,voice]},
  {...row,episodes:[dub,{...voice,url:dub.url}]},{...row,episodes:[{...dub,title:'预告'},voice]},
  {...row,year:'2018'},{...row,title:'同名续作'},{...row,kind:'剧集'},{...row,actors:'演员甲,未知'},
  {...row,subjectId:''},{...row,subjectId:f.doubanId+'1'},{...row,episodes:[dub,{...voice,key:'2'}]}
 ])assert.equal(movieTrack(f,wrong,p.line),undefined)
 const english={...row,kind:'电影',episodes:['英语','国语'].map((title,i)=>({
  key:title,title,url:'https://svip11.czzyplay.com/test/'+i+'/index.m3u8'}))}
 assert(!movieTrack({...f,area:'日本'},english,251))
 assert(!movieTrack(f,{...english,area:'英国的另一个地名'},251))
 const [trial]=trialRows(s,f,site,english,now,new Set())
 assert.equal(trial.ep.url,english.episodes[0].url)
 assert.equal(referenceChecks(s,[trial]).length,1)
 const stats={added:0,episodes:0,upgraded:0,newLines:0}
 assert.equal(resultNew(s,[{q:trial,r:good}],stats,now).size,0)
 s.timings[digest(l.url)]=6700
 assert.equal(resultNew(s,[{q:trial,r:good}],stats,now).size,0)
 s.timings[digest(l.url)]=5650
 assert.equal(resultNew(s,[{q:trial,r:good}],stats,now).size,1)
 assert.equal(s.items[f.id].length,1)
 assert.equal(s.items[f.id][0].lines.length,2)
 assert.equal(stats.episodes,0)
})

test('Do not spend new overseas trials on a region-restricted directory or count it as an unrestricted backup',async()=>{
 const {routeNeed,reachTotals}=await import('./pairing.mjs')
 const s=initial(1,2),f=s.catalog.films[1],ep=s.items[f.id][0]
 const original=ep.lines[0]
 const restricted={state:'ok',provider:'1',url:'https://v.fengbao14.com/limited/1/index.m3u8'}
 ep.lines.push(restricted)
 assert.equal(routeNeed(f,ep),'secondOutside')
 assert.deepEqual(reachTotals(s).overseas,[0,1,0])
 ep.lines=[restricted,{provider:'212',state:'ok',url:'https://mujizybf08.com/limited/2/index.m3u8'}]
 assert.equal(routeNeed(f,ep),'regional')
 ep.lines.push(original)
 assert.equal(routeNeed(f,ep),'secondOutside')
 ep.lines.push({...original,provider:'22',url:'https://'+hosts[22]+'/spare/1/index.m3u8'})
 assert.equal(routeNeed(f,ep),'')
 assert.deepEqual(reachTotals(s).overseas,[0,0,1])
 const stats={},visited=new Set()
 await pilotSearch(s,[{film:{id:f.id}}],now,stats,{fetcher:async p=>{visited.add(p.line);return []},wait:async()=>{}})
 assert(!visited.has(1)&&visited.has(251))
 assert(stats.pilots[1].regional&&stats.pilots[1].paused)
})

test('Proven pilots search missing episodes first and rotate only after a response',async()=>{
 const {missingPilotQueries}=await import('./standby.mjs')
 const s=initial(5,9),films=s.catalog.films
 const queries=films.map(f=>[f.title,new Map([[f.doubanId,f]])])
 const occupied=films[1],wanted=films[3]
 const ordinary=new Set(s.items[occupied.id].map(e=>occupied.doubanId+'|'+e.key))
 const first=missingPilotQueries(s,queries,ordinary,now)
 assert.equal(first.planned,9)
 assert(!first.queries.slice(0,first.planned).some(([t])=>t===occupied.title))
 assert(first.queries.slice(0,first.planned).some(([t])=>t===wanted.title))
 assert.equal(first.queries.length,10)
 first.record(wanted.title);first.save()
 assert.deepEqual(Object.keys(s.pilotTopics),[digest(wanted.title)])
 const next=missingPilotQueries(s,queries,ordinary,now+hour)
 assert.equal(next.planned,8)
 assert(!next.queries.slice(0,next.planned).some(([t])=>t===wanted.title))
 assert.equal(missingPilotQueries(s,queries,ordinary,now+5*hour).planned,9)
 const never=s.catalog.films[0]
 never.doubanId=films[2].doubanId
 const after=missingPilotQueries(s,queries,ordinary,now+5*hour)
 assert(!after.queries.slice(0,after.planned).some(([,rows])=>rows.has(never.doubanId)))
})

test('Unmatched pilot leads must still meet identity and playback requirements',async()=>{
 const s=initial(4,5),f=s.catalog.films[1],stats={}
 f.doubanId='27059183'
 s.pilotHealth={'251':{proven:true,misses:0,adopted:4,tested:4,until:0}}
 const opts={large:true,ordinary:new Set(),wait:async()=>{},fetcher:async(p,{query})=>{
  if(p.line!==251||query!==f.title)return []
  const row=makeRow(s,f,{line:8})
  for(const ep of row.episodes)ep.url=ep.url.replace(hosts[8],p.hosts[0])
  return [{...row,year:'2014'},{...row,subjectId:'9999999'},row]
 }}
 const result=await pilotSearch(s,[],now,stats,opts)
 assert.equal(stats.pilots[251].focusPlanned,1)
 assert.equal(stats.pilots[251].unserved,5)
 assert.equal(result.length,5)
 assert(result.every(q=>q.x.id===f.doubanId&&q.row.year===f.year))
 assert.equal(s.items[f.id][0].lines.length,1)
 assert.equal((await pilotSearch(s,[],now+hour,{},opts)).length,0)
})

test('Provider telemetry contains fixed stage counts only',async()=>{
 const {mediaFailureStages}=await import('./run.mjs')
 const ts=['251','251','1','22','8','__proto__','8','8','8'].map(provider=>({provider}))
 const reports=['segment-missing','segment-missing','manifest-format','stream-server','__proto__',
  'manifest-missing','https://invalid.example/','segment-transport',null].map(mediaStage=>({ok:false,error:'hlsError',mediaStage}))
 reports[7].error='accessDenied'
 assert.deepEqual(mediaFailureStages(ts,reports),{'251':{'segment-missing':2},'1':{'manifest-format':1},'22':{'stream-server':1}})
})

test('Omitted first-season suffix requires exact identity, cast and every part, including after a cache restore',async()=>{
 const {lookupTerm}=await import('./standby.mjs')
 const s=initial(1,7),f=s.catalog.films[1]
 f.title='远方风景 第一季'
 assert.equal(lookupTerm({...f,tv:true}),'远方风景')
 assert.equal(lookupTerm({title:'仁医 完结篇',tv:true}),'仁医')
 assert.equal(lookupTerm({title:'仁医 完结篇',tv:false}),'仁医 完结篇')
 const row={...makeRow(s,f,sites[0]),title:'远方风景'}
 const probe=async r=>run(s,undefined,{sites:[sites[0]],fetcher:async()=>[r]})
 const {pool}=await probe(row)
 assert.equal(pool.length,7)
 assert(pool.every(q=>q.row.seasonSize===7))
 assert.equal(cachedPairs({...s,pairQueue:pool},now).length,7)
 const ep=s.items[f.id][0]
 assert(admitPair(f,ep,pool[0],good))
 assert(!admitPair(f,ep,{...pool[0],row:{...pool[0].row,seasonSize:8}},good))
 assert(!admitPair({...f,episodeCount:8},ep,pool[0],good))
 for(const wrong of [
  {...row,year:'2018'},{...row,subjectId:''},{...row,actors:'演员甲,未知'},
  {...row,title:'远方风景 第二季'},{...row,title:'远方风景 特别篇'},
  {...row,episodes:row.episodes.slice(1)},{...row,episodes:row.episodes.toReversed()},
  {...row,episodes:row.episodes.map(e=>({...e,url:row.episodes[0].url}))}
 ])assert.equal((await probe(wrong)).pool.length,0)
 f.title='远方风景 第二季'
 assert.equal((await probe(row)).pool.length,0)
})

test('Only proven complementary sources with strong recent playback can use extra slots',async()=>{
 const s=initial(1,111),f=s.catalog.films[1]
 const targets=[{film:{id:f.id}}],num=251
 const host='svip11.czzyplay.com'
 const row=makeRow(s,f,{line:8})
 for(const ep of row.episodes)ep.url=ep.url.replace(hosts[8],host)
 const base={tested:48,adopted:47,proven:true,misses:0,until:0}
 const history={tried:96,saved:91,quiet:90}
 const run=async(change={},quality={},large=true)=>{
  const stats={}
  s.pilotHealth={[num]:{...base,...change}}
  s.pairPerformance={[num]:{...history,...quality}}
  const candidates=await pilotSearch(s,targets,now,stats,{large,wait:async()=>{},
   fetcher:async(p,{query})=>p.line===num&&query===f.title?[row]:[]})
  const m=stats.pilots[num]
  assert(m.requests<=24)
  assert(candidates.length<=(m.limit||0))
  return candidates.length
 }
 assert.equal(await run(),96)
 assert.equal(await run({tested:38,adopted:36}),48)
 assert.equal(await run({adopted:38}),48)
 assert.equal(await run({adopted:14}),24)
 assert.equal(await run({until:now+hour}),0)
 assert.equal(await run({}, {quiet:60}),48)
 assert.equal(await run({}, {tried:97,saved:97,quiet:97},false),8)
 assert.equal(await run({proven:false,tested:0,adopted:0}),1)
 s.mediaCooldown={[host]:now+hour}
 assert.equal(await run(),48)
})

test('A dated feature without a source subject needs a unique title, region, three credits and runtime',async()=>{
 const s=initial(1,2),f=s.catalog.films[0]
 s.catalog.films=[f]
 const entry=s.items[f.id][0],orig=entry.lines[0]
 const base={...makeRow(s,f,{line:8}),title:f.title+f.year,subjectId:undefined,
  area:'美国 / 英国',externalId:'48199',episodes:[{key:'1',title:'HD中字',url:'https://svip.ryiplay22.com/film/check/index.m3u8'}]}
 const tryRow=async(row=base,state=s,num=12)=>(await run(state,null,{sites:[{line:num}],fetcher:async()=>[row]})).pool
 const [q]=await tryRow()
 assert(q&&!q.row.subjectId)
 assert.equal(q.row.title,base.title)
 assert.equal(referenceChecks(s,[q]).length,1)
 assert.equal(resultNew(s,[{q,r:good}],{},now).size,0)
 const copy=structuredClone(s)
 copy.pairQueue=[q]
 assert.equal(cachedPairs(copy,now).length,1)
 const other={...f,id:'second',doubanId:'5555555'}
 for(const title of [f.title,base.title]){
  copy.catalog.films.push({...other,title})
  copy.items[other.id]=structuredClone(copy.items[f.id])
  assert.equal((await tryRow(base,copy)).length,0)
  assert.equal(cachedPairs(copy,now).length,0)
  copy.catalog.films.pop()
 }
 for(const change of [{year:'2024'},{title:f.title+'2024'},{title:f.title+' 2 '+f.year},{subjectId:'7777777'},
    {area:'日本'},{actors:'演员甲,演员乙,演员甲'},{actors:'演员乙,演员丙,未知'},{externalId:''},{kind:'剧集'},
    {episodes:[base.episodes[0],base.episodes[0]]},{episodes:[{...base.episodes[0],title:'剪辑'}]}]){
  assert.equal((await tryRow({...base,...change})).length,0)
 }
 assert.equal((await tryRow({...base,episodes:[{...base.episodes[0],url:makeRow(s,f,{line:8}).episodes[0].url}]},s,8)).length,0)
 assert(!admitPair(f,entry,q,good))
 assert(!admitPair(f,entry,{...q,x:{...q.x,title:'另一部'}},good,6000))
 s.timings[digest(orig.url)]=5700
 assert.equal(referenceChecks(s,[q]).length,0)
 for(const change of [{frameChecks:2},{overlay:true},{duration:6100}]){
  assert.equal(resultNew(s,[{q,r:{...good,...change}}],{},now).size,0)
 }
 assert.equal(resultNew(s,[{q,r:good}],{},now).size,1)
 assert.equal(entry.lines.length,2)
})

test('One film from repeated listings cannot occupy two slots of the same pilot batch',async()=>{
 const s=initial(2,2),films=s.catalog.films.filter(f=>f.kind==='电影')
 s.catalog.films=films
 s.pilotHealth={'251':{proven:true,misses:0,adopted:3,tested:3,until:0}}
 const opts={large:true,wait:async()=>{},fetcher:async(p,{query})=>{
  const f=films.find(f=>f.title===query)
  if(!f||p.line!==251)return []
  const row=makeRow(s,f,{line:8})
  return ['first','second'].map(part=>({...row,episodes:row.episodes.map(ep=>({...ep,
   url:ep.url.replace(hosts[8],p.hosts[0]).replace('/new/','/'+part+'/')}))}))
 }}
 const stats={}
 const list=await pilotSearch(s,films.map(f=>({film:{id:f.id}})),now,stats,opts)
 assert.equal(stats.pilots[251].matches,4)
 assert.equal(list.length,2)
 assert.equal(new Set(list.map(q=>q.x.id)).size,2)
})

test('Metadata leads prioritize a limited lookup only and cannot generate matches on their own',async()=>{
 const leads=JSON.parse(readFileSync(new URL('./standby-leads.json',import.meta.url)))
 const editions=JSON.parse(readFileSync(new URL('./local-editions.json',import.meta.url)))
 const s=initial(90,2)
 const shows=s.catalog.films.filter(f=>f.kind==='剧集')
 const movies=s.catalog.films.filter(f=>f.kind==='电影')
 for(const [i,rec] of editions.entries()){
  const f=shows.at(-1-i)
  s.items[rec.id]=s.items[f.id];delete s.items[f.id]
  Object.assign(f,{id:rec.id,title:rec.title,year:rec.year,area:rec.area,doubanId:null})
 }
 for(const [i,sub] of leads.movies.slice(0,10).entries())movies.at(-1-i).doubanId=sub
 const queries=[]
 const fetcher=async(p,{query})=>{queries.push(query);return []}
 const {pool,stats}=await run(s,null,{sites:sites.slice(0,1),fetcher})
 assert.equal(pool.length,0)
 assert(stats.pairSearch.localPicks+stats.pairSearch.filmPicks<=8)
 assert(queries.length<=96)
 assert(stats.pairSearch.filmPicks>0)
 for(const rec of editions)assert(queries.includes(rec.term))
 assert(queries.includes(movies.at(-1).title)||stats.pairSearch.filmPicks===5)
})

test('The newly confirmed transport belongs only to its directory and cannot introduce a manifest',()=>{
 const h='xgplay18.dibgrt.com'
 assert.deepEqual(Object.keys(segmentHosts).filter(id=>segmentHosts[id].includes(h)),['251'])
 assert(!allowedHosts.includes(h))
 const global=createRequestPolicy(allowedHosts)
 const pilot=createRequestPolicy([...allowedHosts,...segmentHosts[251]])
 for(const url of ['https://'+h+'/f/part-6.ts','https://'+h+'/f/part-6.ts?type=original']){
  assert(!global.allows(url))
  assert(pilot.allows(url))
 }
 assert(!mediaOK('https://'+h+'/f/index.m3u8',251))
 assert(!pilot.allows('https://xgplay18.dibgrt.com.example/f/part-6.ts'))
 assert(!pilot.allows('https://xgplay99.dibgrt.com/f/part-6.ts'))
 assert(!pilot.allows('https://svip6.dibgrt.com/f/part-6.ts'))
})

test('A stale unconfirmed partner permits a limited, independent, length-checked third option',async()=>{
 const s=initial(1,2),f=s.catalog.films[0],slot=s.items[f.id][0]
 s.catalog.films=[f]
 const old=slot.lines[0]
 old.checkedAt=now-24*hour
 const second={...old,provider:'8',url:makeRow(s,f,{line:8}).episodes[0].url,checkedAt:now-hour}
 slot.lines.push(second)
 const id=digest(old.url)
 const get=async()=> (await run(s)).pool
 s.partnerRetry={[id]:now+6*hour}
 assert.equal((await get()).length,0) // another hostname with the same path
 second.url=second.url.replace('/new/','/second/')
 s.partnerRetry={}
 const before=structuredClone(slot.lines)
 assert.equal((await get()).length,0)
 for(const until of [now-1,now,now+25*hour,Infinity,NaN,'invalid']){
  s.partnerRetry={[id]:until}
  assert.equal((await get()).length,0)
 }
 s.partnerRetry={[id]:now+6*hour}
 const pool=await get()
 assert.equal(pool.length,1)
 const q=pool[0]
 assert.equal(q.need,'unconfirmed')
 assert.equal(q.num,22)
 assert.equal(newTarget(q).samples,3)
 assert.equal(referenceChecks(s,pool)[0].minimum,3600)
 assert.equal(resultNew(s,[{q,r:good}],{},now).size,0)
 s.timings[id]=5600
 assert.equal(resultNew(s,[{q,r:{...good,duration:6000}}],{},now).size,0)
 assert.equal(resultNew(s,[{q,r:{...good,frameChecks:2}}],{},now).size,0)
 assert.equal(resultNew(s,[{q:{...q,need:'single'},r:good}],{},now).size,0)
 assert.equal(resultNew(s,[{q,r:good}],{},now+6*hour).size,0)
 old.checkedAt=now-60000
 assert.equal((await get()).length,0)
 assert.equal(resultNew(s,[{q,r:good}],{},now).size,0)
 old.checkedAt=before[0].checkedAt
 assert.deepEqual(slot.lines,before)
 const total=pairTotals(s)
 assert.equal(resultNew(s,[{q,r:good}],{newLines:0,upgraded:0},now).size,1)
 assert.equal(slot.lines.length,3)
 assert.deepEqual(total,pairTotals(s))
 assert(slot.lines.includes(old)&&slot.lines.includes(second))
 assert.equal((await get()).length,0)
 assert.equal(resultNew(s,[{q,r:good}],{},now).size,0)
})
test('Keep the original pairing budget available, including when many rechecks time out',async()=>{
 const s=initial(18,9)
 s.partnerRetry={}
 for(const f of s.catalog.films.slice(0,20)){
  for(const ep of s.items[f.id]){
   const main=ep.lines[0]
   main.checkedAt=now-2*hour
   ep.lines.push({...main,provider:'8',url:'https://bfikuncdn.com/historical/'+f.id+'/'+ep.key+'/index.m3u8'})
   s.partnerRetry[digest(main.url)]=now+4*hour
  }
 }
 const {pool}=await run(s)
 const take=selectPairs(pool,80)
 assert.equal(take.length,80)
 const spare=take.filter(q=>q.need==='unconfirmed')
 assert.equal(spare.length,4)
 assert.equal(selectPairs(pool,50,spare).filter(q=>q.need==='unconfirmed').length,0)
 assert.equal(selectPairs(pool,19).filter(q=>q.need==='unconfirmed').length,0)
 assert.equal(new Set(take.map(q=>q.x.id+'|'+q.ep.key)).size,take.length)
 const short=pool.find(q=>q.need==='unconfirmed'&&q.x.tv&&q.ep.key==='2')
 assert(short)
 assert.equal(newTarget(short).samples,3)
 assert.equal(referenceChecks(s,[short])[0].minimum,420)
})
test('Third-route searches cannot consume more than the combined extra budget',async()=>{
 const s=initial(90,2)
 s.partnerRetry={}
 const trailing=s.catalog.films.filter(f=>f.kind==='电影').slice(-14)
 for(const f of trailing){
  const ep=s.items[f.id][0],main=ep.lines[0]
  main.checkedAt=now-3*hour
  ep.lines.push({...main,provider:'8',url:'https://bfikuncdn.com/remote/'+f.id+'/1/index.m3u8'})
  s.partnerRetry[digest(main.url)]=now+4*hour
 }
 const calls=[]
 const opts={sites:[{line:22}],fetcher:async(p,{query})=>{calls.push(query);return []}}
 const {stats}=await run(s,null,opts)
 const m=stats.pairSearch
 assert(m.protectionPicks>0&&m.protectionPicks<=4)
 assert(m.protectionPicks+m.filmPicks+m.localPicks<=8)
 assert(calls.length<=96)
 const previous=new Set(calls)
 calls.length=0
 const next=await run(s,null,opts,now+300000)
 assert(next.stats.pairSearch.protectionPicks<=4)
 assert(!calls.some(t=>previous.has(t)&&trailing.some(f=>f.title===t)))
})

test('Narrow lookups still require the right season and refuse a different series',async()=>{
 const {lookupTerm}=await import('./standby.mjs')
 for(const [id,title,match] of [['2154348','火线 第二季','火线第二季'],['30306401','王国 第二季','王国第二季'],
  ['26947951','王国 第一季','王国第一季'],['27031389','去他*的世界 第一季','去他的世界第一季'],
  ['30137085','信号长期未解决事件搜查组','信号 长期未解决事件搜查组']]){
  assert.equal(lookupTerm({id,title,tv:true}),match)
  assert.equal(lookupTerm({id,title:'清风 第二季',tv:true}),'清风')
  assert.equal(lookupTerm({id,title,tv:false}),title)
 }
 const s=initial(1,3),f=s.catalog.films[1]
 f.title='火线 第二季';f.doubanId='2154348'
 const row=makeRow(s,f,{line:8})
 const result=await run(s,null,{sites:[{line:8}],fetcher:async(p,{query})=>query==='火线第二季'?
  [{...row,title:'火线第五季'},{...row,subjectId:'9999999'},{...row,year:'2014'},row]:[]})
 assert.equal(result.pool.length,3)
 assert(result.pool.every(q=>q.x.id===f.doubanId&&q.row.title===f.title))
 const h='xgplay21.dibgrt.com'
 assert.deepEqual(Object.keys(segmentHosts).filter(id=>segmentHosts[id].includes(h)),['251'])
 assert(!allowedHosts.includes(h))
 assert(!mediaOK('https://'+h+'/manifest.m3u8',251))
})
test('Saturated short queries may use three unfilled season searches, within host and time ceilings',async()=>{
 const s=initial(7,3)
 const shows=s.catalog.films.filter(f=>f.kind==='剧集')
 for(const [i,f] of shows.entries())f.title='海风 第'+(i+1)+'季'
 const views=[],noise=Array.from({length:15},()=>({title:'别的作品',kind:'电影',episodes:[]}))
 const fetcher=async(p,{query})=>{
  views.push(query)
  if(query==='海风')return [...noise,makeRow(s,shows[0],p)]
  const f=shows.find(g=>g.title.replace(' ','')===query)
  return f?[makeRow(s,f,p)]:[]
 }
 const opts={sites:[{line:8}],fetcher}
 const first=await run(s,null,opts)
 assert.equal(first.stats.pairSearch.extraSearches,3)
 assert.equal(first.stats.pairSearch.extraMatches,9)
 assert(!views.includes('海风第1季'))
 assert(first.stats.queriesSaved>=0&&first.stats.sources[8].requests<=96)
 const previous=new Set(views.filter(x=>x.startsWith('海风第')))
 views.length=0
 await run(s,null,opts,now+hour)
 assert(!views.some(v=>previous.has(v)))
 const another=structuredClone(s)
 another.pairSearched={}
 const tight=await run(another,null,{...opts,deadline:Date.now()+6500})
 assert.equal(tight.stats.pairSearch.extraSearches,0)
 const denied=await run(another,null,{...opts,fetcher:async(p,o)=>{
  if(o.query==='海风')throw Object.assign(Error('limited'),{httpStatus:429})
  return fetcher(p,o)
 }})
 assert.equal(denied.stats.pairSearch.extraSearches,0)
 assert.equal(denied.stats.sources[8].reason,'HTTP 429')
})

test('Segment mirrors are specific to their provider and cannot become new playback routes',()=>{
 const global=createRequestPolicy(allowedHosts)
 const pilot=createRequestPolicy([...allowedHosts,...segmentHosts[251]])
 for(const h of segmentHosts[251]){
  assert.deepEqual(Object.keys(segmentHosts).filter(key=>segmentHosts[key].includes(h)),['251'])
  assert(!global.allows('https://'+h+'/sample.ts'))
  assert(pilot.allows('https://'+h+'/sample.ts'))
  assert(!pilot.allows('https://'+h+'.example/sample.ts'))
  assert(!mediaOK('https://'+h+'/index.m3u8',251))
 }
 for(const n of [13,14,16,20])assert(segmentHosts[251].includes('xgplay'+n+'.dibgrt.com'))
})

test('A translated subtitle changes only the search term of its own edition',async()=>{
 const {lookupTerm}=await import('./standby.mjs')
 const t={tv:true,id:'37110833',title:'斯特莱克探案集：奔跑的坟墓',year:'2026'}
 assert.equal(lookupTerm(t),'斯特莱克探案集')
 for(const change of [{year:'2025'},{tv:false},{id:'37110834'},{title:'斯特莱克探案集：其他'}]){
  assert.equal(lookupTerm({...t,...change}),change.title||t.title)
 }
})

test('Charts and ordinary discovery persist unused cached backups without a dedicated search',async()=>{
 const state=initial(1,6)
 const {pool}=await run(state)
 const stats={mode:'charts',sharedQueue:{available:pool.length,selected:1}}
 const q=pool[0]
 rememberPairs(state,pool,[{q,r:good}],new Set([q.ep.url]),stats)
 assert.equal(stats.pairSearch,undefined)
 assert.equal(stats.sharedQueue.retained,state.pairQueue.length)
 assert(stats.sharedQueue.retained>0&&stats.sharedQueue.retained<pool.length)
 assert(!state.pairQueue.some(t=>t.x.id===q.x.id&&t.ep.key===q.ep.key))
 assert.equal(stats.pairResults[q.num].saved,1)
 const rest=state.pairQueue
 const next={mode:'discover',sharedQueue:{available:rest.length,selected:0}}
 rememberPairs(state,rest,[],new Set(),next)
 assert.equal(next.sharedQueue.retained,rest.length)
 const dedicated={mode:'pairs',pairSearch:{unique:4}}
 rememberPairs(state,rest,[],new Set(),dedicated)
 assert.deepEqual(dedicated.pairSearch,{unique:4,retained:rest.length})
 assert.equal(dedicated.sharedQueue,undefined)
})

test('A sole language label requires one original feature, consistent credits, audio and a measured primary',async()=>{
 const {singleFeature,audioIdentity,confirmedTrack}=await import('./audio-editions.mjs')
 const {trialRows,screenedStandby}=await import('./standby.mjs')
 const s=initial(1),f=s.catalog.films[0],entry=s.items[f.id][0],site={line:251}
 const ep={key:'1',title:'英语',url:'https://svip11.czzyplay.com/test-voice/main/index.m3u8'}
 const row={...makeRow(s,f,sites[0]),externalId:'470001',audio:'英语',episodes:[ep]}
 const [q]=trialRows(s,f,site,row,now,new Set())
 assert(q?.row.audioEdition.single)
 assert.equal(q.ep,ep)
 assert(screenedStandby(f,entry,q))
 assert.equal(referenceChecks(s,[q]).length,1)
 assert(confirmedTrack(f,entry,q,good,5624))
 assert(!confirmedTrack(f,entry,q,good,0))
 assert(!confirmedTrack(f,entry,q,good,6913))
 assert(!confirmedTrack(f,entry,q,{...good,frameChecks:2},5624))
 assert(!confirmedTrack(f,entry,q,{...good,overlay:true},5624))
 assert(!singleFeature(f,row,13))
 for(const delta of [{episodes:[ep,ep]},{audio:'国语'},{title:'另一部'},{year:'2023'},
    {subjectId:'1239911'},{externalId:''},{actors:'演员甲,未知'},{area:'英国'},{kind:'剧集'},
    {episodes:[{...ep,key:'2'}]},{episodes:[{...ep,title:'国语'}]},{episodes:[{...ep,title:'预告'}]}]){
  assert(!singleFeature(f,{...row,...delta},251))
  assert(!audioIdentity(f,{...q.row,...delta},ep,251))
 }
 assert(!audioIdentity(f,q.row,{...ep,url:ep.url.replace('main','alt')},251))
 assert(!audioIdentity(f,{...q.row,audioEdition:undefined},ep,251))
 assert(!audioIdentity(f,{...q.row,audioEdition:{...q.row.audioEdition,other:'bogus'}},ep,251))
 assert.equal(trialRows(s,f,site,q.row,now,new Set()).length,0)
 assert.equal(trialRows(s,f,site,row,now,new Set([ep.url])).length,0)
 for(const [area,region,language] of [['中国大陆','大陆','国语'],['中国台湾','台湾','国语'],['日本','日本','日语'],
  ['韩国','韩国','韩语'],['加拿大','加拿大 / 英国','英语']]){
  const local={...row,area:region,audio:language,episodes:[{...ep,title:language}]}
  assert(singleFeature({...f,area},local,251))
  assert(!singleFeature({...f,area:'其它'},local,251))
 }
 const animated={...row,kind:'动漫',genres:'动画',episodes:[{...ep,title:'正片'}]}
 assert(!singleFeature(f,animated,251))
 assert(!singleFeature({...f,genres:'动画'},{...animated,genres:'剧情'},251))
 f.genres='动画,喜剧'
 const [anim]=trialRows(s,f,site,animated,now,new Set())
 assert.equal(anim.row.kind,'电影')
 assert.equal(anim.row.audioEdition.kind,'动漫')
 assert(confirmedTrack(f,entry,anim,good,5624))
 assert(!singleFeature(f,{...animated,kind:'电影'},251))
})

test('One queue may check verified film leads before a large season without consuming two slots per film',async()=>{
 const {featureHints}=await import('./audio-editions.mjs')
 const {missingPilotQueries}=await import('./standby.mjs')
 const s=initial(12,12),rows=s.catalog.films
 const films=rows.filter(f=>f.kind==='电影')
 assert(featureHints.size>=films.length)
 for(const [i,f] of films.entries())f.doubanId=[...featureHints][i]
 const queries=rows.filter(f=>f.kind==='剧集').map(f=>[f.title,new Map([[f.doubanId,f]])])
 const occupied=new Set(films.map(f=>f.doubanId+'|1'))
 const selected=missingPilotQueries(s,queries,occupied,now)
 assert.equal(selected.planned,16)
 assert(selected.queries.slice(0,8).every(([,m])=>[...m.values()].every(t=>t.kind==='电影')))
 assert(selected.queries.slice(8,16).every(([,m])=>[...m.values()].every(t=>t.kind==='剧集')))
 const first=selected.queries.slice(0,8).map(([term])=>term)
 for(const t of first)selected.record(t)
 selected.save()
 const later=missingPilotQueries(s,queries,occupied,now+hour)
 assert.equal(later.planned,12)
 assert(!later.queries.some(([t])=>first.includes(t)))
 assert.equal(missingPilotQueries(s,queries,occupied,now+5*hour).planned,16)
 const f=films[1]
 s.items[f.id][0].lines.push({...s.items[f.id][0].lines[0],provider:'8',url:'https://bfikuncdn.com/saved/index.m3u8'})
 const full=missingPilotQueries(s,queries,occupied,now+5*hour)
 assert(!full.queries.some(([t])=>t===f.title))
})

test('Extra film segments stay scoped to the reviewed catalog and cannot be used as playlist sources',()=>{
 for(const n of [9,15,19]){
  const h='xgplay'+n+'.dibgrt.com',path='https://'+h+'/sample/file.ts'
  assert(!createRequestPolicy(allowedHosts).allows(path))
  assert(!createRequestPolicy([...allowedHosts,...segmentHosts[19]]).allows(path))
  assert(createRequestPolicy([...allowedHosts,...segmentHosts[251]]).allows(path))
  assert(!mediaOK('https://'+h+'/example/index.m3u8',251))
  assert(!createRequestPolicy([...allowedHosts,...segmentHosts[251]]).allows('https://unverified.'+h+'/sample/file.ts'))
 }
})

test('Feature preferences are only bounded catalog lookups and never direct sources',async()=>{
 const {featureHints,preferredFeature}=await import('./audio-editions.mjs')
 const raw=JSON.parse(readFileSync(new URL('./standby-leads.json',import.meta.url)))
 assert.equal(featureHints.size,Object.keys(raw.featureChecks).length)
 for(const [id,value] of Object.entries(raw.featureChecks)){
  assert(/^\d{5,10}$/u.test(id))
  assert(/^[a-f0-9]{64}$/u.test(value))
  assert(!preferredFeature({subjectId:id,episodes:[]}))
  assert(!preferredFeature({subjectId:id,episodes:[{url:'https://svip11.czzyplay.com/unknown/new/index.m3u8'}]}))
 }
 assert(!preferredFeature(null))
})

test('Search a known long subtitle by prefix but keep the full identity for matching',async()=>{
 const {lookupTerm}=await import('./standby.mjs')
 const title='溺爱男友养成法 ～从性关系到成为本命女孩的故事～'
 const x={id:'38623425',title,tv:true,year:'2026'}
 assert.equal(lookupTerm(x),'溺爱男友养成法')
 for(const v of [{id:'38623426'},{year:'2025'},{tv:false}])assert.equal(lookupTerm({...x,...v}),title)
 assert.equal(lookupTerm({...x,title:'溺爱男友养成法 另一个故事'}),'溺爱男友养成法 另一个故事')
 const s=initial(1,3),f=s.catalog.films[1]
 Object.assign(f,{title,year:x.year,doubanId:x.id})
 const row=makeRow(s,f,{line:8})
 const result=await run(s,null,{sites:[{line:8}],fetcher:async(p,{query})=>query==='溺爱男友养成法'?
  [{...row,title:query+' 另一个故事'},{...row,subjectId:'9999999'},{...row,year:'2014'},row]:[]})
 assert.equal(result.pool.length,3)
 assert(result.pool.every(q=>q.x.id===x.id&&q.row.title===title))
})

test('Bound series queries only generalize the search term for the corresponding season',async()=>{
 const {lookupTerm}=await import('./standby.mjs')
 for(const [id,title,year,query] of [['36285939','斯特莱克探案集：墨黑之心','2024','斯特莱克探案集'],['36801678','指环王：力量之戒 第三季','2026','力量之戒']]){
  assert.equal(lookupTerm({tv:true,id,title,year}),query)
  assert.equal(lookupTerm({tv:false,id,title,year}),title)
  assert.notEqual(lookupTerm({tv:true,id,title,year:'2017'}),query)
  assert.notEqual(lookupTerm({tv:true,id:'123456789',title,year}),query)
 }
})
