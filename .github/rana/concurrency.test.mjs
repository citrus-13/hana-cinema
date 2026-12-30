import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as tick} from 'node:timers/promises'
import {playQueue} from './browser.mjs'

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
