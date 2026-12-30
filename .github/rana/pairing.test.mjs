import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {admitPair,discoverPairs,pairTotals,rememberPairs,rescuePairs,selectPairs} from './pairing.mjs'
import {maintenanceMode,resultNew,mediaPauses,resultExisting} from './run.mjs'
import {charts,digest,plan,mediaOK,segmentHosts,allowedHosts} from './rules.mjs'
import {playQueue,createRequestPolicy} from './browser.mjs'
import {searchCursors} from './state.mjs'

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
