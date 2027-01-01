import assert from 'node:assert/strict'
import test from 'node:test'
import {runtimeReview} from './runtime-review.mjs'
import {digest} from './rules.mjs'
const now=Date.now()
const line=(provider,host,path)=>({url:'https://'+host+'/'+path+'/index.m3u8',provider,state:'ok',checkedAt:now})
function sample(){
 const f={id:'film',doubanId:'50000001',title:'样片',year:'2014',kind:'电影',area:'英国',episodeCount:1,
  actors:'一号,二号,三号,四号,五号',rating:'8.1'}
 const row={...f,externalId:'188',subjectId:f.doubanId,director:'样例',audio:'英语',
  episodes:[{title:'英语',key:'英语',url:'https://svip11.czzyplay.com/third/index.m3u8'}]}
 const a=line('23','hd.kuktxu.com','long'),b=line('8','bfikuncdn.com','short')
 const e={key:'1',title:'正片',lines:[b,a]}
 const s={catalog:{films:[f]},items:{film:[e]}}
 const rec={id:f.id,subject:row.subjectId,title:f.title,year:f.year,area:f.area,code:'188',credits:5,reference:digest(a.url),
  shorter:digest(b.url),current:4400,observed:3730,backup:digest(row.episodes[0].url),seconds:4391,
  bind:digest(JSON.stringify([row.kind,row.area,row.audio,row.director,row.actors,[['英语','英语',digest(row.episodes[0].url)]]]))}
 const review=runtimeReview([rec])
 const cards=review.needed(s,now),[q]=review.choices(cards,[row],now,new Set())
 const r={ok:true,width:1920,height:1080,duration:4391,adSignals:0,ms:600,overlay:false,frameChecks:3}
 assert(q)
 return {a,b,f,e,s,rec,review,cards,q,row,r}
}
test('match the longer reference by exact identity, never by order',()=>{
 const {a,b,f,e,review,q,r}=sample()
 assert.equal(review.anchor(f,e),a)
 assert.equal(review.agrees(f,e,q,r,4400),true)
 assert.equal(review.agrees(f,e,q,r,3730),false)
 assert.equal(review.agrees(f,e,q,r,4404),false)
 e.lines=[a,b]
 assert.equal(review.agrees(f,e,q,r,4400),true)
 a.checkedAt--
 assert.equal(review.agrees(f,e,q,r,4400),false)
})
test('bind both old addresses, identity and the complete unmodified alternate catalog entry',()=>{
 for(const edit of [
  o=>o.f.id='another',o=>o.f.year='2012',o=>o.f.area='美国',o=>o.f.title='另一部',o=>o.f.doubanId='7',o=>o.f.actors='一号,二号',
  o=>o.f.credit='rights',o=>o.a.provider='8',o=>o.b.state='bad',o=>o.b.url+='a',o=>o.a.url+='a',
  o=>o.e.key='2',o=>o.e.lines.pop(),o=>o.e.lines.push(o.a),o=>o.row.director='其他',
  o=>o.row.externalId='177',o=>o.row.subjectId='8',o=>o.row.actors='一号,二号',o=>o.row.audio='国语',
  o=>o.q.ep.url+='a',o=>o.q.ep.title='国语',o=>o.q.ep.key='2',o=>o.q.num=8,o=>o.q.x.id='88',
  o=>o.q.group='pair',o=>o.q.runtimeReview=false,o=>o.q.x.film.id='other',o=>o.q.at--,
  o=>o.row.episodes.push(o.row.episodes[0]),o=>o.row.episodes[0].title='预告',o=>o.row.episodes[0].url+='a'
 ]){
  const o=sample();edit(o)
  assert.equal(o.review.agrees(o.f,o.e,o.q,o.r,4400),false,String(edit))
 }
})
test('reject failed or ambiguous details, overlays, ads, weak video proof and stale or changed durations',()=>{
 const {f,e,review,q,r,cards,row}=sample()
 for(const edit of [{ok:false},{width:639},{height:359},{adSignals:1},{frameChecks:2},{overlay:true},
  {overlay:undefined},{duration:4395},{duration:NaN},{duration:4200}]){
  assert.equal(review.agrees(f,e,q,{...r,...edit},4400),false)
 }
 assert.deepEqual(review.choices(cards,[],now,new Set()),[])
 assert.deepEqual(review.choices(cards,[row,row],now,new Set()),[])
 assert.deepEqual(review.choices(cards,[row],now,new Set([q.ep.url])),[])
})
test('respect subject ambiguity, consent to retain earlier versions, origin cooldown and existing retry windows',()=>{
 for(const label of ['failedParts','probeRetry','overlayHits','pilotTopics','mediaCooldown','duplicate']){
  const {s,f,rec,review}=sample()
  if(label==='duplicate')s.catalog.films.push({...f,id:'new'})
  else s[label]={[label==='pilotTopics'?digest(review.topic):label==='mediaCooldown'?'hd.kuktxu.com':rec.backup]:now+60000}
  assert.deepEqual(review.needed(s,now),[],label)
 }
})
