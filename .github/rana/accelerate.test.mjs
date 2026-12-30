import test from 'node:test'
import assert from 'node:assert/strict'
import {extraMatches,additionalChecks,saveBatch} from './accelerate.mjs'
import {discover} from './discovery.mjs'
import {plan,digest} from './rules.mjs'
import {searchCursors} from './state.mjs'
const now=Date.parse('2026-12-30T12:00:00Z')
function fixture(n=2,count=24){
 const s={catalog:{films:[],board:{movie:[],tv:[],showing:[],fresh:[],top250:[]}},queue:[],items:{},misses:{},timings:{},retry:{}}
 for(let i=0;i<=n;i++){
  const tv=i!==0,id=String(100+i),subjectId=String(100000+i),title='示例'+i
  const film={id,year:'2025',doubanId:subjectId,area:'美国',kind:tv?'剧集':'电影',title,episodeCount:tv?count:1,verified:1}
  s.catalog.films.push(film)
  s.items[id]=Array.from({length:film.episodeCount},(_,j)=>{
   const key=String(j+1),name=tv?'第'+key+'集':'正片'
   const l={state:'ok',provider:'23',url:'https://hd.kuktxu.com/main/'+id+'/'+key+'/index.m3u8'}
   const x={id:subjectId,title,year:film.year,tv}
   s.queue.push({x,row:{...film,subjectId},ep:{key,title:name,url:'https://bfikuncdn.com/spare/'+id+'/'+key+'/index.m3u8'},at:now,score:62,num:8,group:'general'})
   return {key,title:name,lines:[l]}
  })
 }
 return s
}
test('An independent batch includes movies and unseeded late episodes without repeating a scheduled episode',()=>{
 const s=fixture()
 const result=additionalChecks(s,[],[s.queue[1]],now,60)
 assert.equal(result.candidates.length,48)
 assert(result.candidates.some(q=>!q.x.tv))
 assert.equal(result.candidates.filter(q=>q.ep.key==='24').length,2)
 assert(!result.candidates.includes(s.queue[1]))
 const duplicate={...s.queue[2],ep:{...s.queue[2].ep,url:'https://bfikuncdn.com/alt/index.m3u8'}}
 assert.equal(extraMatches(s,[s.queue[2],duplicate],now,10).length,1)
})
test('Extra checks reject mismatches, cooling links, same source, double coverage and non-target series',()=>{
 const s=fixture(1,9)
 const rows=s.queue.slice(1),parts=s.items['101']
 rows[0].row.subjectId='9080706'
 rows[1].row.year='2024'
 rows[2].row.title='未核对'
 rows[3].ep.key='42'
 rows[4].num=23
 rows[4].ep.url='https://hd.kuktxu.com/repeated/index.m3u8'
 parts[5].lines.push({provider:'8',state:'ok',url:'https://bfikuncdn.com/already/index.m3u8'})
 s.failedParts={[digest(rows[6].ep.url)]:now}
 rows[7].row.genres='会员版'
 assert.deepEqual(extraMatches(s,rows,now,30),[rows[8]])
 s.catalog.films[1].area='中国大陆'
 assert.deepEqual(extraMatches(s,rows,now,30),[])
})
test('Existing unknowns share the same episode budget, failures and holds cannot be promoted early',()=>{
 const s=fixture(2,4)
 for(const q of s.queue.slice(1)){
  const ep=s.items[q.row.id][Number(q.ep.key)-1]
  ep.lines.push({provider:'8',state:'unknown',url:q.ep.url})
 }
 s.items['101'][0].lines[1].checkedAt=now-100
 s.items['102'][0].lines[1].state='bad'
 const b=additionalChecks(s,[],[],now,16)
 assert.equal(b.reviews.length,4)
 assert.equal(b.candidates.length,1)
 assert.equal(b.reviews.filter(t=>t.ep.key==='1').length,0)
 assert(b.reviews.every(t=>t.backup&&t.samples===2))
})
test('Preserve unattempted items without advancing the cursor past a deferred report',()=>{
 const s=fixture()
 const qs=extraMatches(s,s.queue,now,13)
 s.batchQueue=qs
 saveBatch(s,[{q:qs[1],r:{ok:true}},{q:s.queue.at(-1),r:{error:'deferred'}}],new Set([qs[1].ep.url]))
 assert.equal(s.batchQueue.length,12)
 assert.equal(searchCursors(s).batchSeriesAfter,qs[1].x.id)
 assert.equal(extraMatches(s,s.batchQueue.concat(s.queue),now,2)[1].x.id,s.queue.at(-1).x.id)
})
test('A saturated first-source queue retains its full 550 slots plus exact-match later episodes',async()=>{
 const s=fixture(20,24)
 const sample=s.queue[0]
 for(let i=0;i<600;i++){
  s.queue.push({...sample,x:{...sample.x,id:'extra'+i},score:105,ep:{...sample.ep,url:'https://bfikuncdn.com/new/'+i+'/index.m3u8'}})
 }
 await discover(s,{...plan('fill',now),accelerate:true},{feedErrors:0},now,{fetcher:async()=>[],wait:async()=>{},get:null,lookupSubject:async()=>null})
 assert.equal(s.queue.length,550)
 assert(s.queue.filter(q=>q.x.id.startsWith('extra')).length>=360)
 assert.equal(s.batchQueue.length,320)
 assert(s.batchQueue.some(q=>q.ep.key==='24'))
 assert.equal(additionalChecks(s,[],[],now,240).candidates.length,240)
})
