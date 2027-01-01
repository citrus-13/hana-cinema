import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {digest} from './rules.mjs'
import {bindSeason} from './season-recovery.mjs'

const now=Date.parse('2027-01-01T10:00:00Z')
const spec=JSON.parse(readFileSync(new URL('./season-recovery.json',import.meta.url)))
const f={id:spec.id,title:spec.title,area:spec.area,year:spec.year,kind:'剧集',actors:'甲乙,丙丁',director:'导演甲'}
const items=Array.from({length:10},(_,i)=>({key:String(i+1),title:'第'+String(i+1).padStart(2,'0')+'集'}))
const row={title:spec.name,kind:f.kind,year:f.year,subjectId:spec.subject,area:f.area,audio:'日语',actors:f.actors,
 director:f.director,genres:'喜剧',externalId:'691711',episodes:items.map(e=>({...e,url:'https://bfikuncdn.com/school/'+e.key+'/index.m3u8'}))}
const def=structuredClone(spec)
const e=def.editions.find(e=>e.site===8)
e.code=row.externalId
e.binding=digest(JSON.stringify([f.id,f.title,f.year,f.area,f.actors,f.director,8,row.externalId,row.subjectId,
 row.kind,row.title,row.year,row.area,row.actors,row.director,row.audio,row.genres]))
e.parts=row.episodes.map((t,i)=>[digest(t.url),i<2?0:1500])
const live=bindSeason(def)
const state=()=>({catalog:{films:[f]},items:{[f.id]:items.slice(0,9).map((t,i)=>({...t,
 lines:i<2?[{state:'ok',url:row.episodes[i].url,provider:'8'}]:[]}))}})
const result={ok:true,frameChecks:3,overlay:false,width:1280,height:720,duration:1500}

test('no relaxed title matching or implicit new episodes for a historical card',()=>{
 assert(!JSON.stringify(spec).includes('://'))
 assert.throws(()=>bindSeason({...spec,total:11}))
 assert.throws(()=>bindSeason({...spec,editions:[e,e]}))
 const s=state(),find=(r=row)=>live.candidates(s,8,r,now)
 assert.deepEqual(find().map(q=>q.ep.key),['3','4','5','6','7','8','9','10'])
 for(const delta of [{subjectId:''},{year:'2025'},{actors:'别人'},{title:spec.title},
  {episodes:row.episodes.slice(1)},{episodes:[...row.episodes].reverse()}])assert.equal(find({...row,...delta}).length,0)
 s.items[f.id][0].lines[0].state='bad'
 assert.equal(find().length,0)
})
test('new finale requires anchors, exact playback and incomplete coverage',()=>{
 const s=state(),q=live.candidates(s,8,row,now).at(-1)
 assert.equal(q.ep.key,'10')
 assert(live.accepts(s,q,result,now))
 for(const delta of [{ok:false},{frameChecks:2},{duration:1504},{overlay:true},{height:240}])
  assert(!live.accepts(s,q,{...result,...delta},now))
 assert(!live.accepts(s,{...q,ep:row.episodes[2]},result,now+36*3600000))
 assert(!live.accepts(s,{...q,row:{...q.row,externalId:'1'}},result,now))
 s.overlayHits={[digest(q.ep.url)]:now}
 assert(!live.accepts(s,q,result,now))
 delete s.overlayHits
 s.items[f.id].push({...items.at(-1),lines:[{state:'ok',url:q.ep.url,provider:'8'}]})
 assert(!live.accepts(s,q,result,now))
})
