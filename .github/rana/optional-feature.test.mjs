import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {checkOptional,reviewedOption,usableOptional} from './optional-feature.mjs'
import {optionalFeature,quietHD,orderLines,suspectedBanner} from './rules.mjs'
import {readBase,quietSelection} from './state.mjs'
import {compact} from './lite.mjs'
const root=new URL('../..',import.meta.url)
const html=readFileSync(new URL('index.html',root),'utf8')
const result={ok:false,error:'overlay',width:1920,height:1080,duration:8977,ms:2820,frameChecks:8,overlay:true,adSignals:0}
const id='8f6fa4c7c871481ea2c3'
test('the requested 149-minute cut must pass playback and eight samples with no other error',()=>{
 assert(usableOptional(result))
 assert(usableOptional({...result,ok:true,overlay:false,error:undefined}))
 for(const delta of [{ok:true},{error:'accessDenied'},{error:'hlsError'},{error:'screenUnavailable'},{error:'timeout'},
   {error:'rateLimited'},{width:1280},{height:728},{overlay:false},{adSignals:1},{ms:NaN},{duration:8982},
   {duration:8536},{duration:8972},{frameChecks:7},{frameChecks:undefined}])
  assert(!usableOptional({...result,...delta}))
})
test('unrelated title, incorrect directory metadata and unbound labels never approve a playlist',async()=>{
 const s={catalog:{films:[]},items:{}}
 const line={url:'https://example.org/unreviewed.m3u8',provider:'23',label:'149分钟版 · 疑似画面广告 · 测试',
  state:'ok',width:1920,height:1080,adSignals:0}
 assert(!optionalFeature(line))
 assert(suspectedBanner(line))
 assert(!quietHD({id},line))
 assert.equal(await checkOptional(s,Date.now(),assert.fail,{},assert.fail),undefined)
 const state=readBase(process.cwd())
 const row={title:'复仇者联盟5',episodes:[{key:'1',title:'正片',url:line.url}],externalId:'166881',subjectId:'36011202'}
 for(const n of [22,23,25])for(const rows of [[],[row],[row,row]])assert(!reviewedOption(state,n,rows,Date.now()))
})
test('manual cut stays visible but cannot win the automatic selector or standby pool',()=>{
 const cut={label:'149分钟版 · 疑似画面广告 · 金鹰资源',url:'https://example.org/149',provider:'23',state:'ok'}
 const main={...cut,label:'金鹰资源 · 142分钟版 · 疑似画面广告',url:'https://example.org/142',state:'unknown'}
 const other={...main,provider:'22',url:'https://example.org/other'}
 const a=html.indexOf('function ranaManualChoice('),b=html.indexOf('function ranaChooseBackup(',a)
 assert(a>0&&b>a)
 const player=runInNewContext(html.slice(a,b)+';({ranaManualChoice,ranaStandbys})',{ft:l=>l.label,Jt:l=>l})
 assert(player.ranaManualChoice(cut))
 assert(!player.ranaManualChoice(main))
 assert(!player.ranaManualChoice({...cut,provider:'8'}))
 const lines=[main,other,cut]
 const spares=player.ranaStandbys(lines,main,{},new Set(),new Set())
 assert.equal(spares.length,1)
 assert.equal(spares[0],other)
 assert(html.includes('!N.has(Ye(q))&&!ranaManualChoice(q)'))
 assert(html.includes('g2=(ge?.lines||[]).slice().sort('))
 assert(html.includes('onClick:()=>Ao(x,q&&R==="error")'))
})
test('public registration preserves two different original routes and keeps advertisements out of the quiet list',()=>{
 const s=readBase(process.cwd())
 const lines=s.items[id][0].lines
 const manual=lines.filter(optionalFeature)
 if(!manual.length)return
 const live=lines.filter(t=>t.state==='ok')
 assert(s.items[id][0].lines.filter(l=>l.label.includes('142分钟版')).length>=2)
 if(!manual.some(l=>l.state==='ok')||!live.some(l=>!optionalFeature(l)))return
 assert(!optionalFeature(orderLines(live)[0]))
 if(live.length===3&&live.every(suspectedBanner)){
  const published=compact(s).standby[id][0].lines
  assert.equal(published.length,3)
  assert(optionalFeature(published.at(-1)))
  assert(!quietSelection(s).includes(id))
  assert(!quietSelection(s,true).includes(id))
 }
})
