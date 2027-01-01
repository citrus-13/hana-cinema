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

test('the 150-minute feature cannot consume a translated search or admit another trailer',async()=>{
 const {expectedRuntime,featureRow}=await import('./backlog.mjs')
 const feature=watchedMovie('36011202')
 const s=fixture(),key='112233445566778899aa'
 const f={...s.catalog.films[0],id:key,doubanId:feature.id,title:feature.title,area:'美国',rating:'5.7'}
 s.catalog.films.push(f)
 s.items[key]=[{key:'1',title:'正片',lines:[{provider:'8',state:'ok',height:728,width:1920,url:source('short') }]}]
 for(let i=0;i<Math.max(x.queries.length,feature.queries.length)+1;i++){
  const query=x.queries[i%x.queries.length]
  const search=backlog(s,now,true).queries
  assert(search.get(query)?.has(x.id))
  assert(search.get(feature.queries[i%feature.queries.length])?.has(feature.id))
  assert.equal(searchCursors(s).featureQueryIndex,(i+1)%feature.queries.length)
  assert.equal(searchCursors(s).movieQualityAfter,query)
 }
 const card={...row,kind:'电影',area:'美国',subjectId:feature.id,title:feature.title}
 assert(movieEdition({...card,title:feature.aliases[2]},feature))
 assert(!movieEdition({...card,title:'复仇者联盟5：毁灭之日-预告片'},feature))
 const xml={...card,subjectId:'',externalId:'202822'}
 assert.equal(featureRow(xml,22,new Map([[feature.id,feature]])).subjectId,'')
 assert(!movieEdition(xml,feature))
 assert(expectedRuntime(feature,8977,'1'))
 for(const seconds of [60,8536,9121,NaN])assert(!expectedRuntime(feature,seconds,'1'))
 assert(!expectedRuntime(feature,8977,'2'))
 assert(!expectedRuntime({...feature,year:'2019'},8977,'1'))
 const q={x:feature,row:card,ep,num:8},r={...hd,duration:8977}
 assert(candidatePassed({q,r}))
 for(const change of [{height:728},{overlay:true},{adSignals:2},{frameChecks:7},{duration:8536}])
  assert(!candidatePassed({q,r:{...r,...change}}))
 assert(!candidatePassed({q:{...q,num:22},r:{...r,height:728}}))
 Object.assign(s.items[key][0].lines[0],{width:1920,height:1080,adSignals:0})
 assert(![...backlog(s,now,true).queries.values()].some(list=>list.has(feature.id)))
})

test('alternate spellings rotate independently and only bounded cursors are retained',()=>{
 for(const bad of [null,undefined,-1,6,'secret',.5,NaN])assert(!('featureQueryIndex' in searchCursors({featureQueryIndex:bad})))
 for(let i=0;i<6;i++)assert.equal(searchCursors({featureQueryIndex:i}).featureQueryIndex,i)
 const x=watchedMovie('36011202')
 const exact={...row,kind:'电影',area:'美国',subjectId:x.id,title:'復仇者聯盟：末日崛起'}
 assert(movieEdition(exact,x))
 for(const change of [{title:'復仇者聯盟：末日崛起 預告片'},{subjectId:'26100958'},{year:'2019'},{kind:'剧集'},{episodes:[]}])
  assert(!movieEdition({...exact,...change},x))
})
test('unverified original addresses cannot take part in the extended inspection',async()=>{
 const {originalFeatureChecks,originalResults}=await import('./run.mjs')
 const key='8f6fa4c7c871481ea2c3',x=watchedMovie('36011202')
 const s=fixture(),t={id:key,title:x.title,kind:'电影',year:x.year,area:'美国',doubanId:x.id,rating:'5.7'}
 const l={state:'ok',url:source('other'),provider:'22',label:'其他'}
 const ep={key:'1',title:'正片',lines:[l]}
 s.catalog.films.push(t)
 s.items[key]=[ep]
 const before=structuredClone(s),review=[],stats={}
 originalFeatureChecks(s,{fill:true},now,review)
 assert.deepEqual(review,[])
 assert.deepEqual(originalResults(s,[{featureCheck:true,film:t,l,ep,r:hd}],stats,now),[])
 assert.deepEqual(stats,{})
 assert.deepEqual(s,before)
})
