import test from 'node:test'
import assert from 'node:assert/strict'
import {validate} from './state.mjs'
import {applySelection} from './apply-selection.mjs'
function fixture(){
 const films=Array.from({length:250},(_,i)=>({id:(i+1).toString(16).padStart(20,'0'),doubanId:String(1000000+i),title:'Title '+i,year:'2026',kind:'电影',verified:1,episodeCount:1}))
 const rows=n=>films.slice(0,n).map((f,i)=>({id:f.doubanId,title:f.title,rank:i+1,film:{id:f.id}}))
 return {catalog:{films,board:{movie:rows(50),tv:rows(50),top250:rows(250),fresh:rows(50),showing:rows(1)}},items:Object.fromEntries(films.map(f=>[f.id,[{key:'1',lines:[{url:'https://bfikuncdn.com/demo/feature.m3u8',provider:'8',state:'ok',width:1920,height:1080}]}]]))}
}
test('publication validates migration from twenty TV ranks to fifty and rejects old-sized releases',()=>{
 const state=fixture(),base=structuredClone(state)
 base.catalog.board.tv=base.catalog.board.tv.slice(0,20)
 assert.equal(validate(state,base),true)
 state.catalog.board.tv=state.catalog.board.tv.slice(0,20)
 assert.throws(()=>validate(state,base))
})
test('selection preserves fifty original ranks including hidden slots',()=>{
 const state=fixture()
 state.catalog.board.tv[21].rate='4.9'
 applySelection(state)
 assert.equal(state.catalog.board.tv.length,50)
 assert.deepEqual(state.catalog.board.tv.map(x=>x.rank),Array.from({length:50},(_,i)=>i+1))
 assert.deepEqual(state.catalog.board.tv[21],{id:'1000021',rank:22,title:'[未收录]',year:'',cover:'',rate:''})
})
