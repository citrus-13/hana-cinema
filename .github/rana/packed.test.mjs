import test from 'node:test'
import assert from 'node:assert/strict'
import {refresh,splitCatalog} from './lite.mjs'
const template='<script type="application/json" id="rana-feature">[]</script><script type="application/json" id="rana-library" data-date="">{}</script><script type="application/json" id="rana-credits">{}</script><script type="application/json" id="rana-details">{}</script>'
const films=[
 {id:'abc',title:'星际穿越',year:'2014',kind:'电影',actors:'张<test>',alias:'',director:'A',description:'D',verified:2,failed:false},
 {id:'def',title:'另一个片名',year:'2025',kind:'剧集',director:'B',actors:'</script>',episodeCount:1,tvTopRank:1,rating:'',views:0},
]
const state={catalog:{publishedAt:1712600000000,films},items:{abc:[],def:[]}}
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
