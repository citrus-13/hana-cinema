import assert from 'node:assert/strict'
import test from 'node:test'
import {regular,resultExisting} from './run.mjs'
import {reviewedFile,mediaOK,allowedHosts} from './rules.mjs'
import {compact,refresh} from './lite.mjs'
const mp4='https://images-assets.nasa.gov/video/Planetary%20Defenders%20Full%20Documentary/Planetary%20Defenders%20Full%20Documentary~orig.mp4'
const file=(url,provider,width,height)=>({url,provider,width,height,checkedAt:1,state:'ok',ms:9,adSignals:0})
const now=1712600000000
function setup(){
 const main=file(mp4,'nasa',3840,2160),alt=file(mp4.replace('~orig','~large'),'nasa-hd',1920,1080)
 const id=reviewedFile(mp4).id,ep={key:'1',title:'正片',lines:[main,alt]},film={id,title:'A',kind:'纪录片',credit:'NASA'}
 const state={catalog:{films:[film],uhd:{[id]:{}},publishedAt:now},items:{[id]:[ep]},timings:{},misses:{},retry:{}}
 return {main,alt,ep,film,state,id}
}
const result=(l,duration=4502.7)=>({ok:true,width:l.width,height:l.height,duration,ms:20,adSignals:0})
test('Pinned originals and standbys are checked together. Unknown URLs cannot opt into the exception',()=>{
 const {ep,film,state,main,alt}=setup()
 ep.lines.push({...main,url:mp4+'?token=bad'})
 assert.deepEqual(regular(state,{},now).map(x=>x.l),[main,alt])
 assert(allowedHosts.includes(new URL(mp4).hostname)&&mediaOK(mp4,'nasa'))
 assert.equal(regular(state,{},120000).length,0)
 film.id='invalid';state.items.invalid=[ep]
 assert.equal(regular(state,{dry:true},now).length,0)
})
test('Reject a substituted teaser, retain on one failure, promote the standby and recover the original on later success',()=>{
 const {main,alt,ep,film,state}=setup()
 const broken={film,ep,l:main,r:result(main,80)},good={film,ep,l:alt,r:result(alt)}
 const metrics={confirmed:0,down:0}
 resultExisting(state,[broken,good],metrics,now)
 assert.equal(main.state,'ok')
 resultExisting(state,[broken,good],metrics,now+3600000)
 assert.equal(main.state,'ok')
 resultExisting(state,[{...broken,r:{ok:false}},good],metrics,now+86400000)
 assert.equal(ep.lines[0],alt);assert.equal(main.state,'bad')
 assert.equal(regular(state,{},now+2*86400000).length,2)
 resultExisting(state,[{...broken,r:result(main)},good],metrics,now+2*86400000)
 assert.equal(ep.lines[0],main);assert.equal(main.state,'ok')
 assert.equal(metrics.down,1)
})
test('Lite includes public working lines only, rejects malformed templates and escapes embedded data',()=>{
 const {id,main,state,film}=setup()
 main.state='bad';film.title='</script><script>void 0</script>'
 const data=compact(state)
 assert.equal(data.standby[id][0].lines.length,1)
 const html='<script type="application/json" id="rana-library" data-date="abc">{}</script>'
 const out=refresh(html,state)
 assert(!out.includes(film.title))
 assert.equal(refresh(out,state),out)
 assert.throws(()=>refresh(html+html,state))
 assert.throws(()=>refresh('no data',state))
})
test('Progressive refresh preserves descriptions, checked lines and feature data without executable markup',()=>{
 const {id,film,state}=setup()
 Object.assign(film,{title:'星际穿越',verified:1,description:'</script><script>void 0</script>'})
 const feature='<script type="application/json" id="rana-feature">[]</script>'
 const library='<script type="application/json" id="rana-library" data-date="abc">{}</script>'
 const details='<script type="application/json" id="rana-details">{}</script>'
 const out=refresh(feature+library+details,state)
 assert.equal(refresh(out,state),out)
 assert.throws(()=>refresh(feature+library,state))
 assert.throws(()=>refresh(feature+library+details+details,state))
 assert(!out.includes(film.description))
 const [picks,data,extra]=Array.from(out.matchAll(/<script [^>]+>(.*?)<\/script>/g),m=>JSON.parse(m[1]))
 assert.equal(picks[0].id,id)
 assert.equal(data.films[0].description,'')
 assert.equal(data.standby,undefined)
 data.films[0].description=extra.descriptions[id]
 assert.deepEqual({...data,standby:extra.standby},compact(state))
})
