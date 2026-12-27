import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {backlog,missingRow} from './backlog.mjs'
import {charts,digest,norm,mediaOK,plan,quietHD,reviewedFallback} from './rules.mjs'
import {searchCursors} from './state.mjs'
import {durationMatches} from './alternatives.mjs'
import {discover} from './discovery.mjs'
import {resultNew} from './run.mjs'
const now=Date.parse('2026-12-28T07:00:00Z')
const seeds=JSON.parse(readFileSync(new URL('./backlog.json',import.meta.url)))
const first=seeds.find(x=>x.id==='37345248'),spanish=seeds.find(x=>x.id==='27025122')
const hd={ok:true,width:1920,height:1080,duration:3420,adSignals:0,ms:470}
function fixture(...entries){
 const s={catalog:{board:Object.fromEntries(charts.map(t=>[t,[]])),films:[]},items:{},timings:{},queue:[],retry:{}}
 for(const x of entries){
  const id=digest(norm(x.title)+'|'+x.year).slice(0,20)
  s.catalog.films.push({id,doubanId:x.id,title:x.title,year:x.year,kind:'剧集',area:'西班牙',verified:1,episodeCount:x.total,rating:x.rate})
  s.items[id]=Array.from({length:x.total},(_,i)=>({key:String(i+1),title:'第'+(i+1)+'集',lines:[
   {provider:'8',state:'ok',width:i?1920:1280,height:i?1080:720,adSignals:i?0:3,url:'https://bfikuncdn.com/demo/'+id+'/'+i+'/index.m3u8'}
  ]}))
 }
 return s
}
const wanted=(s,x,large)=>backlog(s,now,large).queries.get(x.title)?.get(x.id)
test('HD searches rotate complete seasons and yield to actual gaps',()=>{
 const s=fixture(first,spanish)
 assert(!wanted(s,first,false))
 assert.deepEqual([...wanted(s,first,true).keys],['2','3','4'])
 assert.equal(searchCursors(s).qualityAfter,first.id)
 assert.equal(wanted(s,spanish,true).keys.size,15)
 const parts=s.items[s.catalog.films[0].id]
 Object.assign(parts[0].lines[0],{width:1920,height:1080,adSignals:0})
 assert(!wanted(s,first,true))
 parts[1].lines[0].state='bad'
 assert.deepEqual([...wanted(s,first,false).keys],['1','3','4'])
})
test('first-season suffix must match the subject, actors and full episode sequence',()=>{
 const x=wanted(fixture(spanish),spanish,true)
 const episodes=Array.from({length:x.total},(_,i)=>({key:String(i+1),title:'第'+(i+1)+'集'}))
 const row={title:x.alias,kind:'剧集',year:x.year,subjectId:x.id,actors:'艾妲·弗尔奇,布兰卡·波蒂略',episodes}
 const match=missingRow(row,x)
 assert.equal(match.title,x.title)
 assert.deepEqual(match.episodes,[episodes[0]])
 for(const change of [{year:'2026'},{subjectId:''},{actors:'艾妲·弗尔奇,艾妲·弗尔奇'},{title:x.title+' 第二季'},
  {episodes:episodes.slice(1)},{episodes:[episodes[0],...episodes.slice(0,-1)]},{episodes:[...episodes,{key:'17',title:'第17集'}]}])
  assert(!missingRow({...row,...change},x))
})
test('replacement uses the matching episode duration including the long finale',()=>{
 const q={x:spanish,ep:{key:'16'}}
 assert(durationMatches(q,104*60))
 assert(!durationMatches(q,70*60))
 assert(!durationMatches({...q,ep:{key:'1'}},104*60))
 assert(!durationMatches({...q,ep:{key:'17'}},104*60))
 assert(!durationMatches({x:first,ep:{key:'1'}},12*60))
})
test('a legacy host or an unknown URL alone cannot grant a fallback',()=>{
 const url='https://play.modujx12.com/demo/unknown/index.m3u8'
 assert(!mediaOK(url,25))
 assert(!reviewedFallback({}, {key:'1'}, {state:'ok',url,provider:'25'}))
})
test('only a measured replacement supersedes an existing line on the same provider',async()=>{
 const s=fixture(first),film=s.catalog.films[0],parts=s.items[film.id]
 const old=parts[0].lines[0]
 const row={title:first.title,year:first.year,kind:'剧集',area:film.area,subjectId:first.id,
  episodes:parts.map(e=>({key:e.key,title:e.title,url:'https://bfikuncdn.com/demo/new/'+e.key+'/index.m3u8'}))}
 const m={feedErrors:0,episodes:0,added:0,newLines:0,upgraded:0}
 await discover(s,plan('fill',now),m,now,{fetcher:async(p,o)=>p.line===8&&o.query===first.title?[row]:[],wait:async()=>{},get:null,lookupSubject:async()=>{}})
 assert.deepEqual(s.queue.map(q=>q.ep.key),['1'])
 const q=s.queue[0]
 for(const r of [{...hd,ok:false},{...hd,overlay:true},{...hd,duration:800}])resultNew(s,[{q,r}],m,now)
 assert.deepEqual(parts[0].lines,[old])
 resultNew(s,[{q,r:hd}],m,now)
 assert(quietHD(film,parts[0].lines[0]))
 assert.equal(parts[0].lines[1],old)
 assert.equal(m.upgraded,1)
 assert(!wanted(s,first,true))
})
test('a replacement cannot reuse a playlist or import a conflicting year, ID or short drama',async()=>{
 const s=fixture(first),parts=Object.values(s.items)[0]
 const input={title:first.title,year:first.year,kind:'剧集',area:'西班牙',subjectId:first.id}
 const row={...input,episodes:[{key:'1',title:'第1集',url:'https://bfikuncdn.com/demo/better/index.m3u8'}]}
 const bad=[{...row,year:'2019'},{...row,subjectId:'11111111'},{...row,title:row.title+'短剧'},
   {...row,episodes:[{...row.episodes[0],url:parts[0].lines[0].url}]}]
 const m={feedErrors:0}
 await discover(s,plan('fill',now),m,now,{fetcher:async(p,o)=>p.line===8&&o.query===first.title?bad:[],wait:async()=>{},get:null,lookupSubject:async()=>{}})
 assert.deepEqual(s.queue,[])
})
