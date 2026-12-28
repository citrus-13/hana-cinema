import test from 'node:test'
import assert from 'node:assert/strict'
import {backlog,movieEdition,watchedMovie} from './backlog.mjs'
import {discover,takeCandidates} from './discovery.mjs'
import {newTarget,resultNew} from './run.mjs'
import {candidatePassed,preferMeasured} from './alternatives.mjs'
import {charts,plan,quietHD,acceptable} from './rules.mjs'
import {searchCursors} from './state.mjs'
import {createInspector,inspectCandidate} from './overlay.mjs'

const x=watchedMovie('37868459'),now=Date.parse('2026-12-28T08:00:00Z')
const id='16e121821af4baf23c78'
const source=k=>'https://bfikuncdn.com/demo/'+k+'/index.m3u8'
const ep={key:'1',title:'正片',url:source('replacement')}
const row={title:x.aliases[3],subjectId:x.id,year:x.year,kind:'动漫',area:'日本',episodes:[ep]}
const hd={ok:true,width:1920,height:1080,adSignals:0,ms:510,duration:5891,frameChecks:8,overlay:false}
function fixture(){
 const film={id,title:x.title,year:x.year,doubanId:x.id,rating:x.rate,area:'日本',kind:'电影',verified:1,episodeCount:1}
 const old={state:'ok',provider:'8',url:source('existing'),width:1920,height:1042,adSignals:1}
 return {catalog:{board:Object.fromEntries(charts.map(t=>[t,[]])),films:[film]},items:{[id]:[{key:'1',title:'正片',lines:[old]}]},queue:[],retry:{},timings:{}}
}
const target=s=>[...backlog(s,now,false).queries].find(([,v])=>v.has(x.id))?.[0]
test('temporary film revisits translated titles until a healthy clean HD line is available',()=>{
 const s=fixture()
 for(const query of [...x.queries,x.queries[0]]){
  assert.equal(target(s),query)
  assert.equal(searchCursors(s).movieQualityAfter,query)
 }
 const l=s.items[id][0].lines[0]
 Object.assign(l,{height:1080,adSignals:0})
 assert(!target(s))
 l.state='bad'
 assert(target(s))
})
test('only an exact single-part movie identity can be normalized across catalogs',()=>{
 assert.equal(movieEdition(row,x).title,x.title)
 assert.equal(movieEdition(row,x).kind,'电影')
 for(const v of [{title:'吉伊卡哇 日配版'},{year:'2022'},{subjectId:''},{subjectId:'11111111'},{kind:'剧集'},{episodes:[ep,ep]}])
  assert(!movieEdition({...row,...v},x))
 assert(!acceptable({...row,episodes:[{...ep,title:'抢先版'}]},8))
})
test('a same-provider upgrade goes through discovery, measured screening and primary selection',async()=>{
 const s=fixture(),part=s.items[id][0],old=part.lines[0]
 const m={feedErrors:0,episodes:0,added:0,newLines:0,upgraded:0}
 await discover(s,plan('discover',now),m,now,{fetcher:async(p,o)=>p.line===8&&o.query===x.queries[0]?[row]:[],wait:async()=>{},get:null,lookupSubject:async()=>{}})
 const [q]=takeCandidates(s,1)
 assert(q)
 assert.equal(newTarget(q).samples,8)
 assert.equal(q.ep.key,'1')
 for(const change of [{ok:false},{width:1280},{height:1042},{duration:61},{duration:4220},{adSignals:1},
  {overlay:undefined},{frameChecks:7},{width:3840,height:2160,overlay:true}]){
  const t={q,r:{...hd,...change}}
  assert(!candidatePassed(t))
  resultNew(s,[t],m,now)
  assert.deepEqual(part.lines,[old])
 }
 for(const change of [{subjectId:''},{year:'2022'},{kind:'剧集'},{title:'吉伊卡哇'}])
  assert(!candidatePassed({q:{...q,row:{...q.row,...change}},r:hd}))
 resultNew(s,[{q,r:hd}],m,now)
 assert.equal(part.lines[1],old)
 assert(quietHD(s.catalog.films[0],part.lines[0]))
 assert(!target(s))
 const next={q:{...q,ep:{...q.ep,url:source('ultra')}},r:{...hd,width:3840,height:2160}}
 const ranked=preferMeasured([{q,r:hd},next])
 assert.equal(ranked[0],next)
 resultNew(s,ranked,m,now+1000)
 assert.equal(part.lines[0].height,2160)
 assert.equal(part.lines.at(-1),old)
 assert.equal(m.upgraded,2)
 assert.equal(s.catalog.films.length,1)
 assert.equal(s.catalog.films[0].updated,now+1000)
})
test('an ad in the eighth frame blocks promotion and no sampled images leave the inspector',async()=>{
 let n=0
 const reader=createInspector(async()=>({recognize:async()=>({data:{text:++n===8?'真人娱乐':'海岛'}}),terminate:async()=>{}}))
 try{
  const result=await inspectCandidate({ok:true,bands:Array(8).fill('/9j/'+('a'.repeat(160)))},8,reader)
  assert.deepEqual(result,{ok:false,error:'overlay',frameChecks:8,overlay:true})
 }finally{await reader.close()}
})
