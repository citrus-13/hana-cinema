import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {buildShows,shows,showTiming} from './show-editions.mjs'
import {acceptable,digest,differentCut,mediaOK,segmentHosts,allowedHosts} from './rules.mjs'
import {planPairChecks,referenceChecks,needsReference} from './pairing.mjs'
import {newTarget} from './run.mjs'
import {createRequestPolicy} from './browser.mjs'

const now=Date.parse('2026-12-30T12:00:00Z')
const cards=JSON.parse(readFileSync(new URL('./show-editions.json',import.meta.url)))
const old='https://hd.kuktxu.com/old/1/index.m3u8'
const actors='演员甲,演员乙,演员丙'
const episode=i=>({key:String(i),title:'第'+i+'集',url:'https://bfikuncdn.com/new/'+i+'/index.m3u8'})
function fixture(){
 const f={id:'a'.repeat(20),doubanId:'12399571',area:'日本',title:'测试标题',kind:'剧集',year:'2004',episodeCount:2,actors}
 const row={title:'测试标题日版',externalId:'8766',subjectId:f.doubanId,kind:'动漫',area:f.area,year:f.year,actors,
  episodes:[episode(1),episode(2),episode(3)]}
 const c={subject:f.doubanId,title:f.title,area:f.area,year:f.year,size:3,category:row.kind,display:row.title,cast:3,
  entries:[{num:8,source:row.externalId,identifier:row.subjectId,parts:row.episodes.map(e=>digest(JSON.stringify([
   8,row.externalId,row.title,row.kind,row.year,row.area,row.subjectId,e.key,e.title,e.url])))}]}
 const original={key:'1',title:'第1集',lines:[{state:'ok',provider:'23',url:old}]}
 return {f,c,row,original}
}
test('A matching catalog requires every reviewed key in order and the full edition',()=>{
 const {f,c,row,original}=fixture()
 const set=buildShows([c]),ep=row.episodes[0]
 assert(set.whole(f,8,row,now))
 assert(set.agrees(f,original,8,row,ep))
 for(const episodes of [[ep],[ep,ep,episode(3)],row.episodes.slice().reverse(),[ep,episode(2),episode(4)]]){
  assert(!set.whole(f,8,{...row,episodes},now))
 }
 assert(set.whole(f,8,{...row,episodes:[ep]},now,true))
 assert(!set.whole(f,8,{...row,episodes:[{...ep,url:episode(2).url}]},now,true))
 assert(!set.agrees(f,undefined,8,row,ep))
 assert(!set.agrees(f,original,8,row,episode(3)))
 assert(!set.agrees(f,original,8,row,{...ep,title:'第1集 预告'}))
 assert(!set.agrees(f,original,8,row,{...ep,url:ep.url.replace('new','other')}))
})
test('Credits, subject, territory, source, year, exact heading and existing route remain mandatory',()=>{
 const {f,c,row,original}=fixture()
 const set=buildShows([c]),ep=row.episodes[0]
 const matches=(a,b)=>set.agrees(a,original,8,b,ep)
 for(const x of [{area:'韩国'},{title:'同名'},{kind:'电影'},{year:'2005'},{actors:'演员甲,演员乙'}]){
  assert(!matches({...f,...x},row))
  assert(!matches(f,{...row,...x}))
 }
 assert(!matches({...f,doubanId:''},row))
 assert(!matches(f,{...row,subjectId:''}))
 assert(!matches(f,{...row,externalId:'456'}))
 assert(!set.agrees(f,original,15,row,ep))
 assert(!set.agrees(f,{...original,lines:[{...original.lines[0],provider:'8'}]},8,row,ep))
 assert(!set.agrees(f,{...original,lines:[...original.lines,{state:'ok',provider:'22',url:'https://hn.bfvvs.com/x/index.m3u8'}]},8,row,ep))
})
test('The longer MBC recut stays out even if one of its listings lacks the episode count',()=>{
 for(const [num,externalId] of [[22,'41864'],[23,'13362'],[251,'105059'],[12,'6218']]){
  assert(differentCut({externalId},num))
  assert(!acceptable({...fixture().row,externalId},num))
 }
 assert(differentCut({subjectId:'2360882',episodes:Array(170)},15))
 assert(!differentCut({subjectId:'2360882',episodes:Array(167)},15))
 assert(!differentCut({externalId:'119595'},22))
 assert(!differentCut({externalId:'88269'},23))
 assert(!differentCut({externalId:'88269'},22))
})
test('Review data is bound to the exact presentation and contains no stream addresses',()=>{
 assert(!JSON.stringify(cards).includes('://'))
 assert(shows.reviewed('2360882'))
 assert(shows.reviewed('1779625'))
 assert.equal(shows.find(22,{externalId:'119595'}).c.size,167)
 assert.equal(shows.find(15,{externalId:'67154'}).c.size,49)
 const {c}=fixture()
 for(const edits of [{subject:''},{size:4},{cast:1},{year:'200x'},{category:'电影'}])assert.throws(()=>buildShows([{...c,...edits}]))
 for(const edits of [{identifier:''},{parts:['bad']},{num:19},{source:'not numeric'}]){
  assert.throws(()=>buildShows([{...c,entries:[{...c.entries[0],...edits}]}]))
 }
 assert.throws(()=>buildShows([c,c]))
})
test('A reviewed season requires a primary duration and three successful frame checks',()=>{
 const {f,row,original}=fixture(),q={x:{id:f.doubanId,film:{id:f.id},tv:true},showEdition:true,ep:episode(1),num:8,row,group:'pair'}
 const r={ok:true,duration:1900,overlay:false,frameChecks:3}
 const s={items:{[f.id]:[original]},catalog:{films:[f]},timings:{}}
 assert(needsReference(q))
 assert.equal(newTarget({...q,ep:episode(2)}).samples,3)
 assert.equal(referenceChecks(s,[q,q])[0].minimum,900)
 assert.equal(referenceChecks(s,[q,q]).length,1)
 assert(!showTiming(q,r))
 for(const x of [{overlay:true},{frameChecks:2},{ok:false},{duration:1899},{duration:2101},{duration:Infinity}])assert(!showTiming(q,{...r,...x},2000))
 assert(showTiming(q,r,2000))
 assert(!showTiming({x:q.x},r,2000))
 assert(!showTiming({...q,x:{id:'2360882'}},{...r,duration:2700},2700))
 s.timings[digest(old)]=2000
 assert.equal(referenceChecks(s,[q]).length,0)
})
test('Reviewed overflow stays in the catalog cache without consuming unpaired probes',()=>{
 const pool=[]
 for(let i=1;i<=180;i++)pool.push({x:{id:'2360882',tv:true},num:22,showEdition:true,ep:episode(i),score:2})
 for(let i=1;i<=450;i++)pool.push({x:{id:'other',tv:true},num:8,ep:{...episode(i),url:'other'+i},score:1})
 const pilot=[{...pool[0],num:251}]
 const {pending,available}=planPairChecks(pool,pilot)
 assert.equal(pending.length,410)
 assert.equal(pending.filter(q=>q.showEdition).length,64)
 assert(!pending.includes(pool[0]))
 assert.equal(pool.length,630)
 assert.equal(available.filter(q=>q.showEdition).length,65)
 assert(!available.includes(pool[90]))
})
test('Only the approved directory may access the reviewed segment host',()=>{
 const h='xgplay4.dibgrt.com',url='https://'+h+'/sample.ts'
 assert(segmentHosts[251].includes(h))
 assert(!createRequestPolicy(allowedHosts).allows(url))
 assert(createRequestPolicy([...allowedHosts,...segmentHosts[251]]).allows(url))
 assert(!mediaOK('https://'+h+'/index.m3u8',251))
})

test('A recut ending can be retired only after two matching, separately inspected original episodes',async()=>{
 const {sameEnding}=await import('./numbering.mjs')
 const old={ok:true,duration:2735,width:1920,height:1080,adSignals:0,ms:122}
 const good={...old,duration:1750,overlay:false,frameChecks:3}
 assert(sameEnding(old,[good,{...good,duration:1751}]))
 assert(!sameEnding({...old,duration:1751},[good,good]))
 assert(!sameEnding({...old,ok:false},[good,good]))
 assert(!sameEnding(old,[good]))
 for(const delta of [{ok:false},{duration:2735},{duration:1747},{width:480},{overlay:true},{frameChecks:2},{frameChecks:undefined}]){
  assert(!sameEnding(old,[{...good,...delta},good]))
  assert(!sameEnding(old,[good,{...good,...delta}]))
 }
})

test('Only three or four complete known blocks on a single continuous timeline are measurable',async()=>{
 const {identifyBreaks,measuredIntervals}=await import('./quality.mjs')
 const build=(count,seconds=.64)=>{
  const list=[];let start=0,cc=0
  for(let i=0;i<count;i++){
   for(const a of [[200],[3,3,5,3,3,seconds]]){
    cc++
    for(const duration of a){list.push({start,cc,duration});start+=duration}
   }
  }
  list.push({start,cc:cc+1,duration:1828-start})
  return list
 }
 for(const count of [2,3,4,5]){
  const list=build(count),spans=identifyBreaks('8',list)
  const got=measuredIntervals('8',list,spans)
  if([3,4].includes(count)){assert.equal(got.count,count);assert(Math.abs(got.seconds-17.64*count)<.001);assert.equal(got.duration,1828)}
  else assert.equal(got,undefined)
  assert.equal(measuredIntervals('13',list,spans),undefined)
 }
 const list=build(4)
 const spans=identifyBreaks('8',list)
 assert.equal(measuredIntervals('8',list,[spans[0],...spans]),undefined)
 assert.equal(measuredIntervals('8',list,[spans[0],spans[0],spans[2]]),undefined)
 list[3].start+=1
 assert.equal(measuredIntervals('8',list,spans),undefined)
 const different=build(4,.71)
 assert.equal(measuredIntervals('8',different,identifyBreaks('8',different)),undefined)
})
test('Fresh comparison applies only to corresponding, verified 167-part releases, never to the last episode',async()=>{
 const {comparableTiming}=await import('./show-editions.mjs')
 const q={x:{id:'2360882'},group:'pair',num:22,showEdition:true,row:{externalId:'119595'},ep:{key:'2'}}
 const line={provider:'8'},a={count:4,seconds:70.56,duration:1828}
 const proof={ok:true,duration:1828,adSignals:4,measuredIntervals:a}
 const r={ok:true,duration:1725,adSignals:0,frameChecks:3,overlay:false}
 assert.equal(showTiming(q,r,1828),false)
 assert(comparableTiming(q,r,1828,line,proof))
 assert(comparableTiming({...q,num:23,row:{externalId:'88269'}},r,1828,line,proof))
 assert(!comparableTiming(q,r,1828,line))
 assert(!comparableTiming(q,r,1828,{provider:'22'},proof))
 for(const delta of [{num:8},{row:{externalId:'41864'}},{num:23},{x:{id:'9999999'}},{ep:{key:'167'}},{ep:{key:'0'}},{ep:{key:'2-3'}},{group:'standby'}]){
  assert(!comparableTiming({...q,...delta},r,1828,line,proof))
 }
 for(const delta of [{ok:false},{duration:1720},{duration:2735},{adSignals:1},{frameChecks:2},{overlay:true}]){
  assert(!comparableTiming(q,{...r,...delta},1828,line,proof))
 }
 for(const delta of [{ok:false},{duration:1827},{adSignals:3},{measuredIntervals:null},...[
  {count:5},{seconds:75},{seconds:NaN},{duration:1826},{duration:NaN}].map(v=>({measuredIntervals:{...a,...v}}))]){
  assert(!comparableTiming(q,r,1828,line,{...proof,...delta}))
 }
 assert(!comparableTiming(q,r,1828,line,{ok:true,duration:1828,adSignals:4}))
})

test('One credited lead requires the exact, signed-off KBS release and director',()=>{
 const ids=cards.filter(t=>t.cast===1&&t.subject!=='1476254')
 assert.equal(ids.length,1)
 const c=ids[0],release=c.entries[0]
 assert.equal(c.subject,'38223443')
 assert.equal(release.parts.length,43)
 for(const x of [{subject:'28223443'},{size:44},{display:'爱情来了2'},{area:'日本'},{year:'2025'},{category:'动漫'}])
  assert.throws(()=>buildShows([{...c,...x}]))
 for(const x of [{source:'152469'},{num:23},{identifier:c.subject}])
  assert.throws(()=>buildShows([{...c,entries:[{...release,...x}]}]))
 const f={id:'b'.repeat(20),doubanId:c.subject,year:c.year,title:c.title,area:c.area,kind:'剧集',
  director:'洪硕九',actors:'安喜延',episodeCount:c.size}
 const episodes=Array.from({length:c.size},(_,i)=>({key:String(i+1),title:'第'+(i+1)+'集',url:'https://hn.bfvvs.com/approved/'+(i+1)+'/index.m3u8'}))
 const row={title:c.title,year:c.year,area:c.area,kind:'剧集',actors:f.actors,director:f.director,externalId:release.source,episodes}
 const hash=e=>digest(JSON.stringify([22,row.externalId,row.title,row.kind,row.year,row.area,'',e.key,e.title,e.url]))
 const demo=buildShows([{...c,entries:[{...release,parts:episodes.map(hash)}]}])
 assert(demo.whole(f,22,row,now))
 for(const x of [{director:''},{actors:'其他演员'},{subjectId:c.subject},{externalId:'152469'}])
  assert(!demo.whole(f,22,{...row,...x},now))
 assert(!demo.whole({...f,episodeCount:42},22,row,now))
 const next={key:'44',title:'第44集',url:'https://hn.bfvvs.com/approved/44/index.m3u8'}
 assert(demo.whole({...f,episodeCount:44},22,{...row,episodes:[...episodes,next]},now))
 assert(!demo.whole({...f,episodeCount:44},22,{...row,episodes:[next]},now,true))
 assert(!demo.whole(f,22,{...row,episodes:[...episodes,{...next,url:episodes[0].url}]},now))
 assert(!demo.whole(f,22,{...row,episodes:[{...episodes[0],url:next.url},...episodes.slice(1)]},now))
})

test('Nexus preserves the TV finale but not the extra special, even on a warm queue',async()=>{
 const {expectedRuntime,missingRow}=await import('./backlog.mjs')
 const c=cards.find(x=>x.subject==='2264570')
 assert.equal(c.regular,37)
 assert.equal(c.originals.length,37)
 assert.equal(c.entries.length,2)
 const x={id:c.subject,title:c.title,year:c.year,tv:true,total:37,keys:new Set(['2','15']),cast:['稻田彻','堀内正美']}
 const episodes=Array.from({length:38},(_,i)=>episode(i+1))
 const row={title:c.title,year:c.year,area:c.area,kind:'剧集',subjectId:c.subject,actors:x.cast.join(','),episodes}
 const remain=missingRow(row,x)
 assert.equal(remain.episodes.length,35)
 assert.equal(remain.episodes.at(-1).key,'37')
 for(const d of [{actors:'稻田彻'},{area:'美国'},{title:'奈克瑟斯奥特曼特别篇'},{episodes:episodes.slice().reverse()}])
  assert(!missingRow({...row,...d},x))
 assert(expectedRuntime(x,1495,'37'))
 assert(!expectedRuntime(x,2714,'37'))
 assert(!expectedRuntime(x,1495,'38'))
 const q={x,showEdition:true,ep:{key:'37'}}
 const r={ok:true,duration:1460,overlay:false,frameChecks:3}
 assert(showTiming(q,r,1495))
 assert(!showTiming({...q,ep:{key:'38'}},r,1495))
 assert(!showTiming(q,{...r,duration:2714},2767))
 for(const d of [{regular:38},{originals:[]},{primary:'8'},{size:37},{entries:[c.entries[0]]}])
  assert.throws(()=>buildShows([{...c,...d}]))
})
test('Granada alternate is tied to all seven originals, including the director and the seventh story',()=>{
 const c=cards.find(x=>x.subject==='1476254'),rec=c.entries[0]
 assert.equal(c.regular,7)
 assert.equal(rec.parts.length,13)
 const q={x:{id:c.subject},showEdition:true,ep:{key:'7'}}
 const r={ok:true,duration:3245,overlay:false,frameChecks:3}
 assert(showTiming(q,r,3332))
 assert(!showTiming({...q,ep:{key:'8'}},r,3332))
 assert(!showTiming(q,{...r,duration:1811},1815))
 for(const d of [{regular:13},{originals:c.originals.slice(1)},{primary:'15'},{category:'动漫'},{entries:[{...rec,source:'25701'}]}])
  assert.throws(()=>buildShows([{...c,...d}]))
})
test('The London release is limited to the exact sixth-season listing and the six matching reviewed episodes',()=>{
 const c=cards.find(x=>x.subject==='37809855')
 assert.equal(c.entries[0].parts.length,6)
 assert.equal(c.cast,2)
 assert.equal(c.entries[0].source,'166159')
 assert.equal(c.display,'伦敦只有谋杀第六季')
 for(const d of [{display:'伦敦只有谋杀第五季'},{size:10},{area:'英国'},{year:'2025'},{entries:[{...c.entries[0],num:22}]}])
  assert.throws(()=>buildShows([{...c,...d}]))
})
