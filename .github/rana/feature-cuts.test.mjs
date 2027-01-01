import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {digest} from './rules.mjs'
import {featureCuts,cuts} from './feature-cuts.mjs'

const f={id:'a'.repeat(20),doubanId:'80120000',kind:'电影',title:'测试标题',year:'2014',
 area:'美国',actors:'演员甲,演员乙',director:'导演甲',episodeCount:1}
const row={subjectId:f.doubanId,externalId:'789102',title:'测试标题原声版',kind:'电影',year:f.year,area:f.area,
 actors:f.actors,director:f.director,audio:'英语',genres:'科幻'}
const ep={key:'1',title:'正片',url:'https://hd.kuktxu.com/new/edition/index.m3u8'}
const main={provider:'8',state:'ok',url:'https://bfikuncdn.com/original/feature/index.m3u8'}
const entry={key:'1',title:'正片',lines:[main]}
const pin=digest(JSON.stringify([f.id,f.doubanId,f.kind,f.year,f.title,f.area,f.actors,f.director,
 23,row.externalId,row.subjectId,row.kind,row.year,row.title,row.area,row.actors,row.director,row.audio,row.genres,
 ep.key,ep.title,ep.url]))
const rec={site:23,code:row.externalId,subject:f.doubanId,title:f.title,label:row.title,pin,main:digest(main.url),seconds:8148,reference:8208}
const testCuts=featureCuts([rec])
const q={num:23,group:'pair',x:{id:f.doubanId,title:f.title,year:f.year,tv:false},row,ep}
const ok={ok:true,overlay:false,width:1920,height:800,duration:8148,frameChecks:3}

test('Reviewed title list contains exact release identifiers and checks, never addresses',()=>{
 const rows=JSON.parse(readFileSync(new URL('./feature-cuts.json',import.meta.url)))
 assert(rows.length>0)
 for(const a of rows){
  assert(!JSON.stringify(a).includes('://'))
  assert.deepEqual(cuts.lookup(a.site,{externalId:a.code}),a)
 }
 assert.throws(()=>featureCuts([rec,rec]))
 for(const diff of [{site:1},{seconds:1000},{seconds:6000},{label:f.title},{pin:'bad'},{code:'-2'}])
  assert.throws(()=>featureCuts([{...rec,...diff}]))
})
test('A familiar title, actor, address or catalog number cannot admit a different cut',()=>{
 assert(testCuts.agrees(f,23,row,ep))
 assert(testCuts.agrees(f,23,{...row,episodes:[ep]},ep))
 assert(!testCuts.agrees(f,15,row,ep))
 for(const delta of [{title:f.title},{subjectId:'111111'},{director:'其他'},{actors:'演员甲'},{year:'2015'},
  {area:'日本'},{genres:'短剧'},{audio:'国语'},{episodes:[ep,ep]},{episodes:[{...ep,key:'2'}]}])
  assert(!testCuts.agrees(f,23,{...row,...delta},ep))
 for(const delta of [{title:'预告'},{key:'2'},{url:ep.url.replace('/new/','/old/')}])
  assert(!testCuts.agrees(f,23,row,{...ep,...delta}))
 for(const delta of [{episodeCount:2},{director:''},{title:'另一部'},{credit:'other'}])
  assert(!testCuts.agrees({...f,...delta},23,row,ep))
})
test('Release length, primary address, sample frames and playback must all agree',()=>{
 const check=(r=ok,prior=8208,e=entry,candidate=q)=>testCuts.verified(f,e,candidate,r,prior)
 assert(check())
 for(const delta of [{frameChecks:2},{overlay:true},{ok:false},{width:500},{duration:8144},{duration:NaN}])assert(!check({...ok,...delta}))
 assert(!check(ok,0));assert(!check(ok,7500))
 assert(!check(ok,8208,{...entry,lines:[{...main,url:main.url.replace('original','other')}]}))
 assert(!check(ok,8208,entry,{...q,group:'standby'}))
})
test('The French film and its namesake series must never share a release record',async()=>{
 const {lookupTerm}=await import('./standby.mjs')
 const movie={title:'百分之十(电影版)',id:'36988706',year:'2026',tv:false}
 assert.equal(lookupTerm(movie),'百分之十')
 assert.equal(lookupTerm({...movie,id:'9990000'}),movie.title)
 const a=cuts.lookup(27,{externalId:'157896'})
 assert.equal(a.subject,movie.id)
 assert.equal(a.label,'百分之十')
 assert(a.seconds>7100&&Math.abs(a.seconds-a.reference)<=120)
 for(const d of [{code:'157897'},{subject:'9990000'}])assert.throws(()=>featureCuts([{...a,...d}]))
})

test('a festival release date cannot relax matching for other films or addresses',()=>{
 const premiere=cuts.lookup(27,{externalId:'144153'})
 assert(premiere?.subject==='33432655')
 assert.throws(()=>featureCuts([{...premiere,code:'1'}]))
 assert.throws(()=>featureCuts([{...premiere,subject:'1296972'}]))
 assert(!testCuts.agrees({...f,year:'2015'},23,row,ep))
 assert(!testCuts.agrees(f,23,{...row,year:'2013'},ep))
})

test('The bilingual Korean title is bound to the reviewed feature and reference length',()=>{
 const a=cuts.lookup(27,{externalId:'150794'})
 assert.equal(a.subject,'3006309')
 assert.equal(a.label,'追击者 추격자')
 assert.equal(a.reference,123*60)
 assert.equal(a.seconds,7341)
 for(const change of [{code:'134101'},{subject:'3133333'},{label:'追击者 (2026)'},{title:'追击者2'},{reference:7341},{seconds:7380}]){
  assert.throws(()=>featureCuts([{...a,...change}]))
 }
})

test('A feature with no country match needs the full reviewed English listing',()=>{
 const a=cuts.lookup(251,{externalId:'106458'})
 assert.equal(a.subject,'1428007')
 assert.equal(a.title,a.label)
 assert.equal(a.seconds,14151)
 assert.equal(a.reference,14210)
 for(const change of [{code:'106459'},{site:23},{subject:'3133333'},{title:'同名',label:'同名'},{reference:14151},{seconds:14210}]){
  assert.throws(()=>featureCuts([{...a,...change}]))
 }
 assert(!cuts.originalEnglish(f,251,{...row,externalId:a.code,area:'其它',audio:'英语'},{...ep,title:'英语'}))
 assert(!cuts.originalEnglish(f,251,row,ep))
})
