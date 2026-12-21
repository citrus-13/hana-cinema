import test from 'node:test'
import assert from 'node:assert/strict'
import {plan,checkPlayback,acceptable,fits,mediaOK,orderLines} from './rules.mjs'
import {resultExisting,resultNew} from './run.mjs'
import {discover,takeCandidates} from './discovery.mjs'

const when=Date.parse('2026-12-14T00:23:00Z')
const url='https://bfikuncdn.com/demo/feature.m3u8'
const ep={key:'1',title:'正片',url}
const row={title:'示例电影',year:'2026',subjectId:'1111111',kind:'电影',episodes:[ep]}
const x={title:row.title,id:row.subjectId,year:'2026',rate:'8.2',tv:false}
const q={ep,row,num:8,x}
const ok={ok:true,width:1920,height:1080,duration:5400,ms:987,adSignals:2,bitrate:2500000}
const initial=()=>({catalog:{board:{movie:[{...x}],fresh:[],tv:[],showing:[],top250:[]},films:[]},items:{},misses:{},timings:{},retry:{},queue:[]})
const metrics=()=>({added:0,episodes:0,upgraded:0,newLines:0,confirmed:0,down:0,feedErrors:0})
test('Paris calendar, dry runs and independent release slots',()=>{
 assert(plan('daily',when).weekly)
 assert(!plan('daily',when+86400000).weekly)
 assert(plan('daily',Date.parse('2026-08-02T23:23:00Z')).weekly)
 for(const m of ['check','daily','discover','charts'])assert(!plan(m).publish)
 assert(plan('publish').publish);assert(!plan('discover').charts)
 assert.throws(()=>plan('typo'))
})
test('Reject mixed releases, previews, off-site media and expiring token URLs',()=>{
 assert(acceptable(row,8));assert(fits(row,x,false))
 assert(!fits({...row,year:'2025'},x,false));assert(!fits({...row,subjectId:'1111112'},x,false))
 assert(!acceptable({...row,externalId:'9704'},8))
 assert(!acceptable({...row,title:row.title+'【抢先版】'},8))
 for(const s of ['http://bfikuncdn.com/a.m3u8','https://bfikuncdn.com.evil.example/a.m3u8',url+'?token=fixture',url+'#test','https://user@bfikuncdn.com/a.m3u8'])assert(!mediaOK(s,8))
 assert(!checkPlayback({...ok,duration:2400},'电影'));assert(!checkPlayback({...ok,width:0},'电影'))
 assert(!checkPlayback(ok,'电影',8000));assert(!checkPlayback({...ok,ok:false},'电影'))
})
test('No film unless a complete probe succeeded and links are mapped by subject',async()=>{
 const state=initial(),stats=metrics()
 await discover(state,plan('check'),stats,when,{fetcher:async p=>p.line===8?[row]:[],wait:async()=>{}})
 assert.equal(takeCandidates(state,12).length,1)
 resultNew(state,[{q,r:{ok:false}}],stats,when)
 assert.equal(state.catalog.films.length,0)
 resultNew(state,[{q,r:ok},{q,r:ok}],stats,when)
 assert.equal(state.catalog.films.length,1)
 const f=state.catalog.films[0]
 assert.equal(f.rating,x.rate);assert.equal(f.doubanId,x.id)
 assert.equal(state.catalog.board.movie[0].film.id,f.id)
 assert.equal(f.verified,1);assert.equal(f.height,1080)
 const improved={...q,num:13,ep:{...ep,url:'https://play.ly166.com:65/demo/feature.m3u8'}}
 resultNew(state,[{q:improved,r:{...ok,adSignals:1}}],stats,when+1)
 assert.equal(f.verified,2);assert.equal(state.items[f.id][0].lines[0].provider,'13')
 assert.equal(stats.upgraded,1)
})
test('Transient failures and regional outages do not immediately remove working lines',()=>{
 const s=initial(),m=metrics();resultNew(s,[{q,r:ok}],m,when)
 const film=s.catalog.films[0],entry=s.items[film.id][0],l=entry.lines[0]
 const failed={film,ep:entry,l,r:{ok:false}}
 resultExisting(s,[failed],m,when+1)
 assert.equal(l.state,'ok');assert.equal(Object.keys(s.misses).length,0)
 const companion={film,ep:entry,l:{...l,url:url.replace('feature','other')},r:ok}
 resultExisting(s,[failed,companion],m,when+2)
 resultExisting(s,[failed,companion],m,when+5000)
 assert.equal(l.state,'ok')
 resultExisting(s,[failed,companion],m,when+86400000)
 assert.equal(l.state,'bad')
 resultExisting(s,[{...failed,r:ok}],m,when+86400001)
 assert.equal(l.state,'ok')
})
test('Preferred line is playable before quality, then fewer recognized inserts',()=>{
 const good={...ok,state:'ok',provider:'8',url}
 const bad={...good,url:url+'b',width:3840,height:2160,state:'bad'}
 const quiet={...good,url:url+'q',adSignals:1}
 assert.deepEqual(orderLines([bad,good,quiet,good]),[quiet,good,bad])
})
test('The previously reviewed 29 minute special stays eligible, other short clips still fail',()=>{
 const state=initial(),m=metrics()
 const clip={...ok,duration:1750}
 resultNew(state,[{q,r:clip}],m,when)
 assert.equal(state.catalog.films.length,0)
 const special={...q,x:{...x,id:'39016966',year:'2026',title:'小丑回魂：德里故事'}}
 resultNew(state,[{q:special,r:clip}],m,when)
 assert.equal(state.catalog.films.length,1)
})

import {regular} from './run.mjs'
import {createRequestPolicy} from './browser.mjs'
import {identifyBreaks} from './quality.mjs'
import {episodeEligible,providers} from './rules.mjs'
test('All nine catalog sources have explicit host and port boundaries',()=>{
 assert.equal(providers.length,9)
 assert(mediaOK('https://b2.bdzybf22.com/videos/test/index.m3u8',41))
 assert(!mediaOK('https://b2.bdzybf22.com/videos/test/index.m3u8',23))
 assert(!mediaOK('https://b2.bdzybf22.com:8888/videos/test/index.m3u8',41))
 const pol=createRequestPolicy(['hnts.ymuuy.com','c.baisiweiting.com','hn.bfvvs.com'])
 assert(pol.allows('https://hnts.ymuuy.com:65/a.ts'))
 assert(pol.allows('https://c.baisiweiting.com:18443/a.ts'))
 assert(!pol.allows('https://hnts.ymuuy.com:18443/a.ts'))
 assert(!pol.allows('https://hn.bfvvs.com:65/a.ts'))
 assert(!mediaOK('https://hn.bfvvs.com/feature.m3u8',23))
 assert(mediaOK('https://hn.bfvvs.com/feature.m3u8',22))
})
test('Legacy films without a rating ID rotate and never acquire a fabricated ID',async()=>{
 const state=initial(),m=metrics()
 const id='aa012345678901234567',film={id,title:'另一个片名',kind:'电影',year:'2026',episodeCount:1,actors:'张三',verified:0}
 state.catalog.films=[film]
 const l={url,provider:'8',state:'unknown'}
 state.items[id]=[{...ep,lines:[l]}]
 const review=regular(state,plan('discover'),when)
 assert.equal(review[0].film,film)
 resultExisting(state,[{...review[0],r:{ok:false}}],m,when)
 assert.equal(l.checkedAt,when)
 const alt={...row,subjectId:'',actors:'张三',title:film.title,episodes:[{...ep,url:url.replace('feature','alt')}]}
 await discover(state,plan('discover'),m,when,{fetcher:async(p,o)=>p.line===8&&o.mode==='search'?[alt]:[],wait:async()=>{}})
 assert.equal(state.queue.length,1)
 resultNew(state,[{q:state.queue[0],r:ok}],m,when+1)
 assert.equal(film.verified,1)
 assert.equal(state.catalog.films.length,1)
 assert.equal(film.doubanId,undefined)
 assert.equal(film.rating,undefined)
 assert(!episodeEligible(film,{title:'TC中字'}))
 assert(!episodeEligible(film,{title:'第01集预告片'}))
})
test('Only provider-specific internal insertion signatures count',()=>{
 for(const [provider,pattern] of [['27',[5,5,3.2]],['25',[3,3,5,3,3,.64]]]){
  const fragments=[{cc:0,start:0,duration:620},...pattern.map((duration,i)=>({cc:1,start:620+i*5,duration})),{cc:2,start:658,duration:510}]
  assert.equal(identifyBreaks(provider,fragments).length,1)
  assert.equal(identifyBreaks('23',fragments).length,0)
  assert.equal(identifyBreaks(provider,fragments.slice(1)).length,0)
  assert.equal(identifyBreaks(provider,fragments.slice(0,-1)).length,0)
 }
})

import {quietSelection} from './state.mjs'
test('The high definition filter requires zero signals on the default line, not an unplayed alternative',()=>{
 const film={id:'f',verified:1,kind:'电影'}
 const line={state:'ok',height:1080,width:1920,adSignals:0}
 const ep={key:'1',title:'正片',lines:[line]}
 const arg={catalog:{films:[film]},items:{f:[ep]}}
 assert.deepEqual(quietSelection(arg),['f'])
 for(const delta of [{state:'unknown'},{width:720},{height:816},{adSignals:undefined},{adSignals:1}]){
  ep.lines=[{...line,...delta},line]
  assert.deepEqual(quietSelection(arg),[])
 }
 film.kind='综艺'
 arg.items.f.push({...ep,key:'2',lines:[line]})
 assert.deepEqual(quietSelection(arg),['f'])
})
test('A normalized title already present without a subject is not added as a duplicate from staging',()=>{
 const state=initial(),m=metrics()
 state.catalog.films.push({id:'22334455667788990000',year:x.year,title:'示例 电影',kind:'电影',verified:0})
 resultNew(state,[{q,r:ok}],m,when)
 assert.equal(state.catalog.films.length,1)
 assert.equal(state.catalog.films[0].doubanId,undefined)
})
test('Prefer measured clean UHD and FHD. Keep 1920-wide scope cuts separate from strict FHD',()=>{
 const hd={...ok,state:'ok',provider:'22',adSignals:0,url}
 const uhd={...hd,url:url+'4k',width:3840,height:2160}
 const scope={...hd,url:url+'scope',height:804}
 const unknown={...hd,url:url+'unknown',adSignals:undefined}
 const insert={...uhd,url:url+'insert',adSignals:1}
 assert.deepEqual(orderLines([insert,scope,unknown,hd,uhd]).slice(0,2),[uhd,hd])
 const s={catalog:{films:[{id:'a',verified:1}]},items:{a:[{lines:[scope]}]}}
 assert.deepEqual(quietSelection(s),[])
 assert.deepEqual(quietSelection(s,true),['a'])
})

test('Only reviewed alternate open film files are accepted',()=>{
 const film='https://upload.wikimedia.org/wikipedia/commons/0/02/Glass_Half_-_Blender_Open_Movie-full_movie.webm'
 assert(mediaOK(film,'commons'))
 assert(!mediaOK(film,'23'))
 assert(!mediaOK(film+'?redirect=x','commons'))
 assert(!mediaOK(film.replace('Glass_Half','Other'),'commons'))
})

import {catalogExclusions,excluded} from './selection.mjs'
import {applySelection} from './apply-selection.mjs'
test('Keep unrated premieres, full feature films and short films. Reject low ratings and off-topic versions.',()=>{
 for(const film of [{title:'新电影',rate:''},{title:'电影',rating:'5.0'},{title:'半满半空',genres:'动画,短片'},{title:'色，戒',rating:'8.6',genres:'剧情,情色'}])assert(!excluded(film))
 for(const film of [{title:'片名',rate:'4.9'},{title:'片名',rating:'4.5'},{genres:'爽文短剧'},{title:'片名—抢先版'},{title:'《片名》独家特辑'},{kind:'体育',title:'联赛 A vs B'}])assert(excluded(film))
})
test('Keep distinct subjects and remove only the redundant edition of a title',()=>{
 const films=[{id:'a',title:'A B',year:'2015',kind:'电影'},{id:'b',title:'AB',year:'2015',kind:'电影',doubanId:'987654'},{id:'c',title:'AB',year:'2015',kind:'电影',doubanId:'987655'}]
 assert.deepEqual([...catalogExclusions(films).keys()],['a'])
})
test('Publication removes excluded streams and chart links without changing the original ranks',()=>{
 const state=initial()
 state.catalog.films=[{id:'hidden',title:'非正片',genres:'短剧'}]
 state.items.hidden=[{}]
 state.catalog.board.movie[0].film={id:'hidden'}
 const rank=state.catalog.board.movie[0].rank
 applySelection(state)
 assert.equal(state.catalog.board.movie[0].rank,rank)
 assert(!state.catalog.board.movie[0].film)
 assert.deepEqual(state.items,{})
 assert.equal(state.catalog.films.length,0)
})

test('Low scores and short dramas cannot enter through a cached queue. At exactly five eligibility is retained.',()=>{
 const s=initial(),m=metrics()
 resultNew(s,[{q:{...q,x:{...q.x,rate:'4.9'}},r:ok},{q:{...q,row:{...q.row,genres:'短剧'}},r:ok}],m,when)
 assert.equal(s.catalog.films.length,0)
 resultNew(s,[{q:{...q,x:{...q.x,rate:'5.0'}},r:ok}],m,when)
 assert.equal(s.catalog.films.length,1)
})
test('Rating and short drama filters do not renumber the Douban chart',()=>{
 const s=initial()
 s.catalog.board.movie=[{...x,rank:1,rate:'4.8'},{...x,id:'2222222',rank:2,rate:'5.0'}]
 applySelection(s)
 assert.deepEqual(s.catalog.board.movie.filter(t=>!excluded(t)).map(t=>t.rank),[2])
 assert(!s.catalog.board.movie[0].cover)
})
import {refreshRatings} from './update-ratings.mjs'
test('Previously unrated films are rechecked only by confirmed subject, name and year',async()=>{
 const state=initial()
 const f={id:'a',title:'样片',doubanId:'5000000',year:'2025',episodeCount:1,verified:1,kind:'电影'}
 state.catalog.films=[f]
 const check=(id,title='样片',rate='4.4')=>refreshRatings(state,when,async()=>({id,title,rate,year:'2025'}),async()=>{})
 await check('5000001')
 await check('5000000','同名异片')
 assert.equal(f.rating,undefined)
 await check('5000000')
 assert.equal(f.rating,'4.4')
 await check('5000000','样片','')
 assert.equal(f.rating,'4.4')
 applySelection(state)
 assert.equal(state.catalog.films.length,0)
})
test('Short serials are distinguished from the same name in another year and from animated films',()=>{
 assert(excluded({title:'卿本佳人',kind:'剧集',year:'2024'}))
 assert(!excluded({title:'卿本佳人',kind:'剧集',year:'2016'}))
 assert(excluded({title:'测试·动态漫画',kind:'动漫'}))
 assert(!excluded({title:'长篇动画电影',kind:'动漫'}))
})
import {premiereDate} from './rules.mjs'
test('Series premiere dates must be valid calendar dates. Updates are not premieres.',()=>{
 assert.equal(premiereDate('2024-02-29'),'2024-02-29')
 for(const v of ['2026-02-29','2026-13-01','2026-12-01T22:00','2026-9-3','',null,234])assert.equal(premiereDate(v),'')
 const s=initial()
 resultNew(s,[{q:{...q,x:{...x,premiere:'2026-01-03'}},r:ok}],metrics(),when)
 assert.equal(s.catalog.films[0].premiere,undefined)
})
test('Update a verified series even when it left the chart, filling the earliest gap first',async()=>{
 const s=initial(),m=metrics(),series={...x,id:'7272727',title:'追剧测试',tv:true,premiere:'2026-12-02'}
 const episode=n=>({key:String(n),title:'第'+n+'集',url:url.replace('feature','episode'+n)})
 const source={...row,title:series.title,kind:'剧集',subjectId:series.id,episodes:[1,3,4,5,6,7,8,9,10,11,12,13,14,15].map(episode)}
 resultNew(s,[{q:{x:series,row:source,ep:episode(1),num:8},r:ok}],m,when)
 const film=s.catalog.films[0]
 assert.equal(film.premiere,series.premiere)
 await discover(s,plan('discover'),m,when,{fetcher:async(p,o)=>p.line===8&&o.mode==='search'&&o.query===series.title?[source]:[],lookupSubject:async()=>null,wait:async()=>{}})
 assert.deepEqual(s.queue.map(q=>q.ep.key),Array.from({length:12},(_,i)=>String(i+3)))
 assert.equal(s.items[film.id].length,1)
 resultNew(s,[{q:s.queue[0],r:{...ok,ok:false}}],m,when)
 assert.equal(s.items[film.id].length,1)
 resultNew(s,[{q:s.queue[0],r:ok}],m,when)
 assert.equal(s.items[film.id].length,2)
})
test('New dramas carry confirmed premiere dates through discovery and block mini series',async()=>{
 const s=initial(),m=metrics(),x2={...x,id:'7171717',title:'追剧测试',tv:true,rate:'',premiere:'2026-12-11'}
 const source={...row,title:x2.title,kind:'剧集',subjectId:x2.id,episodes:[{...ep,title:'第1集'}]}
 await discover(s,plan('discover'),m,when,{fetcher:async(p,o)=>p.line===8&&o.mode==='latest'?[source]:[],lookupSubject:async()=>x2,wait:async()=>{}})
 assert.equal(s.queue.length,1)
 resultNew(s,[{q:s.queue[0],r:ok}],m,when)
 const f=s.catalog.films[0]
 assert.equal(f.premiere,x2.premiere)
 await refreshRatings(s,when,async()=>({...x2,premiere:'2026-12-32',rate:'8.6'}),async()=>{})
 assert.equal(f.premiere,x2.premiere)
 assert.equal(f.rating,'8.6')
 for(const title of ['卿本红尘却相宜','胜意昭华','夜玲珑','大事件2026'])assert(excluded({title,kind:'剧集',year:'2026',rate:'9.0'}))
 assert(!excluded({title:'大事件',kind:'电影',year:'2026'}))
})
import {poster} from './rules.mjs'
test('Alternate TV artwork is limited to the exact HTTPS host and cover path',()=>{
 const path='/cover/5124ec804c4633ad5e127f3f9543bc14.jpg'
 const valid='https://image.jinyingimg.com'+path
 assert.equal(poster(valid),valid)
 for(const url of ['http://image.jinyingimg.com'+path,'https://image.jinyingimg.com.invalid'+path,valid+'?id=1',valid.replace('/cover/','/proxy/'),valid.replace('.jpg','.svg')])assert.equal(poster(url),'')
})
test('accept a fixed dated JPEG cover path only',()=>{
 const valid='https://img.bdzyimg1.com/upload/vod/20250313-1/fe234f033ee4a47067520542a0486094.jpg'
 assert.equal(poster(valid),valid)
 assert.equal(poster(valid.replace('img.bdzyimg1','www.mdzypic')),valid.replace('img.bdzyimg1','www.mdzypic'))
 for(const url of [valid+'?v=1',valid.replace('https','http'),valid.replace('.com/','.com.invalid/'),valid.replace('/vod/','/proxy/'),valid.replace('.jpg','.svg')])assert.equal(poster(url),'')
})
import {validateDocumentary} from './state.mjs'
test('documentary ranks are limited to the Douban category and allow ties',()=>{
 const film={kind:'纪录片',episodeCount:1,doubanId:'3765826',docRank:1}
 validateDocumentary(film)
 validateDocumentary({...film,doubanId:'1234567'})
 validateDocumentary({...film,docRank:250})
 for(const patch of [{docRank:0},{docRank:251},{docRank:1.5},{docRank:'1'},{kind:'剧集'},{docSeries:true},{doubanId:''}]){
  assert.throws(()=>validateDocumentary({...film,...patch}),/invalid documentary/)
 }
})
test('documentary series require a multi-episode documentary',()=>{
 const series={kind:'纪录片',episodeCount:2,docSeries:true}
 validateDocumentary(series)
 for(const patch of [{docSeries:'true'},{kind:'电影'},{episodeCount:1}]){
  assert.throws(()=>validateDocumentary({...series,...patch}),/invalid documentary series/)
 }
})
