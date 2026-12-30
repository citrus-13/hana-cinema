import {test} from 'node:test'
import assert from 'node:assert/strict'
import {acceptable,charts,plan} from './rules.mjs'
import {standbyParts} from './coverage.mjs'
import {discover} from './discovery.mjs'
import {resultNew} from './run.mjs'
const now=Date.parse('2026-12-30T00:00Z')
const source={
 title:'纸牌屋 第二季',kind:'剧集',year:'2014',subjectId:'22523356',externalId:'15323',
 actors:'凯文·史派西,罗宾·怀特',alias:'众议院要人 / 棋牌室',area:'美国',genres:'欧美',
 episodes:Array.from({length:13},(_,i)=>({key:String(i+1),title:'第'+(i+1)+'集',url:'https://hd.kuktxu.com/test/'+i+'/index.m3u8'}))
}
const fixture=()=>{
 const film={id:'season-two',title:source.title,doubanId:source.subjectId,year:source.year,episodeCount:13,verified:1,kind:'剧集',area:'美国'}
 const eps=source.episodes.map(({title,key})=>({title,key,lines:[{provider:'12',state:'ok',url:'https://primary.example/'+key+'/index.m3u8'}]}))
 return {catalog:{board:Object.fromEntries(charts.map(t=>[t,[]])),films:[film]},items:{[film.id]:eps},timings:{},queue:[],retry:{}}
}
test('A reviewed season alias is scoped to one exact listing, season, cast and sequence',()=>{
 assert(acceptable(source,23))
 assert(!acceptable(source,22))
 for(const change of [{alias:source.alias+' 加群'},{genres:'棋牌'},{year:'2015'},{title:'纸牌屋 第三季'},
  {subjectId:'1234567'},{externalId:'1234'},{actors:'其他'},{episodes:source.episodes.slice(1)},
  {episodes:source.episodes.slice().reverse()},{episodes:source.episodes.map(e=>({...e,title:'赌博'}))}]){
  assert(!acceptable({...source,...change},23))
 }
})
test('Base name search keeps primary, rejects other years, skips duplicate slots and checks every standby separately',async()=>{
 const state=fixture(),stats={feedErrors:0,episodes:0,added:0,newLines:0,upgraded:0}
 const deps={wait:async()=>{},fetcher:async(p,o)=>p.line===23&&o.query==='纸牌屋'?
  [source,{...source,year:'2015',alias:'其他'}]:[],lookupSubject:async()=>null}
 await discover(state,plan('fill',now),stats,now,deps)
 assert.equal(state.queue.length,13)
 const first=state.queue.find(x=>x.ep.key==='1')
 const duplicate=structuredClone(first)
 duplicate.ep.key='2'
 state.queue.push(duplicate)
 const selected=standbyParts(state,[first],now,16)
 assert.deepEqual(selected.map(q=>q.ep.key),source.episodes.slice(1).map(e=>e.key))
 assert.equal(standbyParts(state,[first],now,3).length,3)
 const good={ok:true,width:1280,height:720,duration:3020,ms:260,frameChecks:2,overlay:false,adSignals:0}
 resultNew(state,[{q:selected[0],r:{...good,overlay:true}},{q:selected[1],r:good}],stats,now)
 assert.equal(state.items['season-two'][1].lines.length,1)
 assert.equal(state.items['season-two'][2].lines.length,2)
 assert.equal(standbyParts(state,[first],now,16).length,11)
 assert.equal(stats.added,0)
})
test('A saturated staging queue retains a full corrected season within its ordinary cap',async()=>{
 const state=fixture(),stats={feedErrors:0}
 state.queue=Array.from({length:600},(_,i)=>({x:{id:'item'+i,title:'测试',year:'2014',tv:true},
  row:{title:'测试',year:'2014',kind:'剧集'},num:23,at:now,score:58,
  ep:{key:'1',title:'第01集',url:'https://hd.kuktxu.com/test/extra/'+i+'/index.m3u8'}}))
 await discover(state,plan('fill',now),stats,now,{wait:async()=>{},fetcher:async(p,o)=>p.line===23&&o.query==='纸牌屋'?[source]:[],lookupSubject:async()=>null})
 const picked=state.queue.filter(q=>q.x.id===source.subjectId)
 assert.equal(new Set(picked.map(q=>q.ep.key)).size,13)
 assert.equal(state.queue.length,550)
})

import {relatedStandbys} from './coverage.mjs'
test('A repeated recent pairing promotes up to four adjacent seasons, not unrelated series',()=>{
 const s=fixture()
 const film=s.catalog.films[0]
 s.items[film.id]=s.items[film.id].slice(0,3)
 for(let i=3;i<=7;i++){
  const f={...film,id:'s'+i,title:'纸牌屋 第'+i+'季',doubanId:String(5070000+i)}
  s.catalog.films.push(f)
  s.items[f.id]=[structuredClone(s.items[film.id][0])]
 }
 for(const [key,ep] of s.items[film.id].entries()){
  ep.lines.push({url:source.episodes[key].url,provider:'23',state:'ok',checkedAt:now})
 }
 const other={...film,id:'different',title:'另一部剧 第三季',doubanId:'5555555'}
 s.catalog.films.push(other)
 s.items.different=structuredClone(s.items.s3)
 assert.deepEqual(relatedStandbys(s,now),['5070003','5070004','5070005','5070006'])
 assert.deepEqual(relatedStandbys(s,now+86400001),[])
 s.items[film.id][0].lines[1].state='unknown'
 assert.deepEqual(relatedStandbys(s,now),[])
})
test('Related searches group by name, skip the wrong subject and keep untested episodes in the queue only',async()=>{
 const state=fixture(),stats={feedErrors:0}
 const key='season-two',third={...state.catalog.films[0],id:'third',title:'纸牌屋 第三季',year:'2015',doubanId:'25823412'}
 state.catalog.films.push(third)
 state.items.third=state.items[key].map(e=>({...e,lines:[{...e.lines[0],url:e.lines[0].url+'3'}]}))
 for(const [index,ep] of state.items[key].entries())ep.lines.push({url:source.episodes[index].url,provider:'23',state:'ok',checkedAt:now-60000})
 const match={...source,title:third.title,year:third.year,alias:'众议院要人',externalId:'15328',subjectId:third.doubanId,episodes:source.episodes.map(e=>({...e,url:e.url.replace('/test/','/third/')}))}
 let requests=0
 await discover(state,plan('fill',now),stats,now,{wait:async()=>{},fetcher:async(p,o)=>{
  if(p.line!==23||o.query!=='纸牌屋')return []
  requests++
  return [{...match,subjectId:'87654321'},match]
 },lookupSubject:async()=>null})
 assert.equal(requests,1)
 assert.equal(standbyParts(state,[],now,44).filter(q=>q.x.id===third.doubanId&&q.row.subjectId===third.doubanId).length,13)
 assert(state.items.third.every(ep=>ep.lines.length===1))
})
