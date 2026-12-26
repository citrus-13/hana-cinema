import test from 'node:test'
import assert from 'node:assert/strict'
import {createInspector,inspectCandidate,suspectedOverlay} from './overlay.mjs'
import {newTarget} from './run.mjs'

const crop='/9j/'+('A'.repeat(160))
const clean={ok:true,width:1920,height:1080,adSignals:0}
test('An isolated location or dialogue is insufficient for a banner rejection',()=>{
 for(const t of [['澳门','纽约'],['公司注册','现金','退出'],['Rana 4K','1080p'],['体育','全民健身']])
  assert(!suspectedOverlay(t))
 for(const t of [['领 取 现 金 红 包'],['棋牌娱乐'],['投注 充值','充值 提款'],['官方认证 某平台 注册 送彩金']])
  assert(suspectedOverlay(t))
})
test('Every measured feature and premiere receives three checks, other episodes receive two',()=>{
 for(const [tv,key,n] of [[false,'1',3],[true,'1',3],[true,'1-2',3],[true,'15',2]]){
  assert.deepEqual(newTarget({x:{tv},num:23,ep:{key,url:'a'}}),{url:'a',provider:'23',samples:n})
 }
})
test('Discovered banners fail this edition without saving images or recognized words',async()=>{
 const texts=['Rana','普通字幕','充值 即送'],reader=createInspector(async()=>({
  async recognize(){return {data:{text:texts.shift()}}},async terminate(){}
 }))
 const result=await inspectCandidate({...clean,bands:[crop,crop,crop]},3,reader)
 assert.deepEqual(result,{...clean,ok:false,error:'overlay',frameChecks:3,overlay:true})
 assert(!JSON.stringify(result).includes(crop))
 await reader.close()
})
test('The OCR reader is started once, serialized and shut down after the last result',async()=>{
 let started=0,pending=0,stopped=0
 const reader=createInspector(async()=>{
  started++
  return {async recognize(){assert.equal(++pending,1);await new Promise(r=>setImmediate(r));pending--;return {data:{text:'新闻'}}},
    async terminate(){stopped++}}
 })
 const results=await Promise.all([2,3,2].map(n=>inspectCandidate({...clean,bands:Array(n).fill(crop)},n,reader)))
 await reader.close()
 assert.deepEqual(results.map(r=>r.frameChecks),[2,3,2])
 assert(results.every(r=>r.ok&&!r.overlay&&!('bands' in r)))
 assert.equal(started,1);assert.equal(stopped,1)
})
test('Blocked, truncated and unreadable bands are never promoted to inspected editions',async()=>{
 let opens=0
 const reader=createInspector(async()=>{opens++;throw Error('offline')})
 const plain=await inspectCandidate({...clean,bands:[crop]},0,reader)
 assert.deepEqual(plain,clean)
 const bad={ok:false,error:'blockedRequest'}
 assert.deepEqual(await inspectCandidate({...bad,bands:[crop]},3,reader),bad)
 for(const bands of [[crop],['not an image',crop],[crop,crop,crop],['/9j/'+'A'.repeat(900001),crop]]){
  const r=await inspectCandidate({...clean,bands},2,reader)
  assert(!r.ok&&r.error==='screenUnavailable'&&!('bands' in r))
 }
 assert.equal(opens,0)
 const r=await inspectCandidate({...clean,bands:[crop,crop]},2,reader)
 assert(!r.ok&&r.error==='screenUnavailable')
 await reader.close()
 assert.equal(opens,1)
})
