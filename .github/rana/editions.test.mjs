import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {readBase,validate} from './state.mjs'
import {mediaOK,editionId,providers} from './rules.mjs'
const root=existsSync('dist/catalog.json')?'dist':existsSync('catalog.json')?'.':new URL('../../',import.meta.url).pathname
const base=readBase(root)
test('Only individually checked editions are eligible for the selected provider',()=>{
 assert(!providers.some(p=>String(p.line)==='212'))
 assert(!mediaOK('https://mujizybf08.com/new/index.m3u8','212'))
 for(const [key,episodes] of Object.entries(base.items))for(const e of episodes)for(const l of e.lines){
  if(l.provider!=='212')continue
  assert.equal(editionId(l.url),key)
  assert(mediaOK(l.url,l.provider))
  for(const s of [l.url+'?trial=1',l.url.replace('https:','http:'),l.url.replace(/\.m3u8$/, '-other.m3u8'),l.url.replace('08.com','00.com')])
   assert(!mediaOK(s,'212'))
  assert(!mediaOK(l.url,'41'))
 }
})
test('An existing selected stream cannot move to another film',()=>{
 const picked=Object.keys(base.items).find(k=>base.items[k][0]?.lines.some(l=>l.provider==='212'))
 if(!picked)return
 const l=base.items[picked][0].lines.find(v=>v.provider==='212')
 const other=Object.keys(base.items).find(k=>k!==picked&&base.items[k][0]?.lines.length)
 const changed=structuredClone(base)
 changed.items[other][0].lines.push({...l})
 assert.throws(()=>validate(changed,base),/incorrect selected edition mapping/)
})
test('A selected playlist cannot move to another episode of the same title',()=>{
 const picked=Object.keys(base.items).find(k=>base.items[k][0]?.lines.some(l=>l.provider==='212'))
 assert(picked)
 const changed=structuredClone(base)
 const line=changed.items[picked][0].lines.find(l=>l.provider==='212')
 changed.items[picked].push({key:'999',title:'第999集',lines:[line]})
 changed.catalog.films.find(f=>f.id===picked).episodeCount++
 assert.throws(()=>validate(changed,base),/incorrect selected episode mapping/)
})
test('Lite retains all episodes of a reviewed season in order and never substitutes another episode',async()=>{
 const {compact}=await import('./lite.mjs')
 const {editionEpisode}=await import('./rules.mjs')
 const snapshot=compact(base)
 for(const f of base.catalog.films){
  if(f.kind!=='剧集'||f.episodeCount<2||snapshot.uhd[f.id])continue
  const eps=base.items[f.id]
  if(!eps.every(ep=>ep.lines.some(l=>l.state==='ok'&&editionEpisode(l.url)===ep.key)))continue
  const embedded=snapshot.standby[f.id]
  assert.deepEqual(embedded.map(e=>e.key),eps.map(e=>e.key))
  assert(embedded.every(e=>e.lines.length>=1&&e.lines.length<=3&&editionEpisode(e.lines[0].url)===e.key))
  const {distinctOrigin,readyRoutes}=await import('./coverage.mjs')
  const {onHold,flagged}=await import('./rules.mjs')
  for(const [i,e] of embedded.entries()){
   const [primary,backup]=e.lines
   if(onHold(primary.url)||flagged(f,primary)){
    assert.deepEqual(e.lines.slice(1),readyRoutes(eps[i],f))
    continue
   }
   assert(e.lines.length<=2)
   const expected=eps[i].lines.find(l=>l.state==='ok'&&!onHold(l.url)&&!flagged(f,l)&&distinctOrigin(primary,l))
   assert.equal(backup?.url,expected?.url)
   if(backup)assert(eps[i].lines.some(l=>l.url===backup.url&&l.provider===backup.provider))
  }
 }
})
test('A bound episode from a regular provider cannot change episode, title or provider',async()=>{
 const {episodeBinding}=await import('./rules.mjs')
 const match=Object.entries(base.items).find(([,eps])=>eps.length>1&&eps[0].lines.some(l=>episodeBinding(l.url)))
 assert(match)
 const [id,eps]=match
 const line=eps[0].lines.find(l=>episodeBinding(l.url))
 assert.deepEqual(episodeBinding(line.url),{id,provider:line.provider,key:eps[0].key})
 for(const [target,idx,provider,pattern] of [
  [id,1,line.provider,/incorrect selected episode mapping/],
  [Object.keys(base.items).find(key=>key!==id),0,line.provider,/incorrect bound episode source/],
  [id,0,'212',/incorrect bound episode source/]
 ]){
  const modified=structuredClone(base)
  modified.items[target][idx].lines.push({...line,provider})
  assert.throws(()=>validate(modified,base),pattern)
 }
})
