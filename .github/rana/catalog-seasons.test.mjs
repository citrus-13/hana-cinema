import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {digest} from './rules.mjs'
import {bindCatalogSeasons} from './catalog-seasons.mjs'
import {groupRequests} from './discovery.mjs'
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
 assert.equal(spec.length,3)
 assert.equal(spec.reduce((n,c)=>n+c.parts.length,0),20)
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
