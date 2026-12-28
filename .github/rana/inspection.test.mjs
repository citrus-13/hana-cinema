import test from 'node:test'
import assert from 'node:assert/strict'
import {readBase,inspectedFilms} from './state.mjs'
import {inspected,flagged,sampled,mediaOK,onHold,reviewedFallback} from './rules.mjs'
import {compact} from './lite.mjs'
import {existsSync} from 'node:fs'
const root=existsSync('dist/catalog.json')?'dist':existsSync('catalog.json')?'.':new URL('../../',import.meta.url).pathname
const base=readBase(root)
test('Inspected list can only be derived from the exact selected stream',()=>{
 const selected=inspectedFilms(base)
 assert.deepEqual(selected,base.catalog.inspectedFilms)
 for(const [id,q] of Object.entries(selected)){
  const f=base.catalog.films.find(t=>t.id===id)
  const l=base.items[id][0].lines[0]
  assert.equal(f.episodeCount,1)
  assert(inspected(l)&&sampled(l)&&!flagged(f,l)&&mediaOK(l.url,l.provider))
  assert.equal(l.state,'ok');assert.equal(l.adSignals,0)
  assert(q.width>=1920&&q.height>=700)
  assert.equal(q.checkedAt,l.checkedAt)
  assert((q.height>=1080?base.catalog.screened1080:base.catalog.quietWide).includes(id))
 }
})
test('Changed, unavailable, low-resolution and interrupted streams lose their selection',()=>{
 const id=Object.keys(base.catalog.inspectedFilms)[0]
 if(!id)return
 const film=base.catalog.films.find(f=>f.id===id)
 const first=base.items[id][0].lines[0]
 for(const patch of [{url:first.url+'-new'},{state:'bad'},{state:'unknown'},{width:1280},{height:540},{adSignals:1}]){
  const item={catalog:{films:[film]},items:{[id]:[{title:'正片',lines:[{...first,...patch}]}]}}
  assert.deepEqual(inspectedFilms(item),{})
 }
})
test('Lite fallback retains the checked stream for each inspected feature',()=>{
 const data=compact(base)
 for(const id of Object.keys(data.inspectedFilms)){
  assert.equal(data.standby[id][0].lines[0].url,base.items[id][0].lines[0].url)
  if(!data.uhd[id])assert(data.standby[id][0].lines.length<=3)
 }
})
test('A faster unreviewed alternate cannot displace an inspected 1080p stream',async()=>{
 const {orderLines}=await import('./rules.mjs')
 const id=Object.keys(base.catalog.inspectedFilms).find(id=>base.catalog.inspectedFilms[id].height===1080)
 if(!id)return
 const l=base.items[id][0].lines[0],alternate={...l,url:l.url+'-other',ms:1,bitrate:9000000}
 assert.equal(orderLines([alternate,l])[0],l)
 const uhd={...alternate,width:3840,height:2160}
 assert.equal(orderLines([l,uhd])[0],uhd)
 assert.equal(orderLines([{...l,adSignals:2},alternate])[0],alternate)
})

test('Lite includes independent working alternatives for each single feature where available',()=>{
 const data=compact(base)
 const hosts=lines=>new Set(lines.map(l=>new URL(l.url).hostname)).size
 for(const f of base.catalog.films){
  if(f.episodeCount!==1)continue
  const eligible=base.items[f.id][0].lines.filter(l=>l.state==='ok'&&!flagged(f,l)&&!onHold(l.url))
  const kept=data.standby[f.id]?.[0].lines||[]
  // Only the specifically reviewed early feature can be the sole banner fallback.
  if(!eligible.length&&f.doubanId==='37868459'){
   const ep=base.items[f.id][0],backup=ep.lines.find(l=>reviewedFallback(f,ep,l))
   assert.deepEqual(kept,backup?[backup]:[])
   if(backup){
    assert.equal(f.id,'16e121821af4baf23c78')
    assert.match(backup.label,/抢先版.*有广告/)
    assert(data.banners[f.id].includes(backup.url))
    assert(!data.quiet1080.includes(f.id)&&!data.quietWide.includes(f.id)&&!data.uhd[f.id])
   }
   continue
  }
  assert.equal(kept.length,data.uhd[f.id]?eligible.length:Math.min(3,eligible.length))
  if(eligible.length)assert.equal(kept[0].url,eligible[0].url)
  assert(kept.every(l=>eligible.includes(l)))
  assert.equal(hosts(kept),Math.min(kept.length,hosts(eligible)))
 }
})

test('Equal-width reviewed HD sources retain priority after timing updates',async()=>{
 const {orderLines}=await import('./rules.mjs')
 const id=Object.keys(base.catalog.inspectedFilms).find(id=>base.catalog.inspectedFilms[id].height===1080)
 assert(id)
 for(const width of [1920,1998,2048]){
  const main={...base.items[id][0].lines[0],width,ms:6000}
  const fast={...main,url:main.url+'-other',ms:1,bitrate:9000000}
  for(const height of [800,1080]){
   const checked={...main,height},other={...fast,height}
   assert.equal(orderLines([other,checked])[0],checked)
   assert.equal(orderLines([checked,other])[0],checked)
   const uhd={...other,width:3840,height:2160}
   assert.equal(orderLines([checked,uhd])[0],uhd)
   assert.equal(orderLines([{...checked,adSignals:2},other])[0],other)
  }
 }
})
test('Portrait exceptions apply only to the exact approved media URL',async()=>{
 const {poster}=await import('./rules.mjs')
 const src='https://mujizybf09.com/poster/6a5c9d38b5f5900a16052b26/poster2.jpg'
 assert.equal(poster(src),src)
 for(const u of [src+'?x',src.replace('https','http'),src.replace('.com/','.com.example/'),src.replace(/\/[0-9a-f]{24}\//,'/000000000000000000000000/'),src.replace('poster2.jpg','index.m3u8')])assert.equal(poster(u),'')
})
