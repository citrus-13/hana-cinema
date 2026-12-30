import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {standbyProviders,digest} from './rules.mjs'
import {batchEntries,rememberStandbyEntries,uniqueEntry} from './standby-batch.mjs'
import {pilotSearch} from './standby.mjs'

const now=Date.parse('2026-12-30T21:40:00Z'),hour=3600000
function fixture(n=10){
 const state={catalog:{films:[]},items:{},pilotHealth:Object.fromEntries(standbyProviders.map(p=>[p.line,
  p.line===251?{tested:96,adopted:94,proven:true,misses:0}:{until:now+hour}])),
  pairPerformance:{251:{tried:186,saved:171,quiet:169,clear:162}},standbyEntries:[]}
 const rows=[]
 for(let i=0;i<n;i++){
  const id=String(i+1).padStart(20,'0'),doubanId=String(88500000+i),title='候补批次电影'+i
  const f={id,doubanId,kind:'电影',title,year:'2018',area:'美国',actors:'演员甲,演员乙',episodeCount:1,verified:1}
  state.catalog.films.push(f)
  state.items[id]=[{key:'1',title:'正片',lines:[{provider:'23',state:'ok',url:'https://hd.kuktxu.com/old/'+id+'/index.m3u8'}]}]
  const externalId=String(580200+i)
  state.standbyEntries.push({id:doubanId,code:externalId,at:now-hour})
  rows.push({title,kind:f.kind,year:f.year,area:f.area,actors:f.actors,genres:'剧情',externalId,subjectId:doubanId,
   episodes:[{key:'1',title:'正片',url:'https://svip11.czzyplay.com/new/'+id+'/index.m3u8'}]})
 }
 return {state,rows}
}
const run=async({state,rows},adjust=r=>r,opts={})=>{
 const stats={},calls=[],targets=state.catalog.films.map(f=>({film:{id:f.id}}))
 const selected=await pilotSearch(state,targets,now,stats,{ordinary:new Set(),large:true,wait:async()=>{},...opts,
  fetcher:async(p,request)=>{
   assert.equal(p.line,251)
   calls.push(request)
   if(request.mode==='detail')return adjust(structuredClone(rows.filter(r=>request.ids.includes(r.externalId))))
   return rows.filter(r=>r.title===request.query)
  }})
 return {selected,calls,m:stats.pilots[251]}
}
test('Pinned directory hints contain only unique public numeric identifiers',()=>{
 const init=JSON.parse(readFileSync(new URL('./standby-entries.json',import.meta.url)))
 assert(Object.keys(init).length>1)
 assert.equal(new Set(Object.values(init)).size,Object.keys(init).length)
 for(const [id,code] of Object.entries(init)){
  assert.match(id,/^[1-9]\d{4,9}$/)
  assert.match(code,/^[1-9]\d{0,11}$/)
 }
})
test('Adopted standby rows can supply future hints, never URLs, other sites or stale data',()=>{
 const state={standbyEntries:[{id:'333333',code:'234',at:now-168*hour},{id:'555555',code:'332',at:now+1}]}
 const {rows}=fixture(7)
 const tests=rows.map(row=>({q:{x:{id:row.subjectId},num:251,row,ep:row.episodes[0],group:'standby'},r:{ok:true}}))
 const adopted=new Set(tests.slice(0,-1).map(t=>t.q.ep.url))
 tests[1].q.num=22;tests[2].q.x.id='888888';tests[3].r.ok=false;tests[4].q.reviewedMovie=true;tests[5].q.row.externalId='01,2'
 rememberStandbyEntries(state,tests,adopted,now)
 assert.deepEqual(state.standbyEntries,[{id:rows[0].subjectId,code:rows[0].externalId,at:now}])
 state.standbyEntries.push(...Array.from({length:600},(_,i)=>({id:String(300000+i),code:String(i+1),at:now-i})))
 rememberStandbyEntries(state,[],new Set(),now)
 assert.equal(state.standbyEntries.length,512)
})
test('Conflicting, missing, repeated and expired directory hints cannot select a row',()=>{
 const {state,rows}=fixture(7),list=state.standbyEntries
 list[0].code=list[1].code; list[2].at=now-170*hour
 list[3].code='0'; list.push({...list[4],code:'444'})
 const chosen=batchEntries(state,now,new Set(),()=>true,{})
 assert.deepEqual(chosen.map(t=>t.id),rows.slice(5).map(r=>r.subjectId))
 const t=chosen[0],r=rows[5]
 assert.equal(uniqueEntry(t,[r,r]),null)
 assert.equal(uniqueEntry(t,[{...r,subjectId:'111111'}]),null)
 assert.equal(uniqueEntry(t,[rows[6]]),null)
 assert.equal(uniqueEntry(t,rows),r)
 state.catalog.films.push({...t.film})
 assert.equal(batchEntries(state,now,new Set(),()=>true,{}).length,0)
})
test('Only proven pilots can spend a search slot on verified hints. Full matches free query slots',async()=>{
 const data=fixture(32),v=await run(data)
 assert.equal(v.m.limit,144)
 assert.deepEqual(v.m.detail,{ids:8,matched:8,chosen:8,saved:8})
 assert.equal(v.calls.length,24)
 assert.equal(v.selected.length,31)
 assert.equal(new Set(v.selected.map(q=>q.x.id)).size,31)
 assert(v.calls.slice(1).every(req=>req.mode==='search'))
 const next=await run(data)
 assert(next.calls[0].ids.every(id=>!v.calls[0].ids.includes(id)))
 assert.equal(Object.keys(data.state.pilotTopics).includes(digest('catalog-251-v1|88500000|580200')),true)
})
test('Partial detail responses keep the ordinary title lookup for every missing entry',async()=>{
 const v=await run(fixture(8),rows=>[rows[0],rows[0],{...rows[1],year:'1980'},...rows.slice(3)])
 assert.equal(v.m.detail.chosen,5)
 assert.equal(v.m.detail.saved,5)
 assert.equal(v.selected.length,8)
 assert.equal(v.calls.length,4)
 assert(v.selected.every(q=>q.row.year==='2018'))
})
test('Access restrictions pause the directory and weak results reduce batch size',async()=>{
 const data=fixture()
 const v=await run(data,()=>{throw Object.assign(new Error('denied'),{httpStatus:403})})
 assert.equal(v.calls.length,1);assert.equal(v.selected.length,0);assert(v.m.denied)
 assert.equal(data.state.pilotHealth[251].until,now+24*hour)
 const a=fixture();a.state.pairPerformance[251].clear=30
 assert.equal((await run(a)).m.limit,96)
 const b=fixture();b.state.pilotHealth[251].adopted=66
 const w=await run(b)
 assert.equal(w.m.limit,48)
 assert(!w.m.detail)
 assert(!(await run(fixture(),undefined,{deadline:Date.now()+1000})).m.detail)
 assert(!(await run(fixture(),undefined,{ordinary:null})).m.detail)
 assert(!(await run(fixture(),undefined,{large:false})).m.detail)
})
test('Reachable season hints only prioritize lookups, including when another line is waiting for playback',async()=>{
 const {sampledSeries}=await import('./audio-editions.mjs')
 const {missingPilotQueries}=await import('./standby.mjs')
 const code=JSON.parse(readFileSync(new URL('./standby-entries.json',import.meta.url)))
 assert(sampledSeries.size>0&&sampledSeries.size<=64)
 for(const id of sampledSeries){
  assert.match(id,/^[1-9]\d{4,9}$/)
  assert.match(code[id],/^[1-9]\d{0,11}$/)
 }
 const {state}=fixture(12)
 const id=[...sampledSeries][0]
 const f=state.catalog.films[11]
 Object.assign(f,{kind:'剧集',title:'已抽查电视剧',area:'美国',doubanId:id,episodeCount:2})
 state.items[f.id][0].title='第01集'
 state.items[f.id].push({key:'2',title:'第02集',lines:[{...state.items[f.id][0].lines[0],url:'https://hd.kuktxu.com/old/other/index.m3u8'}]})
 const ordinary=new Set([id+'|1',id+'|2'])
 const chosen=missingPilotQueries(state,[],ordinary,now)
 assert(chosen.queries.some(([,m])=>m.has(id)))
 assert(batchEntries(state,now,ordinary,()=>true).some(t=>t.id===id))
 const v=await run({state,rows:[]},undefined,{ordinary})
 assert.equal(v.selected.length,0)
 assert(v.calls[0].ids.includes(code[id]))
 assert.equal(state.items[f.id][0].lines.length,1)
})
