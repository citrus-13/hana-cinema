import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {discoverPairs,admitPair} from './pairing.mjs'
import {charts,digest} from './rules.mjs'
import {catalogBatches} from './catalog-batches.mjs'

const now=Date.parse('2026-12-30T20:00:00Z'),hour=3600000
const sites=[{line:8}]
function fixture(n=4){
 const s={catalog:{films:[],board:Object.fromEntries(charts.map(k=>[k,[]]))},items:{},queue:[],retry:{},misses:{},timings:{},catalogEntries:[]}
 const rows=[]
 for(let i=0;i<n;i++){
  const id=String(i+1).padStart(20,'0'),doubanId=String(88000000+i),title='测试批次电影'+i
  const f={id,doubanId,kind:'电影',title,year:'2019',area:'美国',actors:'演员甲,演员乙',episodeCount:1,verified:1}
  s.catalog.films.push(f)
  s.items[id]=[{key:'1',title:'正片',lines:[{provider:'23',state:'ok',url:'https://hd.kuktxu.com/old/'+id+'/index.m3u8'}]}]
  const externalId=String(556000+i)
  s.catalogEntries.push([8,externalId,doubanId,now-hour,0])
  rows.push({title,kind:f.kind,year:f.year,area:f.area,actors:f.actors,genres:'剧情',externalId,subjectId:doubanId,
   episodes:[{key:'1',title:'正片',url:'https://bfikuncdn.com/new/'+id+'/index.m3u8'}]})
 }
 return {s,rows}
}
async function run({s,rows},adjust=r=>r,at=now,opt={}){
 const stats={feeds:0,feedErrors:0},calls=[]
 const result=await discoverPairs(s,{pairs:true,accelerate:true,pilots:false},stats,at,{
  sites,wait:async()=>{},fetcher:async(p,request)=>{
   calls.push(request)
   if(request.mode==='detail')return adjust(structuredClone(rows.filter(r=>request.ids.includes(r.externalId))))
   return rows.filter(r=>r.title===request.query)
  },...opt})
 return {...result,stats,calls}
}
test('An exact multi-title response replaces only the covered name searches',async()=>{
 const data=fixture(11),a=await run(data)
 assert.equal(a.calls.length,4)
 assert.equal(a.calls[0].mode,'detail')
 assert.equal(a.calls[0].ids.length,8)
 assert.equal(new Set(a.calls[0].ids).size,8)
 assert.equal(a.stats.catalogBatches.saved,8)
 assert.equal(a.stats.catalogBatches.matched,8)
 assert.equal(a.stats.catalogBatches.parts,8)
 assert.equal(a.stats.backupSearches,11)
 assert.equal(a.pool.length,11)
 assert.equal(new Set(a.pool.map(t=>t.x.id)).size,11)
 assert(data.s.pairMovieAfter)
 const q=a.pool[0],f=data.s.catalog.films.find(t=>t.doubanId===q.x.id),entry=data.s.items[f.id][0]
 const ok={ok:true,width:1920,height:1080,duration:5420,frameChecks:3,overlay:false}
 assert(admitPair(f,entry,q,ok))
 assert(!admitPair(f,entry,q,{...ok,overlay:true}))
 assert(!admitPair(f,entry,q,{...ok,frameChecks:2}))
 assert(!admitPair(f,entry,{...q,row:{...q.row,subjectId:'99999990'}},ok))
 assert.equal(entry.lines.length,1)
})
test('Only public IDs and timestamps survive reuse; exact name searches teach the next pass',async()=>{
 const data=fixture(4)
 data.s.catalogEntries=[]
 const first=await run(data)
 assert.equal(first.calls.length,4)
 assert.equal(data.s.catalogEntries.length,4)
 assert(!JSON.stringify(data.s.catalogEntries).includes('http'))
 assert(!JSON.stringify(data.s.catalogEntries).includes('测试'))
 const second=await run(data,undefined,now+hour)
 assert.equal(second.calls.length,1)
 assert.equal(second.stats.catalogBatches.saved,4)
 const third=await run(data,undefined,now+2*hour)
 assert.equal(third.stats.catalogBatches.requests,0)
 const later=await run(data,undefined,now+8*hour)
 assert.equal(later.stats.catalogBatches.saved,4)
 const expired=await run(data,undefined,now+8*24*hour)
 assert.equal(expired.stats.catalogBatches.requests,0)
})
test('Missing, duplicate, switched and unsolicited records cannot skip the original name query',async()=>{
 const data=fixture(8)
 const a=await run(data,rows=>[
  rows[0],rows[1],rows[1],{...rows[2],subjectId:rows[1].subjectId},
  {...rows[3],title:'同名续集'},{...rows[4],year:'1980'},
  {...rows[5],kind:'剧集'},{...rows[6],externalId:'777777777'}])
 assert.equal(a.calls.length,8)
 assert.equal(a.pool.length,8)
 assert.equal(a.stats.catalogBatches.matched,1)
 assert.equal(a.stats.catalogBatches.unexpected,7)
 assert.equal(a.stats.catalogBatches.saved,1)
 assert(a.pool.every(t=>t.row.title===t.x.title&&t.row.year===t.x.year))
})
test('An ID serving an unsupported or held link never suppresses a name search',async()=>{
 const data=fixture()
 const a=await run(data,rows=>{
  rows[0].episodes[0].url='https://unrelated.example/test.m3u8'
  rows[1].episodes[0].key='2'
  data.s.probeRetry={[digest(rows[2].episodes[0].url)]:now+hour}
  return rows
 })
 assert.equal(a.stats.catalogBatches.saved,1)
 assert.equal(a.calls.length,4)
 assert.equal(a.pool.length,3)
 assert(!a.pool.some(q=>q.ep.url.includes('unrelated')))
})
test('Private queue corruption, singletons, duplicate directory IDs and unsupported services fall back to names',async()=>{
 const data=fixture()
 data.s.catalogEntries=[
  null,[8,'../x','88000001',now-1,0],[8,'7,8','88000000',now-1,0],
  [41,'333333','88000001',now-1,0],[8,'7','88000000',now-1,0],
  [8,'7','88000001',now-1,0],[8,'999999','88000003',now+hour,0],
  [8,'9','88000003',now-1,0]]
 const got=await run(data)
 assert.equal(got.stats.catalogBatches.requests,0)
 assert.equal(got.pool.length,4)
 assert.equal((await run(fixture(1))).stats.catalogBatches.requests,0)
})
test('The previous queue, an existing backup or the same provider are not another lookup target',async()=>{
 const data=fixture(5),{s,rows}=data
 const [a,b,c]=s.catalog.films
 s.items[a.id][0].lines[0].provider='8'
 s.items[b.id][0].lines.push({provider:'15',state:'ok',url:'https://vod1.maowushi.com/new/1/index.m3u8'})
 s.pairQueue=[{x:{id:c.doubanId},ep:rows[2].episodes[0],num:8,row:rows[2],group:'pair',at:now-hour}]
 const result=await run(data)
 assert.deepEqual(result.calls[0].ids,rows.slice(3).map(r=>r.externalId))
 assert(!result.pool.some(q=>[a.doubanId,b.doubanId].includes(q.x.id)))
})
test('A provider denial on a grouped request pauses that provider immediately and preserves the cursor',async()=>{
 for(const httpStatus of [401,403,418,429]){
  const data=fixture(),fail=()=>{throw Object.assign(Error('no access'),{httpStatus})}
  const got=await run(data,fail)
  assert.equal(got.calls.length,1)
  assert.equal(got.stats.catalogBatches.errors,1)
  assert.equal(got.pool.length,0)
  assert(!data.s.pairMovieAfter)
  assert.equal(data.s.pairCooldown[8],now+24*hour)
  assert.equal((await run(data,undefined,now+hour)).calls.length,0)
 }
})
test('Transient detail failures leave room for the name search and a full query budget adds no requests',async()=>{
 const got=await run(fixture(),()=>{throw new Error('Temporary service error')})
 assert.equal(got.calls.length,5)
 assert.equal(got.pool.length,4)
 const {s}=fixture(),idx={byId:new Map(s.catalog.films.map(f=>[f.doubanId,f])),ready:new Map(s.catalog.films.map(f=>[f.id,f]))}
 const plan=catalogBatches(s,idx,now,sites,Array.from({length:96},(_,i)=>String(i)),new Map(),f=>f.title,()=>false)
 assert.equal(plan.plans.size,0)
 assert(!(await run(fixture(),undefined,now,{deadline:Date.now()+1000})).calls.some(c=>c.mode==='detail'))
})
test('An individual season or incomplete list cannot mark an entire series as searched',async()=>{
 const data=fixture(3),{s,rows}=data
 for(let i=0;i<3;i++){
  const f=s.catalog.films[i],r=rows[i]
  f.kind=r.kind='剧集';f.episodeCount=2
  f.title=r.title='测试分集'+i
  const ep=s.items[f.id][0]
  ep.title=r.episodes[0].title='第01集'
  s.items[f.id].push({key:'2',title:'第02集',lines:[{...ep.lines[0],url:ep.lines[0].url.replace('/old/','/old-second/')}]})
  r.episodes.push({key:'2',title:'第02集',url:r.episodes[0].url.replace('/new/','/new-second/')})
 }
 const one=await run(data,rs=>{rs[1].episodes.pop();return rs})
 assert.equal(one.stats.catalogBatches.saved,2)
 assert.equal(one.pool.length,6)
 assert.equal(one.calls[1].query,rows[1].title)
})
test('The bundled directory keys are numeric, unique and contain no playback addresses',()=>{
 const seed=JSON.parse(readFileSync(new URL('./catalog-entries.json',import.meta.url)))
 const seen=new Set(),titles=new Set()
 for(const v of seed){
  const [num,entry,id]=v
  assert.equal(v.length,3)
  assert([8,12,13,15,22,23,25].includes(num))
  assert(/^[1-9]\d{0,11}$/.test(entry)&&/^[1-9]\d{4,9}$/.test(id))
  assert(!seen.has(num+'|'+entry)&&!titles.has(num+'|'+id))
  seen.add(num+'|'+entry);titles.add(num+'|'+id)
 }
})
