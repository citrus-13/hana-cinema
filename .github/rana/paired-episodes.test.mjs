import test from 'node:test'
import assert from 'node:assert/strict'
import {interruptedReference,measuredPair,recoverPaired} from './paired-episodes.mjs'
import {checkPlayback} from './rules.mjs'
const fresh={ok:true,width:1920,height:1080,adSignals:0,duration:1722,ms:600,overlay:false,frameChecks:3}
const old={adSignals:4},timeline={count:4,seconds:70.56,duration:1795}
const partial={ok:false,error:'hlsError',mediaStage:'segment-server',adSignals:4,duration:0,interruptedTimeline:timeline}

test('the interrupted route fails playback even with a complete timeline',()=>{
 assert.equal(checkPlayback(partial,'剧集'),false)
 assert.equal(interruptedReference(partial,old,1722,4),true)
 assert.equal(interruptedReference({...partial,mediaStage:'segment-transport',duration:1795},old,1722,4),true)
 for(const change of [{ok:true},{error:'accessDenied'},{error:'rateLimited'},{error:'blockedRequest'},
  {error:'timeout'},{mediaStage:'segment-missing'},{mediaStage:'manifest-transport'},
  {mediaStage:'level-server'},{duration:1686},{adSignals:3},{interruptedTimeline:null}]){
  assert.equal(interruptedReference({...partial,...change},old,1722,4),false)
 }
})
test('the original and both replacement timelines must agree',()=>{
 const valid=(r,sec)=>interruptedReference({...partial,interruptedTimeline:r},old,sec,4)
 assert.equal(valid({...timeline,count:3},1722),false)
 assert.equal(valid({...timeline,seconds:17.64},1722),false)
 assert.equal(valid({...timeline,duration:NaN},1722),false)
 assert.equal(valid(timeline,1684),false)
 assert.equal(valid(timeline,1762),false)
 assert.equal(valid(timeline,1722),true)
})
test('require two positive, screened and matching playback results',()=>{
 assert.equal(measuredPair(fresh,{...fresh,duration:1723},1722),true)
 for(const change of [{ok:false},{error:'blockedRequest'},{width:1280},{height:720},{duration:1723.01},
  {overlay:true},{adSignals:1},{frameChecks:2},{overlay:undefined},{ms:-1},{duration:NaN}]){
  assert.equal(measuredPair(fresh,{...fresh,...change},1722),false)
 }
 assert.equal(measuredPair(fresh,fresh,1725),false)
})
test('no target, insufficient time or missing proof makes no requests',async()=>{
 const unused=()=>assert.fail('should not call the player')
 const options={pausedHosts:new Set(),deadline:Date.now()+500000}
 const eligible={r:partial,film:{id:'72859d384e612db8b727'}}
 const s={catalog:{films:[]}}
 for(const references of [[],[eligible],[{r:fresh}],[{...eligible,film:{id:'other'}}]]){
  assert.equal(await recoverPaired(s,references,[],[],new Set(),Date.now(),unused,options),undefined)
 }
 assert.equal(await recoverPaired({},[eligible],[],[],new Set(),Date.now(),unused,{deadline:Date.now()+50000}),undefined)
})
