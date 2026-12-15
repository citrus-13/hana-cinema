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
import {mediaOK,bunnyFallback,openFilms,sampled,orderLines} from './rules.mjs'
test('The open 4K movie and fallback are pinned to the reviewed URLs',()=>{
 const src=[...openFilms].find(([,id])=>id==='6b433fbf2493732e4c84')[0]
 assert(mediaOK(src,'commons')&&mediaOK(bunnyFallback,'0'))
 assert(!mediaOK(src+'?x=1','commons')&&!mediaOK(bunnyFallback+'?x=1','0'))
 assert(sampled({url:src})&&!sampled({url:src+'?x=1'}))
 const full={...line,url:src,width:4000,height:2250}
 const scope={...line,width:3840,height:1608}
 assert.equal(orderLines([line,scope,full])[0],full)
 assert.equal(quietHD(f,scope),true)
 assert.equal(upgradeGoal(f,[{lines:[scope]}]),'uhd')
 assert.equal(quietHD(f,full),true)
})
