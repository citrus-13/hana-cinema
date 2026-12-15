import test from 'node:test'
import assert from 'node:assert/strict'
import {upgradeGoal,quietHD,firstPlayable} from './rules.mjs'
import {regular} from './run.mjs'
const f={id:'a',kind:'剧集',verified:1,title:'test'}
const line={provider:'23',url:'https://hd.kuktxu.com/play/a/index.m3u8',state:'ok',height:1080,width:1920,adSignals:0}
const hd={key:'1',lines:[line]},low={key:'2',lines:[{...line,height:720}]}
test('Start episode, series completion and UHD are separate goals',()=>{
 assert.equal(upgradeGoal(f,[low,hd]),'primary')
 assert.equal(upgradeGoal(f,[hd,low]),'episodes')
 assert.equal(upgradeGoal(f,[hd]),'uhd')
 assert.equal(upgradeGoal(f,[{lines:[{...line,width:3840,height:2160}]}]),'')
 assert.equal(firstPlayable({...f,kind:'综艺'},[hd,low]),low)
 assert.equal(quietHD(f,{...line,adSignals:1}),false)
 assert.equal(quietHD({...f,id:'0a2eee30df694b300515'},{...line,url:'https://hd.kuktxu.com/play/QbYXxpaz/index.m3u8'}),false)
})
test('Review unknown first-episode alternatives even after another source passed',()=>{
 const alt={...line,url:'https://hd.kuktxu.com/play/b/index.m3u8',state:'unknown'}
 const s={catalog:{films:[f]},items:{a:[{...low,lines:[...low.lines,alt]},hd]},misses:{}}
 const tested=regular(s,{},Date.now())
 assert.equal(tested.filter(e=>e.l===alt).length,1)
 assert.equal(regular(s,{dry:true},Date.now()).some(e=>e.l===alt),false)
})
