import test from 'node:test'
import assert from 'node:assert/strict'
import {singleReport} from './single-report.mjs'

test('Primary-source progress counts each starting single once and ignores extras and deferrals',()=>{
 const line=n=>({provider:String(n),url:n===8?'https://bfikuncdn.com/original/a/index.m3u8':'https://hd.kuktxu.com/old/b/index.m3u8',state:'ok'})
 const film=(id,kind='电影',area='美国')=>({id,title:'测试'+id,kind,area,year:'2018'})
 const s={catalog:{films:[film('a'),film('b','剧集'),film('c','剧集','中国大陆'),film('d')]},
  items:{a:[{key:'1',lines:[line(8)]}],b:[{key:'1',lines:[line(23)]},{key:'2',lines:[line(8)]},{key:'3',lines:[line(8)]}],
   c:[{key:'1',lines:[line(23)]}],d:[{key:'1',lines:[line(8),line(23)]}]}}
 const report=singleReport(s)
 const q=(id,key,url)=>({x:{film:{id}},ep:{key,url}})
 const a=q('a','1','x'),b=q('b','1','y'),other=q('a','1','u'),c=q('c','1','v'),d=q('d','1','w'),e=q('b','2','z')
 s.items.a[0].lines.push(line(23))
 const stats=report([a,b,c,d],[e,other],[{q:a,r:{ok:false}},{q:other,r:{ok:true}},{q:b,r:{ok:false}},
  {q:c,r:{ok:true}},{q:d,r:{ok:true}},{q:e,r:{error:'deferred'}}],new Set(['u','v','w']))
 assert.deepEqual(stats.movies,{8:{single:1,matched:1,tested:1,passed:1,added:1}})
 assert.deepEqual(stats.overseas,{8:{single:2,matched:1,tested:0,passed:0,added:0},23:{single:1,matched:1,tested:1,passed:0,added:0}})
 assert(!JSON.stringify(stats).includes('://'))
})
