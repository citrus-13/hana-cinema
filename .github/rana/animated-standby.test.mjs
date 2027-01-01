import test from 'node:test'
import assert from 'node:assert/strict'
import {animation} from './animated-standby.mjs'
import {newTarget} from './run.mjs'
import {expectedRuntime} from './backlog.mjs'

const now=Date.parse('2027-01-01T10:00:00Z')
const f={id:'48e520fc19c32ef806f2',title:'狮子王',area:'美国',kind:'动漫',year:'1994',actors:'演员',director:'导演',
 episodeCount:1,doubanId:'1301753'}
const entry={key:'1',title:'正片',lines:[{state:'ok',provider:'12',url:'https://cdn1.ryplay1.com/different/edition/index.m3u8'}]}
const row={externalId:'103809',subjectId:f.doubanId,kind:f.kind,title:'狮子王1994',year:f.year,area:f.area,
 episodes:[{key:'1',title:'英语',url:'https://svip11.czzyplay.com/different/movie/index.m3u8'}]}
const card={f,entry,code:row.externalId}

test('an unverified Top 250 origin cannot be used to approve the 1994 animation',()=>{
 const s={items:{[f.id]:[entry]},catalog:{films:[f],board:{top250:[{id:f.doubanId,film:{id:f.id}}]}}}
 assert.deepEqual(animation.needed(s,now),[])
 for(const list of [[],[row],[row,row],[{...row,year:'2019'}],[{...row,episodes:[]}]]){
  assert.deepEqual(animation.choices([card],list,now,new Set()),[])
 }
})
test('extended screen checks are required and the remake is outside both approved runtimes',()=>{
 const x={id:f.doubanId,tv:false,year:'1994'}
 const base={num:251,ep:row.episodes[0],x}
 assert.equal(newTarget(base).samples,3)
 assert.equal(newTarget({...base,animatedStandby:true}).samples,8)
 assert(expectedRuntime(x,5313,'1'))
 assert(expectedRuntime(x,5640,'1'))
 for(const duration of [80,4380,7080,7217,Infinity,NaN])assert(!expectedRuntime(x,duration,'1'))
 assert(!expectedRuntime({...x,year:'2019'},5313,'1'))
})
