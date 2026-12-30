import test from 'node:test'
import assert from 'node:assert/strict'
import {verifyFiles,verifyPublication} from './verify-publication.mjs'

const sha='a'.repeat(40)
const options={head:()=>sha,build:()=>assert.fail('unexpected build'),wait:async()=>{}}
test('Pages readback checks home, catalog and each of the 16 shards, including partial responses',async()=>{
 const load=path=>Buffer.from('expected '+path)
 const seen=new Set()
 const run=(corrupt,body)=>verifyFiles(sha,{load,request:async(url,settings)=>{
  assert.equal(settings.redirect,'error')
  assert(url.startsWith('https://citrus-13.github.io/hana-cinema/'))
  const path=new URL(url).pathname.slice('/hana-cinema/'.length)||'index.html'
  seen.add(path)
  return new Response(path===corrupt?body:load(path))
 }})
 assert.equal(await run(),true)
 assert.equal(seen.size,18)
 assert(seen.has('index.html')&&seen.has('catalog.json')&&seen.has('items/f.json'))
 for(const partial of ['expected items/f.jso','expected items/f.json2','expected items/1.json']){
  assert.equal(await run('items/f.json',partial),false)
 }
 seen.clear()
 assert.equal(await run('catalog.json','old'),false)
 assert.equal(seen.size,1)
})
test('Published contents can pass while a historical Pages build record is stale',async()=>{
 assert.equal(await verifyPublication(sha,{...options,verify:async()=>true}),18)
 let checked=0,requested=0
 assert.equal(await verifyPublication(sha,{...options,verify:async()=>++checked===6,build:()=>requested++}),18)
 assert.equal(requested,1)
})
test('Never save an unconfirmed, stale or superseded draft',async()=>{
 let checks=0
 await assert.rejects(verifyPublication(sha,{...options,head:()=>++checks===1?sha:'b'.repeat(40),verify:async()=>true}),/superseded/)
 await assert.rejects(verifyPublication(sha,{...options,head:()=>null,verify:async()=>true}),/did not match/)
 let builds=0
 await assert.rejects(verifyPublication(sha,{...options,build:()=>builds++,verify:async()=>false}),/did not match/)
 assert.equal(builds,1)
})
