import test from 'node:test'
import assert from 'node:assert/strict'
import {compact,foldSeasons,browseCatalog,refresh,splitCatalog,splitPosters} from './lite.mjs'
const template='<script type="application/json" id="rana-feature">[]</script><script type="application/json" id="rana-library" data-date="">{}</script><script type="application/json" id="rana-credits">{}</script><script type="application/json" id="rana-details">{}</script>'
const films=[
 {id:'abc',title:'星际穿越',year:'2014',kind:'电影',actors:'张<test>',alias:'',director:'A',description:'D',verified:2,failed:false},
 {id:'def',title:'另一个片名',year:'2025',kind:'剧集',director:'B',actors:'</script>',episodeCount:1,tvTopRank:1,rating:'',views:0},
]
const state={catalog:{publishedAt:1712600000000,films},items:{abc:[],def:[]}}
test('Browse data retains calendar values and fallback subject IDs without publishing maintenance records inline',()=>{
 const track={date:'2026-07-14',digital:'',rate:'7.4',audio:'法语',languages:['法语'],imdb:'tt10001',aliases:['Titre'],minutes:123}
 const data={films,columns:{subjectId:['12345','67890',null,'45678'],doubanId:['12345','23456','34567',null]},
  cinema:{first:{abc:7},up:{def:9},soon:[],play:['abc'],retry:{abc:10},tracks:{12345:track}}}
 const original=structuredClone(data)
 const view=browseCatalog(data)
 assert.deepEqual(view.columns.subjectId,[null,'67890',null,'45678'])
 const subject=(columns,i)=>columns.subjectId[i]||columns.doubanId[i]||''
 for(let i=0;i<4;i++)assert.equal(subject(view.columns,i),subject(data.columns,i))
 assert.deepEqual(view.cinema,{first:{abc:7},up:{def:9},soon:[],play:['abc'],tracks:{
  12345:{date:track.date,digital:'',rate:'7.4',audio:'法语',languages:['法语']}}})
 assert.deepEqual(original,data)
 assert.deepEqual(browseCatalog(view),view)
})
test('Catalog credits follow source order, preserving sparse fields, false, zero and empty values',()=>{
 const {library,credits}=splitCatalog(state.catalog)
 assert.equal(library.columns.actors,undefined)
 assert.deepEqual(credits.alias,['',null])
 assert.deepEqual(library.columns.views,[null,0])
 assert.deepEqual(library.columns.failed,[false,null])
 assert.equal(credits.publishedAt,library.publishedAt)
 for(const [name,column] of Object.entries({...library.columns,...credits})){
  if(name==='publishedAt')continue
  column.forEach((v,i)=>{if(v!==null)library.films[i][name]=v})
 }
 assert.deepEqual(library.films,films)
})
test('Credits, inline catalog and standbys regenerate in sync, without active markup',()=>{
 const out=refresh(template,state)
 assert.equal(refresh(out,state),out)
 assert(!out.includes(films[0].actors))
 const [hero,library,credit,details]=Array.from(out.matchAll(/<script [^>]+>(.*?)<\/script>/g),m=>JSON.parse(m[1]))
 assert.equal(hero[0].id,'abc')
 assert.equal(library.films[1].id,'def')
 assert.equal(details.descriptions.abc,'D')
 assert.equal(credit.actors[1],'</script>')
 assert.deepEqual(library.columns.description,['',null])
 const reversed=refresh(out,{catalog:{...state.catalog,films:[...films].reverse()},items:state.items})
 assert.equal(JSON.parse(reversed.match(/id="rana-credits">(.*?)<\/script>/)[1]).actors[0],'</script>')
 assert.throws(()=>refresh(template+'<script type="application/json" id="rana-credits"></script>',state))
})
test('References keep the first item, missing values and the original source objects intact',()=>{
 const data={catalog:{...state.catalog,quiet1080:['abc','def'],banners:{abc:['banner']},
  cinema:{first:{abc:123},play:['def']},board:{at:5,top250:[{film:{id:'abc'}},{film:{id:'def'}},{title:'third'}]}},items:state.items}
 const before=structuredClone(data)
 const tagged=template+'<script id="rana-catalog-ready" data-rana-refs="1"></script>'
 const out=refresh(tagged,data)
 const lib=JSON.parse(out.match(/id="rana-library" data-date="[^"]*">([^]*?)<\/script>/)[1])
 const details=JSON.parse(out.match(/id="rana-details">([^]*?)<\/script>/)[1])
 assert.equal(lib.refs,1)
 assert.deepEqual(lib.quiet1080,[0,1])
 assert.deepEqual(lib.banners,[[0,['banner']]])
 assert.deepEqual(lib.board.top250,[{film:{id:0}},{film:{id:1}},{title:'third'}])
 assert.deepEqual(lib.cinema,{play:[1],first:[[0,123]]})
 assert.deepEqual(details.descriptions,[[0,'D']])
 assert.equal(details.publishedAt,lib.publishedAt)
 assert.deepEqual(data,before)
 assert.equal(refresh(out,data),out)
 const next=refresh(out,{catalog:{...data.catalog,films:[...films].reverse()},items:data.items})
 assert.deepEqual(JSON.parse(next.match(/id="rana-details">([^]*?)<\/script>/)[1]).descriptions,[[1,'D']])
})

test('Progressive artwork keeps the first poster index, subject order and exact warning URLs across refreshes',()=>{
 const data={catalog:{...state.catalog,films:films.map((f,i)=>({...f,poster:'https://example.org/'+i+'.jpg'})),
  board:{at:1,top250:[{id:'10000',film:{id:'abc'},posters:['https://example.org/0.jpg','https://example.org/2.jpg']},{id:'20000',posters:[]},{id:'30000'}]},
  banners:{def:['https://example.org/video.m3u8']}},items:state.items}
 const saved=structuredClone(data)
 const block='<script type="application/json" id="rana-art">{}</script>'
 const progressive=template.replace('<script type="application/json" id="rana-credits">',block+'<script type="application/json" id="rana-credits">')+'<script id="rana-catalog-ready" data-rana-refs="1"></script>'
 const html=refresh(progressive,data)
 const [hero,lib,art]=[...html.matchAll(/<script [^>]+>(.*?)<\/script>/g)].slice(0,3).map(m=>JSON.parse(m[1]))
 assert.equal(lib.art,1)
 assert.deepEqual(lib.banners,[])
 assert.equal(lib.columns.poster[0],'https://example.org/0.jpg')
 assert.deepEqual(lib.board.top250,[{id:'10000',film:{id:0}},{id:'20000'},{id:'30000'}])
 assert.equal(art.publishedAt,lib.publishedAt)
 assert.deepEqual(art.fallback.top250,[[0,'10000',0,'https://example.org/2.jpg'],[1,'20000']])
 assert.deepEqual(art.banners,[[1,['https://example.org/video.m3u8']]])
 assert.deepEqual(saved,data)
 assert.equal(refresh(html,data),html)
 assert.throws(()=>refresh(progressive+block,data))
 const reversed={...data,catalog:{...data.catalog,films:[...data.catalog.films].reverse()}}
 const reordered=JSON.parse(refresh(html,reversed).match(/id="rana-art">([^]*?)<\/script>/)[1])
 assert.equal(reordered.fallback.top250[0][2],1)
 assert.equal(reordered.banners[0][0],0)
})

test('The first two pages, chart entries, hero and earlier poster references remain eager',()=>{
 const films=Array.from({length:80},(_,i)=>({id:'id'+i,kind:'电影'}))
 const poster=films.map((_,i)=>'https://example.org/'+i+'.jpg')
 const source={films,columns:{poster,updated:films.map((_,i)=>80-i)},board:{movie:[{film:{id:79}}]},publishedAt:11}
 const before=structuredClone(source)
 const {library,posters}=splitPosters(source,{fallback:{movie:[[0,'10000',78]]}},[films[77]])
 assert.deepEqual(library.columns.poster.slice(0,72),poster.slice(0,72))
 assert.deepEqual(library.columns.poster.slice(77),poster.slice(77))
 assert.equal(library.later,5)
 assert.deepEqual(posters.late,[72,73,74,75,76].map(i=>[i,poster[i]]))
 assert.deepEqual(source,before)
})

test('Compact only regular solo fallback seasons with fully represented line data',()=>{
 const ep=(i,edit={})=>({key:String(i),title:'第0'+i+'集',lines:[{provider:'212',label:'线路',url:'https://example.org/'+i,state:'ok',checkedAt:1000-i,ms:30,width:1920,height:1080,bitrate:0,adSignals:0,...edit}]})
 const a=[ep(1),ep(2,{height:800})]
 const doc={publishedAt:1100,refs:1,descriptions:[],standby:[[0,a],[1,[ep(1),ep(2,{adSignals:2})]],[2,[ep(1),ep(3)]],[3,[ep(1),ep(2,{extra:true})]],[4,[ep(1)]]]}
 const saved=structuredClone(doc),result=foldSeasons(doc)
 assert.deepEqual(doc,saved)
 assert.deepEqual(result.standby,saved.standby.slice(1))
 assert.deepEqual(result.seasons,[[0,'212','线路',999,1920,1080,0,[['https://example.org/1',30,0],['https://example.org/2',30,-1,1920,800,0]]]])
})

test('Season captions count individual parts without altering saved selector keys',()=>{
 const record=keys=>keys.map(([key,title])=>({key,title,lines:[]}))
 const items={a:record([['1-2','第01-02集'],['3','第03集']]),b:record([['1','第01集'],['第0203集','第02-03集']]),c:record([['1','第01集'],['2','第02集']]),d:record([['1-2','第01-02集'],['1','第01集'],['2','第02集']]),e:record([['1','第01集'],['第0203集','第02-04集']])}
 const state={catalog:{films:Object.keys(items).map(id=>({id,kind:'剧集',episodeCount:items[id].length}))},items}
 const prior=structuredClone(state)
 const data=compact(state)
 assert.deepEqual(data.films.map(f=>f.episodeTotal??f.episodeCount),[3,3,2,2,2])
 assert.deepEqual(data.films.map(f=>f.episodeCount),[2,2,2,3,2])
 assert.deepEqual(state,prior)
})
