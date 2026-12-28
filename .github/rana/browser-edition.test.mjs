import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {ranaEdition} from './browser-edition.mjs'
import {readBase,validate} from './state.mjs'
import {refresh} from './lite.mjs'
import {digest} from './rules.mjs'
const root=new URL('../../',import.meta.url).pathname
const id='16e121821af4baf23c78'
const {offer,position,fallback,prefer}=ranaEdition()
const chrome={userAgent:'Mozilla/5.0 (Macintosh) Chrome/145.0.0.0 Safari/537.36',userAgentData:{brands:[{brand:'Google Chrome'}]}}
const film={id,year:'2026',doubanId:'37868459',kind:'电影'}
const base=readBase(root)
const old=base.items[id]?.[0]?.lines.find(x=>digest(x.url)==='166f2059390606413017ac8652228387b548af0a58d4dc3b8fda79c5a1a6432b')
const parts=old?[{key:'1',lines:[old]}]:[]
test('Desktop camera cut is pinned, optional, and never written over the shared catalog',()=>{
 const html=readFileSync(root+'index.html','utf8')
 assert(html.includes(ranaEdition.toString()))
 assert(html.includes('ranaWebCut.offer(d,await vL(d.id,n.publishedAt),navigator)'))
 assert(refresh(html,base).includes(ranaEdition.toString()))
 validate(base,base)
 assert(!base.items[id]?.some(ep=>ep.lines.some(l=>l.provider==='cam-v11')))
 if(!old)return
 const before=structuredClone(parts),[v,b]=offer(film,parts,chrome)[0].lines
 assert.equal(digest(v.url),'4f6a009f0f40a894668ddb628c9c0949c79721d2687231c05cab449c32d61fa7')
 assert.equal(v.width,1998);assert.equal(v.height,1080)
 assert.match(v.label,/无中字.*水印/)
 assert.equal(v.adSignals,undefined)
 assert.equal(b.url,old.url)
 assert(prefer({...v,state:'unknown'},b,false))
 assert(!prefer({...v,state:'bad'},b,false))
 assert(!prefer(v,b,true))
 assert(!prefer(v,{url:'https://example.com/film'},false))
 assert(fallback(v,b)&&!fallback(b,v)&&!fallback(v,{url:b.url+'?x'}))
 assert.deepEqual(parts,before)
})
test('Unsupported clients and future releases stay on the normal catalog',()=>{
 for(const nav of [{userAgent:'Safari'},{userAgent:'Android Chrome/145 Mobile'},{userAgent:'Chrome/145 Edg/145'},{userAgent:'CriOS/146 Mobile'}, {...chrome,userAgentData:{mobile:true}}])
  assert.equal(offer(film,parts,nav),parts)
 for(const x of [{id:'different'},{year:'2025'},{doubanId:'1'},{kind:'剧集'}])
  assert.equal(offer({...film,...x},parts,chrome),parts)
 for(const ep of [undefined,[],[{key:'1',lines:[]}],[{key:'1',lines:[{...old,url:'https://example.com/new.m3u8'}]}],[{key:'1',lines:[old,{provider:'8'}]}],[{key:'2',lines:[old]}]])
  assert.equal(offer(film,ep,chrome),ep)
})
test('Switching editions compensates for the introduction without affecting other titles',()=>{
 assert.equal(position(film,0,'23','cam-v11'),0)
 assert.equal(position(film,1107,'23','cam-v11'),1175)
 assert.equal(position(film,5255,'cam-v11','23'),5187)
 assert.equal(position(film,23,'cam-v11','23'),0)
 assert.equal(position(film,5996,'cam-v11','23'),5872)
 assert.equal(position(film,120,'23','23'),120)
 assert.equal(position({id:'other'},120,'23','cam-v11'),120)
})

test('Cards show the pinned edition on supported desktops only. A feed upgrade retires the pin.',()=>{
 if(!old)return
 const {indexEdition,decorate,availability}=ranaEdition()
 const card={...film,episodeCount:1,sourceCount:1,height:1042,verified:1}
 const now=Date.now(),mobile={userAgent:'Mozilla/5.0 (iPhone) CriOS/149.0 Mobile Safari/604.1'}
 const input=structuredClone(card),before=structuredClone(parts)
 const pin=indexEdition([card],{[id]:parts})
 assert.deepEqual(pin,{id,provider:'cam-v11'})
 const row=(nav,health={},catalog={browserEdition:pin},other={})=>{
  const copy={...card,...other}
  decorate([copy],catalog,health,nav,now)
  return copy
 }
 assert.equal(row(chrome).height,1080)
 assert.equal(row(chrome).sourceCount,2)
 assert.equal(row(chrome).verified,1)
 assert.equal(row(chrome).browserTag,'V1.1 · 抢先版')
 assert.deepEqual(row(mobile),card)
 assert.deepEqual(row(chrome,{},{}),card)
 assert.equal(row(chrome,{},{banners:{[id]:[old.url]}}).height,1080)
 assert.equal(row(chrome,{},undefined,{sourceCount:3,height:2160}).height,2160)
 assert.deepEqual(row(chrome,{[id]:{[offer(film,parts,chrome)[0].lines[0].url]:{state:'bad',checkedAt:now}}}),{...card,sourceCount:2,browserTag:'V1.1 · 上次连接失败'})
 assert.equal(availability(film,parts,chrome),'')
 assert.match(availability(film,parts,mobile),/VLC.*Chrome/)
 for(const replacement of [[{...parts[0],lines:[old,{provider:'new'}]}],[{key:'1',lines:[{...old,url:'https://example.org/cut'}]}],[]]){
  assert.equal(indexEdition([card],{[id]:replacement}),undefined)
  assert.equal(availability(film,replacement,mobile),'')
 }
 assert.equal(indexEdition([{...card,doubanId:'other'}],{[id]:parts}),undefined)
 assert.deepEqual(card,input);assert.deepEqual(parts,before)
})
test('Index stays current on automatic updates without changing the source catalog or storing personal settings',()=>{
 const html=readFileSync(root+'index.html','utf8')
 const packed=h=>JSON.parse(h.match(/id="rana-library" data-date="[^"]*">([^]*?)<\/script>/)[1])
 const first=refresh(html,base)
 assert.equal(refresh(first,base),first)
 assert.deepEqual(packed(first).browserEdition,ranaEdition().indexEdition(base.catalog.films,base.items))
 assert.equal(base.catalog.browserEdition,undefined)
 if(old){
  const next=structuredClone(base)
  next.items[id][0].lines.push({...old,provider:'new',url:'https://example.org/new.m3u8'})
  assert.equal(packed(refresh(first,next)).browserEdition,undefined)
 }
})
test('iOS only offers an explicit stream for the matching release, without a callback or personal values',()=>{
 if(!old)return
 const {iosStream,availability}=ranaEdition()
 const ios={userAgent:'Mozilla/5.0 (iPhone) Safari/605.1'}
 const ipad={userAgent:'Mozilla/5.0 (Macintosh) Safari/605.1',platform:'MacIntel',maxTouchPoints:5}
 const expected=offer(film,parts,chrome)[0].lines[0].url
 for(const nav of [ios,ipad]){
  const uri=new URL(iosStream({...film,seconds:22},parts,nav))
  assert.equal(uri.protocol,'vlc-x-callback:')
  assert.equal(uri.hostname,'x-callback-url')
  assert.equal(uri.pathname,'/stream')
  assert.deepEqual([...uri.searchParams],[['url',expected]])
  assert.equal(iosStream({...film,year:'2018'},parts,nav),'')
  assert.equal(iosStream(film,[...parts,...parts],nav),'')
  assert.equal(iosStream(film,[{key:'1',lines:[{...old,url:'https://example.org/new.mkv'}]}],nav),'')
 }
 for(const nav of [chrome,{userAgent:'Macintosh Safari/605.1'},{userAgent:'Android Chrome/145 Mobile'}])
  assert.equal(iosStream(film,parts,nav),'')
 assert.match(availability(film,parts,{userAgent:'Safari'}),/1080p.*Chrome/)
 const html=readFileSync(root+'index.html','utf8')
 assert(html.includes('href:ranaVLC,rel:"noreferrer",onClick:()=>Ea.current?.pause()'))
})
test('Allow time for a cold desktop connection and show metadata readiness without fabricating a verification',()=>{
 const {metadataTimeout,presentedState}=ranaEdition()
 if(old){
  const [cut,sub]=offer(film,parts,chrome)[0].lines
  assert.equal(metadataTimeout(cut,true),18000)
  assert.equal(metadataTimeout(sub,true),9000)
  assert.equal(metadataTimeout(cut,false),30000)
  assert.equal(metadataTimeout(sub,false),30000)
 }
 const failed={state:'bad'}
 assert.equal(presentedState(failed,true,'ready'),'ready')
 assert.equal(presentedState(failed,false,'ready'),'bad')
 assert.equal(presentedState(failed,true,'error'),'bad')
 assert.equal(presentedState({state:'ok'},true,'ready'),'ok')
 assert.deepEqual(failed,{state:'bad'})
})
