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
