import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {bindCuts,episodeCuts} from './episode-cuts.mjs'
import {digest} from './rules.mjs'
import {newTarget} from './run.mjs'

const rows=JSON.parse(readFileSync(new URL('./episode-cuts.json',import.meta.url)))
const u='https://bfikuncdn.com/samples/old/index.m3u8'
const v='https://play.modujx12.com/samples/new/index.m3u8'
const unique=rows.find(a=>a.key==='第1718集')
const f={id:unique.id,kind:'剧集',title:unique.title,doubanId:unique.subject,area:unique.area,year:unique.year}
const x={id:f.doubanId,title:f.title,tv:true,year:f.year,film:{id:f.id}}
const source={title:f.title,area:f.area,kind:'剧集',year:f.year,subjectId:f.doubanId,externalId:'11033',actors:'演员甲,演员乙'}
const l={provider:'8',url:u,state:'ok'},entry={key:unique.key,title:unique.caption,lines:[l]},ep={key:entry.key,title:entry.title,url:v}
const listing=digest(JSON.stringify([25,source.externalId,source.subjectId,source.kind,source.title,source.year,source.area,source.actors,ep.key,ep.title,ep.url]))
const rec={num:25,code:source.externalId,pin:digest(v),seconds:2546,listing}
const reviewed={...unique,reference:2478,main:digest(u),entries:[rec]}
const cuts=bindCuts([reviewed])
const q={x,row:source,ep,num:25,group:'pair',episodeCut:true}
const r={ok:true,width:1280,height:720,duration:2546,frameChecks:3,overlay:false}
test('Only reviewed episode identities and separate catalogs can use short double-length slots',()=>{
 assert.equal(episodeCuts.legacy.length,3)
 assert(!JSON.stringify(rows).includes('://'))
 assert.throws(()=>bindCuts([reviewed,reviewed]))
 for(const d of [{key:'17'},{main:'oops'},{reference:5000},{entries:[{...rec,num:250}]}])assert.throws(()=>bindCuts([{...reviewed,...d}]))
 assert.equal(newTarget(q).samples,3)
 assert(cuts.runtime(f,entry,l,2478))
 assert(cuts.runtime(f,entry,{provider:'25',url:v},2546))
 assert(!cuts.runtime(f,entry,{provider:'25',url:v},2478))
 assert(!cuts.runtime(f,{...entry,key:'17'},l,2478))
 assert(!cuts.runtime(f,entry,{...l,url:u+'1'},2478))
 assert(!cuts.runtime(f,entry,{provider:'8',url:v},2546))
})
test('Changed credits, URLs, order, time, identity or a missing original cannot create another key',()=>{
 const pass=(args=q,media=r,old=2478,slot=entry)=>cuts.verified(f,slot,l,args,media,old)
 assert(pass())
 for(const d of [{title:'第17集'},{key:'17'},{url:u}])assert(!pass({...q,ep:{...ep,...d}}))
 for(const d of [{actors:'其他人'},{externalId:'11034'},{year:'2018'},{subjectId:''}])assert(!pass({...q,row:{...source,...d}}))
 for(const d of [{num:8},{group:'standby'},{episodeCut:false}])assert(!pass({...q,...d}))
 for(const d of [{ok:false},{frameChecks:2},{duration:2590},{overlay:true}])assert(!pass(q,{...r,...d}))
 assert(!pass(q,r,2200))
 assert(!pass(q,r,0))
 assert(!pass(q,r,2478,{...entry,title:'第18集'}))
})
