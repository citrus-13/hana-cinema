import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as tick} from 'node:timers/promises'
import {playQueue,deferTransportFailures} from './browser.mjs'
import {resultExisting,mediaPauses,playbackFailures,mediaFailureStages} from './run.mjs'

const entry=(index,provider,host)=>({index,target:{provider,url:'https://'+host+'.example/'+index+'/index.m3u8'}})
test('Requested playback concurrency is actually available with a hard maximum and bounded origin load',async()=>{
 for(const parallel of [1,3,4,5,50]){
  const queue=Array.from({length:40},(_,i)=>entry(i,Math.floor(i/5),'h'+Math.floor(i/10)))
  const stats={},seen=[]
  let running=0,high=0
  await playQueue(queue,parallel,async(target,index)=>{
   running++
   high=Math.max(high,running)
   await tick()
   assert.equal(queue[index].target,target)
   running--
   seen.push(index)
  },stats)
  assert.equal(high,Math.min(parallel,5))
  assert.equal(stats.peak,high)
  assert(stats.perHostPeak<=2&&stats.perProviderPeak<=2)
  assert.deepEqual(seen.sort((a,b)=>a-b),queue.map(t=>t.index))
  assert(!JSON.stringify(stats).includes('example'))
 }
})
test('One provider on several hosts is limited to two, including a long tail',async()=>{
 const q=Array.from({length:33},(_,i)=>entry(i,i<2?'2':'3','h'+i))
 const activity={}
 let n=0
 await playQueue(q,5,async()=>{await tick();n++},activity)
 assert.equal(n,q.length)
 assert.equal(activity.perProviderPeak,2)
})
test('A denied origin stops issuing requests and leaves unrelated media alone',async()=>{
 for(const error of ['rateLimited','accessDenied']){
  const q=Array.from({length:12},(_,i)=>entry(i,i<8?'1':'2',i<8?'same':'other'))
  const seen=[],activity={}
  await playQueue(q,4,async(t,i,deferred)=>{
   seen[i]=deferred?'deferred':'tested'
   await tick()
   if(!deferred&&i===0)return {error}
  },activity)
  assert.deepEqual(seen.slice(2,8),Array(6).fill('deferred'))
  assert.deepEqual(seen.slice(8),Array(4).fill('tested'))
  assert.equal(activity.throttled,6)
 }
})

const disconnected={ok:false,error:'hlsError',mediaStage:'manifest-transport'}
const ok={ok:true}
test('Six disconnected manifests release playback slots without marking a season down',async()=>{
 const q=Array.from({length:140},(_,i)=>entry(i,i<136?41:22,i<132?'interrupted':i<136?'second':'third'))
 const reports=[],activity={},paused=new Set(),brief=new Set()
 let attempts=0
 await playQueue(q,5,async(t,i,later)=>{
  if(later)return reports[i]={ok:false,error:'deferred'}
  if(i<132)attempts++
  await tick()
  return reports[i]=i<132?disconnected:ok
 },activity,paused,brief)
 assert(attempts===6||attempts===7)
 assert.deepEqual([...brief],['interrupted.example'])
 assert.equal(paused.size,0)
 deferTransportFailures(q,reports,brief,activity)
 assert.equal(activity.transportOrigins,1)
 assert.equal(activity.transportDeferred,132-attempts)
 assert.equal(activity.transportFailures,attempts)
 assert.equal(activity.throttled,undefined)
 assert(Object.values(activity).every(Number.isInteger))
 assert.deepEqual(reports.map(r=>r.error||'ok'),[...Array(132).fill('deferred'),...Array(8).fill('ok')])
 await playQueue([q[0]],5,async(t,i,later)=>assert.equal(later,true),activity,paused,brief)
 await playQueue([q[0]],5,async(t,i,later)=>assert.equal(later,false),{},paused)
})
test('Transport pauses ignore repeated paths, respect resets and never pool different hosts',async()=>{
 for(const reset of [ok,{ok:false,error:'timeout'},...['manifest-missing','manifest-server','manifest-format',
    'manifest-response','segment-transport','level-transport'].map(mediaStage=>({...disconnected,mediaStage}))]){
  const q=Array.from({length:21},(_,i)=>entry(i,41,i<16?'a':'b'))
  for(let i=5;i<10;i++)q[i].target.url=q[0].target.url+'?ticket='+i
  const reports=[],activity={},brief=new Set()
  await playQueue(q,1,async(t,i,later)=>{
   assert.equal(later,false)
   return reports[i]=i===10?reset:disconnected
  },activity,new Set(),brief)
  deferTransportFailures(q,reports,brief,activity)
  assert.equal(brief.size,0)
  assert.equal(reports.filter(r=>r===disconnected).length,20)
  assert.equal(reports[10],reset)
 }
})
test('A check already running may still succeed or trigger the normal access cooldown',async()=>{
 for(const last of [ok,{ok:false,error:'rateLimited'},{ok:false,error:'accessDenied'},{...disconnected,mediaStage:'manifest-missing'}]){
  const q=Array.from({length:7},(_,i)=>entry(i,12,'inflight'))
  const paused=new Set(),brief=new Set(),activity={},reports=[]
  await playQueue(q,2,async(t,i,later)=>{
   assert.equal(later,false)
   await tick()
   return reports[i]=i===6?last:disconnected
  },activity,paused,brief)
  deferTransportFailures(q,reports,brief,activity)
  assert.equal(brief.size,1)
  assert.equal(reports[6],last)
  assert.equal(activity.transportFailures,6)
  assert.equal(paused.has('inflight.example'),['rateLimited','accessDenied'].includes(last.error))
 }
})
test('Deferred checks cannot count toward availability, misses, diagnostics or next-run cooldown',()=>{
 const now=1735689600000,state={misses:{},mediaCooldown:{}},stats={down:0,confirmed:0}
 const q=[entry(0,41,'outage')],reports=[disconnected],brief=new Set(['outage.example'])
 const pause=mediaPauses(state,now)
 deferTransportFailures(q,reports,brief,{})
 resultExisting(state,[{r:reports[0]}],stats,now)
 pause.save()
 assert.deepEqual(state,{misses:{},mediaCooldown:{}})
 assert.deepEqual(stats,{down:0,confirmed:0})
 assert.deepEqual(playbackFailures(reports),{})
 assert.deepEqual(mediaFailureStages(q.map(t=>t.target),reports),{})
})
