import test from 'node:test'
import assert from 'node:assert/strict'
import {continuations,coveragePlan,mainPart,paidRelease,pick,rememberFailures} from './coverage.mjs'
import {varietyKey} from './feeds.mjs'
import {discover,takeCandidates} from './discovery.mjs'
import {resultNew} from './run.mjs'
import {collectionHoles} from './movie-backfill.mjs'
import {charts,plan} from './rules.mjs'
const now=Date.parse('2026-12-20T14:00:00Z')
const state=()=>({catalog:{board:Object.fromEntries(charts.map(t=>[t,[]])),films:[]},items:{},timings:{},queue:[],retry:{}})
const show={title:'周末喜剧',kind:'综艺',year:'2026',subjectId:'1111111',genres:'喜剧,真人秀'}
const part=(key,title='第'+key.replace(/[上中下]$/,'')+'期'+(key.match(/[上中下]$/)?.[0]||''))=>({key,title,url:'https://bfikuncdn.com/demo/'+key.replace('上','A').replace('中','B').replace('下','C')+'/index.m3u8'})
const x={id:show.subjectId,title:show.title,year:show.year,rate:'8.1',tv:true}
const good={ok:true,width:1920,height:1080,duration:3500,ms:330,adSignals:0}
const stats=()=>({feedErrors:0,episodes:0,added:0,newLines:0,upgraded:0})
test('date and segment keys distinguish split and bonus releases',()=>{
 assert.equal(varietyKey('第20261219期上'),'20261219上')
 assert.equal(varietyKey('第20261219期下'),'20261219下')
 assert.equal(varietyKey('第20261219期第10期（四）'),'20261219-4')
 assert.equal(varietyKey('20261219-02'),'20261219-2')
 assert.equal(varietyKey('第20261219期花絮'),'')
 for(const ep of [part('20261225'),part('20260230'),part('1','第1期付费'),part('2','第2期纯享')])assert(!mainPart(show,ep,now))
 assert(paidRelease({...show,alias:'会员专享'}))
})
test('a comedy search can discover a new subject with mixed extras; validation survives cache replay',async()=>{
 const s=state(),m=stats()
 const row={...show,episodes:[part('20261211'),part('20261218'),part('9','花絮预告'),part('10','第10期加更')]}
 const deps={wait:async()=>{},fetcher:async(p,o)=>o.comedy&&o.query==='喜剧'&&p.line===8?[row]:[],lookupSubject:async()=>x}
 await discover(s,plan('fill'),m,now,deps)
 assert.deepEqual(takeCandidates(s,10).map(q=>q.ep.key),['20261218','20261211'])
 const [q]=s.queue
 assert.equal(q.group,'comedy')
 for(const t of [{q,r:{ok:false}},{q,r:{...good,duration:260}},{q:{...q,x:{...x,rate:'4.9'}},r:good},{q:{...q,row:{...q.row,title:'付费版'}},r:good}])resultNew(s,[t],m,now)
 assert.equal(s.catalog.films.length,0)
 resultNew(s,[{q,r:good}],m,now)
 assert.equal(s.catalog.films[0].episodeCount,1)
 rememberFailures(s,[{q:s.queue[1],r:{ok:false}}],now)
 await discover(s,plan('fill'),m,now+60000,deps)
 assert.equal(s.queue.length,0)
 await discover(s,plan('fill'),m,now+86401000,deps)
 assert.equal(s.queue[0].ep.key,'20261211')
})
test('series rotation covers the tail and detects interior gaps independently',()=>{
 const s=state()
 for(let n=0;n<16;n++){
  const id='id'+n
  s.catalog.films.push({id,doubanId:String(120000+n),title:'故事'+n,year:'2014',kind:'剧集',episodeCount:2})
  s.items[id]=[1,n===10?3:2].map(n=>({...part(String(n)),lines:[{state:'ok',url:'test'}]}))
 }
 const a=coveragePlan(s,now)
 assert.deepEqual(a.follow.map(f=>f.id),['id10'])
 const all=[...a.all,...coveragePlan(s,now).all,...coveragePlan(s,now).all]
 assert.equal(new Set(all.map(f=>f.id)).size,16)
})
test('fresh gaps, movies, seasons and comedy are tested ahead of redundant mirrors',()=>{
 const q=(id,key,group)=>({x:{id},ep:{key},group})
 const list=[...Array.from({length:25},(_,i)=>q('f'+i,1,'general')),q('a',1,'missing'),q('a',1,'missing'),q('a',2,'missing'),q('b',1,'movie'),q('c',1,'season'),q('d',1,'comedy')]
 assert.equal(new Set(pick(list,5).map(q=>q.group)).size,5)
 assert.deepEqual(pick(list,30).filter(q=>q.x.id==='a').map(q=>q.ep.key),[1,2])
})
test('a missing middle movie gets a separate slot even when the last installment plays',()=>{
 const s=state()
 for(const [id,title,year] of [['1291841','教父','1972'],['1294240','教父3','1990']]){
  s.catalog.films.push({id,title,kind:'电影',year,doubanId:id,episodeCount:1,verified:1})
  s.items[id]=[{...part('1','正片'),lines:[{state:'ok'}]}]
 }
 assert.equal(collectionHoles(s,now)[0].name,'教父')
})
test('a combined opening pair stays one playable item and does not create two duplicates',()=>{
 const s=state(),m=stats()
 const q={x,row:{...show,kind:'剧集'},num:8,ep:part('1-2','第01-02集')}
 resultNew(s,[{q,r:good}],m,now)
 assert.equal(s.catalog.films.length,0)
 resultNew(s,[{q,r:{...good,duration:5100}}],m,now)
 resultNew(s,[{q:{...q,ep:part('1','第01集')},r:good}],m,now)
 assert.equal(s.catalog.films[0].episodeCount,1)
 assert.equal(s.items[s.catalog.films[0].id][0].key,'1-2')
})
test('two numbering schemes in one draft cannot duplicate a newly discovered show',()=>{
 const s=state(),m=stats()
 const q={x,row:show,num:8,ep:part('12下')}
 const next=part('20261219下')
 resultNew(s,[{q,r:good},{q:{...q,ep:next},r:good}],m,now)
 assert.equal(s.catalog.films[0].episodeCount,1)
 assert.equal(m.newParts,1)
})
test('chronological main releases sort after legacy extras and keep upper, middle and lower order',async()=>{
 const {orderParts}=await import('./coverage.mjs')
 const eps=[part('20261219下'),part('20261219上'),part('20261219中'),part('20261220','花絮')]
 orderParts(show,eps,now)
 assert.deepEqual(eps.map(e=>e.key),['20261220','20261219上','20261219中','20261219下'])
})
test('a manual release preserves rotation without importing draft results or URLs',async()=>{
 const {searchCursors}=await import('./state.mjs')
 const old={seasonAfter:'剧集|第一部',seasonNumbers:{'剧集|第一部':3,invalid:10},movieAfter:'https://example.com',comedyOffset:5,queue:[{}],items:{},timings:{},retry:{},catalog:{}}
 assert.deepEqual(searchCursors(old),{seasonAfter:old.seasonAfter,seasonNumbers:{'剧集|第一部':3},comedyOffset:5})
})
test('unfilled films and episodes precede backups, which precede upgrades even with a warm queue',()=>{
 const s=state()
 const entry=(id,count)=>{const ep={...part('1'),lines:Array.from({length:count},(_,i)=>({state:'ok',provider:String(i+1),url:'https://host'+i+'.example/index.m3u8',width:640,height:360,adSignals:3}))}
  s.catalog.films.push({id,doubanId:id,verified:1});s.items[id]=[ep]}
 entry('a',2);entry('b',1)
 const q=(id,key,tv=false)=>({x:{id,tv},ep:part(key),group:'general'})
 s.catalog.board.fresh=[{id:'d'}]
 s.queue=[q('a','1'),q('b','1'),q('a','2',true),q('d','1')]
 const order=()=>takeCandidates(s,4).map(q=>q.x.id+q.ep.key)
 assert.deepEqual(order(),['d1','a2','b1','a1'])
 s.items.b[0].lines[0].state='bad'
 assert.equal(takeCandidates(s,2)[1].x.id,'b')
})
test('unfilled movie and new release charts are searched between scheduled chart refreshes',async()=>{
 const s=state(),log=[],m=stats()
 s.catalog.board.movie=[{...x,tv:false}]
 s.catalog.board.fresh=[{...x,tv:false},{...x,id:'888888',title:'新电影'}]
 await discover(s,plan('discover'),m,now,{fetcher:async(p,o)=>{if(p.line===8&&o.mode==='search')log.push(o.query);return []},wait:async()=>{}})
 assert.deepEqual(log.slice(0,2),[x.title,'新电影'])
 assert.equal(log.filter(t=>t===x.title).length,1)
 assert.equal(plan('fill').charts,true)
})
test('standard definition with insertions is accepted before a high resolution alternative',()=>{
 const s=state(),m=stats()
 const q={x,row:show,num:8,ep:part('12')}
 resultNew(s,[{q,r:{...good,width:640,height:360,adSignals:2}}],m,now)
 const id=s.catalog.films[0].id
 assert.equal(s.items[id][0].lines[0].width,640)
 resultNew(s,[{q:{...q,num:22,ep:{...q.ep,url:'https://hn.bfvvs.com/play/best/index.m3u8'}},r:{...good,width:3840,height:2160}}],m,now)
 assert.deepEqual(s.items[id][0].lines.map(l=>l.width),[3840,640])
})

test('extend selected seasons only with distinct unserved main episodes in numerical order',()=>{
 const s=state()
 const row={...show,kind:'剧集',genres:'剧情'}
 assert.equal(mainPart(row,part('7','第特辑集'),now),false)
 const q=k=>({x,row,ep:part(String(k),'第'+k+'集')})
 const mirror=k=>({...q(k),ep:{...q(k).ep,url:q(k).ep.url.replace('demo','mirror')}})
 s.catalog.films=[{id:'one',doubanId:x.id}]
 s.items.one=[{key:'3',lines:[{state:'ok',url:q(3).ep.url}]}]
 const other={...q(4),x:{...x,id:'8888888'},row:{...row,subjectId:'8888888'}}
 s.queue=[q(1),mirror(1),q(10),q(2),mirror(2),q(3),other,
   {...q(5),row:{...row,year:'1999'}},{...q(6),row:show},
   {...q(7),row:{...row,subjectId:'2222222'}},{...q(8),ep:part('8','第8集特别篇')},
   {...q(9),ep:part('9','第9集会员专享')}]
 assert.deepEqual(continuations(s,[q(1)],12,now),[q(2),q(10)])
 assert.deepEqual(continuations(s,[q(1)],1,now),[q(2)])
 assert.deepEqual(continuations(s,[q(3)],12,now),[])
 assert.deepEqual(continuations(s,[],12,now),[])
})

test('a double episode cannot overlap either single in either discovery order',()=>{
 const base={x,row:{...show,kind:'剧集'},num:8}
 const merged={...base,ep:{...part('pair23'),'key':'第2324集',title:'第23-24集'}}
 for(const n of ['23','24']){
  const single={...base,ep:part(n,'第'+n+'集')}
  for(const [first,second] of [[merged,single],[single,merged]]){
   const s=state(),m=stats()
   resultNew(s,[{q:first,r:{...good,duration:5000}}],m,now)
   assert.deepEqual(pick([second],1,s),[])
   resultNew(s,[{q:second,r:{...good,duration:5000}}],m,now)
   assert.deepEqual(s.items[s.catalog.films[0].id].map(e=>e.key),[first.ep.key])
   assert.equal(m.newLines,1)
  }
 }
 const s=state(),m=stats()
 resultNew(s,[{q:merged,r:good}],m,now)
 assert.equal(m.added,0)
 const backup={...merged,ep:{...merged.ep,url:part('alternative').url}}
 resultNew(s,[merged,backup].map(q=>({q,r:{...good,duration:5000}})),m,now)
 assert.equal(m.newLines,2)
 assert.equal(m.newParts,1)
})
test('consecutive merged episode keys sort by the first real episode and count both parts',async()=>{
 const {orderParts,coveredParts}=await import('./coverage.mjs')
 const eps=[part('11'),{...part('pair'),key:'第0910集',title:'第09-10集'},part('8')]
 orderParts({...show,kind:'剧集'},eps,now)
 assert.deepEqual(eps.flatMap(coveredParts),['8','9','10','11'])
 assert.deepEqual(coveredParts({key:'第0911集',title:'第09-11集'}),['第0911集'])
 const s=state(),m=stats()
 const ordered=[part('1','第01集'),{...part('second'),key:'第0203集',title:'第02-03集'},part('4','第04集')]
 resultNew(s,ordered.map(ep=>({q:{x,row:{...show,kind:'剧集'},num:8,ep},r:{...good,duration:5000}})),m,now)
 assert.equal(m.newParts,3)
 assert.equal(coveragePlan(s,now).gaps,0)
})

test('Only one early recheck per day after a temporary error on an independently verified origin',async()=>{
 const {digest}=await import('./rules.mjs')
 const start=Date.parse('2026-12-27T18:00:00Z'),hour=3600000
 const link=(key,r,host='media.example.org')=>({q:{group:'pair',ep:{key,url:'https://'+host+'/'+key+'/index.m3u8'}},r})
 const ok=link('1',{ok:true,overlay:false,frameChecks:3})
 const temporary=link('2',{ok:false,error:'hlsError',mediaStage:'segment-server'})
 const slow=link('3',{ok:false,error:'timeout'})
 const adopted=new Set([ok.q.ep.url]),s={}
 const failures=[{ok:false,error:'blockedRequest'},{ok:false,error:'rateLimited'},{ok:false,error:'accessDenied'}]
 const notEligible=[{ok:false,error:'hlsError',mediaStage:'segment-missing'},{ok:false,error:'hlsError',mediaStage:'manifest-transport'},
  {ok:false,error:'overlay',overlay:true},{ok:true,overlay:false,frameChecks:3}]
 const batch=[ok,temporary,slow,link('4',slow.r,'other.example.org'),...notEligible.map((r,i)=>link(String(i+5),r))]
 assert.equal(rememberFailures(s,batch,start,adopted),2)
 const key=digest(temporary.q.ep.url)
 assert.equal(s.probeRetry[key],start+3*hour)
 assert(!s.failedParts[key])
 assert.equal(Object.keys(s.failedParts).length,5)
 assert.equal(rememberFailures(s,[ok,temporary],start+4*hour,adopted),0)
 assert.equal(s.failedParts[key],start+4*hour)
 assert.equal(rememberFailures(s,[ok,temporary],start+29*hour,adopted),1)
 for(const r of failures)assert.equal(rememberFailures({},[...batch,link('9',r)],start,adopted),0)
 assert.equal(rememberFailures({},batch,start,new Set()),0)
 assert.equal(rememberFailures({},batch,start,adopted,new Set(['media.example.org'])),0)
 assert.equal(rememberFailures({},[ok,...Array.from({length:22},(_,i)=>link(String(i+2),slow.r))],start,adopted),16)
})

test('older foreign seasons rotate independently only after at least five proven episodes and six gaps',async()=>{
 const {backlog}=await import('./backlog.mjs')
 const {searchCursors}=await import('./state.mjs')
 const s=state()
 s.episodeTotals={}
 function add(i,year='2016',area='美国',ready=5,total=11){
  const id='910004'+i,local='local'+id
  const f={id:local,doubanId:id,year,area,rating:'8.5',title:'轮换剧集'+i,kind:'剧集'}
  s.catalog.films.push(f)
  s.items[local]=Array.from({length:ready},(_,n)=>({key:String(n+1),title:'第'+(n+1)+'集',
   lines:[{state:'ok',provider:'8',url:part(String(n+1)).url}]}))
  s.episodeTotals[id]=total
  return id
 }
 const a=add(1),b=add(2)
 add(3,'2026');add(4,'2019','中国大陆');add(5,'2020','法国',4);add(6,'2018','英国',6,11)
 const selected=large=>[...backlog(s,now,large).queries.values()].flatMap(m=>[...m.values()]).filter(o=>o.resumeSeason).map(o=>o.id)
 assert.deepEqual(selected(false),[])
 assert.deepEqual(selected(true),[a])
 assert.equal(searchCursors(s).longSeriesAfter,a)
 assert.deepEqual(selected(true),[b])
 assert.deepEqual(selected(true),[a])
 s.items['local'+b][0].lines[0].state='unknown'
 assert.deepEqual(selected(true),[a])
 assert.equal(searchCursors({longSeriesAfter:'bad/select'}).longSeriesAfter,undefined)
})

test('in a crowded queue one longer season gets a starting slot and at most one third reserved follow-ups',()=>{
 const s=state(),id='9311111'
 const make=(key,k,resumeSeason=false)=>({
  x:{id:key,title:key,tv:true,year:'2018'},num:8,group:'season',score:resumeSeason?0:100,
  row:{title:key,kind:'剧集',year:'2018',area:'美国',subjectId:key},resumeSeason,
  ep:{...part(String(k),'第'+k+'集'),url:'https://bfikuncdn.com/demo/'+key+'/'+k+'/index.m3u8'}})
 const seasons=Array.from({length:96},(_,i)=>String(8300000+i))
 const long=Array.from({length:22},(_,i)=>make(id,i+6,true))
 s.longSeriesAfter=id
 s.queue=[...seasons.flatMap(key=>[make(key,1),make(key,2)]),...long]
 const chosen=takeCandidates(s,80)
 assert.equal(chosen.length,80)
 assert(chosen.some(q=>q.resumeSeason))
 const first=[long[0],...seasons.map(key=>make(key,1))]
 const extra=continuations(s,first,24,now)
 assert.equal(extra.length,24)
 assert.deepEqual(extra.filter(q=>q.resumeSeason).map(q=>q.ep.key),['7','8','9','10','11','12','13','14'])
 assert.equal(new Set([...first,...extra].map(q=>q.ep.url)).size,first.length+extra.length)
 assert.deepEqual(continuations(s,first,0,now),[])
 assert(continuations(s,first,6,now).every(q=>!q.resumeSeason))
})
