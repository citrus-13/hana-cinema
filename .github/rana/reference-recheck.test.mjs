import test from 'node:test'
import assert from 'node:assert/strict'
import {recoverReferences} from './reference-recheck.mjs'
import {digest} from './rules.mjs'
import {comparableTiming} from './show-editions.mjs'

const pass={ok:true,width:1920,height:1080,duration:1790,ms:100,adSignals:0,frameChecks:3,overlay:false}
function input(k=1){
 const key=String(k),l={url:'https://bfikuncdn.com/test/'+key+'/index.m3u8',provider:'8',state:'ok'}
 const film={id:'season',doubanId:'2360882',kind:'剧集'},ep={key,lines:[l]}
 const t={reference:true,minimum:900,film,ep,l,r:{ok:false,error:'hlsError',mediaStage:'segment-server'}}
 const q={x:{id:film.doubanId,film:{id:film.id},tv:true},ep:{key,url:'https://hn.bfvvs.com/spare/'+key+'/index.m3u8'},
  num:22,showEdition:true,group:'pair',row:{externalId:'119595',kind:'剧集'}}
 return {t,c:{q,r:{...pass}},s:{timings:{}},elapsed:61000,options:{deadline:Date.now()+490000,pausedHosts:new Set()}}
}
const good=()=>({...input(99).t,r:pass})
const attempt=(a,run=async()=>[pass])=>recoverReferences([a.t,good()],[a.c],a.s,a.elapsed,run,a.options)
test('a late retry only supplies fresh playback proof for the precise failed episode',async()=>{
 const a=input(),before=structuredClone(a)
 const out=await attempt(a,async(targets,opts)=>{
  assert.deepEqual(targets,[{url:a.t.l.url,provider:'8'}])
  assert.equal(opts.parallel,1)
  assert.equal(opts.pausedHosts,a.options.pausedHosts)
  return [pass]
 })
 assert.equal(out.accepted.length,1)
 assert.equal(out.accepted[0].l,a.t.l)
 assert.equal(out.accepted[0].r,pass)
 assert.deepEqual(a,before)
 const far=await attempt(a,async()=>[{...pass,duration:2080}])
 assert.equal(comparableTiming(a.c.q,a.c.r,2080,a.t.l,far.accepted[0].r),false)
})
test('unhealthy, blocked, denied, permanent and mismatched requests cannot be retried',async()=>{
 for(const change of [
  a=>a.t.r.error='accessDenied',a=>a.t.r.error='rateLimited',a=>a.t.r.error='blockedRequest',
  a=>a.t.r.mediaStage='segment-missing',a=>a.t.r.mediaStage='segment-format',
  a=>a.t.r.mediaStage='manifest-server',a=>a.t.r.ok=true,a=>a.t.l.state='bad',
  a=>a.t.reference=false,a=>a.options.pausedHosts.add('bfikuncdn.com'),a=>a.options.pausedHosts.add('hn.bfvvs.com'),
  a=>a.t.ep.lines=[],a=>a.c.q.ep.key='2',a=>a.c.q.x.film.id='different',a=>a.t.film.doubanId='99',
  a=>a.c.q.showEdition=false,a=>a.c.q.row.externalId='unsafe',a=>a.c.q.num=8,
  a=>a.c.r.frameChecks=2,a=>a.c.r.ok=false,a=>a.c.r.overlay=true,
  a=>a.s.misses={[digest(a.t.l.url)]:{count:1}},a=>a.elapsed=59000,a=>a.options.deadline=Date.now()+110000
 ]){
  const a=input();change(a)
  assert.equal(await attempt(a,()=>assert.fail(String(change))),undefined)
 }
 const a=input()
 assert.equal(await recoverReferences([a.t],[a.c],a.s,a.elapsed,()=>assert.fail(),a.options),undefined)
})
test('no repeat failures are recorded against a primary, including prior runtime drift',async()=>{
 const a=input()
 a.t.r.mediaStage='segment-transport'
 for(const r of [{ok:false,error:'deferred'},{ok:false,error:'accessDenied'},{...pass,duration:880}]){
  const out=await attempt(a,async()=>[r])
  assert.equal(out.accepted.length,0)
 }
 a.s.timings[digest(a.t.l.url)]=2150
 assert.equal((await attempt(a)).accepted.length,0)
 await assert.rejects(attempt(a,async()=>[]),/Incomplete reference/)
})
test('work is capped and keeps 90 seconds of headroom after the usual playback budget',async()=>{
 const all=Array.from({length:15},(_,i)=>input(i+1)),a=all[0]
 for(const [ms,n] of [[490000,8],[143000,2]]){
  const out=await recoverReferences([good(),a.t,...all.map(x=>x.t)],all.map(x=>x.c),a.s,a.elapsed,
   async targets=>targets.map(()=>pass),{...a.options,deadline:Date.now()+ms})
  assert.equal(out.accepted.length,n)
  assert.equal(new Set(out.accepted.map(t=>t.l.url)).size,n)
 }
})
