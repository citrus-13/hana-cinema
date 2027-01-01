import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {digest,plan} from './rules.mjs'
import {bindCatalogSeasons} from './catalog-seasons.mjs'
import {groupRequests,reviewSeasonListings} from './discovery.mjs'
import {newTarget} from './run.mjs'
const now=Date.parse('2027-01-01T14:00:00Z')
const spec=JSON.parse(readFileSync(new URL('./catalog-seasons.json',import.meta.url)))
const id='63c3dacbf2c3af08d0d9'
const hash=v=>digest(JSON.stringify(v))
const addr=(num,k)=>'https://'+(num===23?'hd.kuktxu.com':'hn.bfvvs.com')+'/fixture/a'+k+'/index.m3u8'
const f={id,title:'三体第一季',kind:'剧集',year:'2024',area:'美国',genres:'欧美剧',director:'导演甲',actors:'甲,乙,丙',episodeCount:8}
const keys=Array.from({length:8},(_,i)=>i+1)
const episodes=keys.map(k=>({key:String(k),title:'第0'+k+'集',lines:[
 {provider:'10',state:'unknown',url:'https://example.org/legacy/'+k},
 ...k<=2?[22,23].map(n=>({provider:String(n),url:addr(n,k),state:'ok'})):[]
]}))
const state=()=>({catalog:{films:[{...f}]},items:{[id]:structuredClone(episodes)}})
const rows=[22,23].map(num=>({...f,externalId:num+'123',subjectId:num===23?'35196946':undefined,audio:'英语',
 episodes:keys.map(k=>({key:String(k),title:'第'+k+'集',url:addr(num,k)}))}))
const record={id,subject:'35196946',original:'10',
 old:hash([id,f.title,f.year,f.area,f.actors,f.director,f.alias,f.genres,episodes.map(e=>digest(e.lines[0].url))]),
 sources:rows.map((r,i)=>({code:r.externalId,binding:hash([id,22+i,r.externalId,r.subjectId,r.kind,r.title,r.year,r.area,r.actors,
  r.director,r.audio,r.genres,r.alias])})),anchors:[[0,22],[1,22]],
 parts:keys.map(k=>[digest(addr(22,k)),digest(addr(23,k)),2900+k])}
const live=bindCatalogSeasons([record])
const playback={ok:true,ms:420,width:1920,height:1080,duration:2903,adSignals:0,overlay:false,frameChecks:3}

test('season records cover only reviewed IDs, with multiple anchors, two distinct addresses and no raw media in the map',()=>{
 assert(!JSON.stringify(spec).includes('://'))
 assert.equal(spec.length,4)
 assert.equal(spec.reduce((n,c)=>n+c.parts.length,0),38)
 assert.throws(()=>bindCatalogSeasons([record,record]))
 for(const delta of [{id:'another'},{subject:'9999999'},{anchors:[[1,22],[1,23]]},{old:''},{parts:record.parts.slice(1)},
   {parts:record.parts.map(p=>[p[0],p[0],p[2]])}])assert.throws(()=>bindCatalogSeasons([{...record,...delta}]))
})
test('one multi-ID lookup per catalog uses its own group and a bounded refresh interval',()=>{
 const s=state(),request=live.request(s,23,now)
 assert.deepEqual(request,{mode:'detail',ids:['23123'],catalogSeason:true})
 assert.equal(groupRequests([request,{mode:'search',query:'三体'},{...request},{...request,ids:['10101']}]).length,3)
 s.catalogSeasonAt={23:now}
 assert(!live.request(s,23,now+3600000))
 assert(live.request(s,23,now+6*3600000))
 assert(!live.request(s,8,now))
 s.catalog.films.push({...f,id:'duplicate',doubanId:'35196946'})
 assert(!live.request(s,23,now+7*3600000))
})
test('rejects unconfirmed identities, mismatched sequences, duplicates and inactive opening anchors',()=>{
 const s=state(),row=rows[1],get=r=>live.collect(s,23,[r],now)
 assert.deepEqual(get(row).map(q=>q.ep.key),['3','4','5','6','7','8'])
 assert.equal(live.collect(s,23,[row,row],now).length,0)
 for(const mod of [{year:'2023'},{area:'中国大陆'},{title:'三体第二季'},{subjectId:''},{actors:'其它'},{audio:'国语'},
   {episodes:row.episodes.slice(1)},{episodes:[...row.episodes].reverse()}])assert.equal(get({...row,...mod}).length,0)
 s.items[id][0].lines[1].state='bad'
 assert.equal(get(row).length,0)
})
test('one episode can be added only with its own playback proof and no duplicated, blocked or already served source',()=>{
 const s=state(),q=live.collect(s,23,[rows[1]],now)[0]
 assert(live.accepts(s,q,playback,now))
 assert.equal(newTarget(q).samples,3)
 for(const mod of [{duration:2907},{overlay:true},{adSignals:1},{frameChecks:2},{ok:false},{width:480}])
  assert(!live.accepts(s,q,{...playback,...mod},now))
 for(const mod of [{at:now+1},{at:now-36*3600000},{num:22},{seasonRepair:true},{group:'standby'},{ep:rows[1].episodes[1]}])
  assert(!live.accepts(s,{...q,...mod},playback,now))
 for(const field of ['overlayHits','failedParts','probeRetry']){
  s[field]={[digest(q.ep.url)]:now+60000}
  assert(!live.accepts(s,q,playback,now))
  delete s[field]
 }
 s.items[id][2].lines.push({state:'ok',provider:'23',url:q.ep.url})
 assert(!live.accepts(s,q,playback,now))
})

function signalFixture(){
 const id='3a78ce1881deb2dc4e6a'
 const f={id,title:'泰版信号',kind:'剧集',year:'2023',area:'泰国',genres:'悬疑',director:'导演甲',actors:'甲,乙',episodeCount:10}
 const parts=Array.from({length:18},(_,i)=>i+1)
 const original=parts.slice(0,10).map(i=>({key:String(i),title:'第'+String(i).padStart(2,'0')+'集',
  lines:[{provider:'8',state:'ok',url:'https://bfikuncdn.com/fixture/original'+i+'/index.m3u8'}]}))
 const s={catalog:{films:[f]},items:{[id]:original},catalogSeasonAt:{22:now-1200000,23:now-1200000}}
 const listings=[22,23].map(num=>({...f,externalId:num===23?'49240':'80581',subjectId:num===23?'35460201':undefined,
  title:'信号 2323',audio:'泰语',episodes:parts.map(k=>({key:String(k),title:'第'+k+'集',url:addr(num,k)}))}))
 const card={id,subject:'35460201',original:'8',anchors:[[0,8],[9,8]],
  old:hash([id,f.title,f.year,f.area,f.actors,f.director,f.alias,f.genres,original.map(e=>digest(e.lines[0].url))]),
  sources:listings.map((r,i)=>({code:r.externalId,binding:hash([id,22+i,r.externalId,r.subjectId,r.kind,r.title,r.year,r.area,r.actors,r.director,r.audio,r.genres,r.alias])})),
  parts:parts.map(i=>[digest(addr(22,i)),digest(addr(23,i)),3500+i])}
 return {s,card,original,f,listings,api:bindCatalogSeasons([card])}
}
test('only the 18-part Thai listing can extend its exact ten original selectors',()=>{
 const {s,card,original,listings,api}=signalFixture()
 assert.deepEqual(api.request(s,22,now).ids,['80581'])
 assert.deepEqual(api.request(s,23,now).ids,['49240'])
 assert.throws(()=>bindCatalogSeasons([{...card,anchors:[[0,22],[9,23]]}]))
 assert.throws(()=>bindCatalogSeasons([{...card,parts:card.parts.slice(0,17)}]))
 const r=listings[1]
 for(const change of [{episodes:r.episodes.slice(0,10)},{episodes:[...r.episodes].reverse()},{audio:'国语'},{title:'信号'},{subjectId:''}])
  assert.equal(api.collect(s,23,[{...r,...change}],now).length,0)
 s.catalogSeasonAt['23|49240']=now
 assert(!api.request(s,23,now))
 assert(api.request(s,22,now))
 assert(api.request(s,23,now+6*3600000))
 original[9].lines[0].state='unknown'
 assert(!api.request(s,22,now))
})
test('a later episode can be verified first without renumbering gaps or accepting the wrong media',()=>{
 const {s,original,listings,f,api}=signalFixture()
 const choices=api.collect(s,22,[listings[0]],now)
 const q=choices.find(t=>t.ep.key==='18'),r={...playback,duration:3518}
 assert(q&&api.accepts(s,q,r,now))
 assert(!api.accepts(s,{...q,group:'general'},r,now))
 assert(!api.accepts(s,{...q,ep:{...q.ep,url:listings[0].episodes[16].url}},r,now))
 assert(!api.accepts(s,q,{...r,duration:3599},now))
 original.push({...q.ep,lines:[{provider:'22',url:q.ep.url,state:'ok'}]})
 f.episodeCount=11
 assert(!api.accepts(s,q,r,now))
 assert(api.accepts(s,choices.find(t=>t.ep.key==='11'),{...r,duration:3511},now))
 assert(api.collect(s,23,[listings[1]],now).some(t=>t.ep.key==='18'&&t.group==='general'))
 original.at(-1).lines[0].url=listings[0].episodes[16].url
 assert(!api.request(s,22,now))
})

test('Revisit known gaps during discovery without widening chart, publication or pair jobs',()=>{
 for(const mode of ['fill','daily','bootstrap','discover','charts','pairs','check','publish']){
  const job=plan(mode,now)
  assert.equal(reviewSeasonListings({...job,accelerate:true}),['fill','daily','bootstrap','discover'].includes(mode))
  assert.equal(reviewSeasonListings(job),['fill','daily','bootstrap'].includes(mode))
  assert(!reviewSeasonListings({...job,dry:true,accelerate:true}))
 }
})
