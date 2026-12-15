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
