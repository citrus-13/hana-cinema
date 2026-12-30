import assert from 'node:assert/strict'
import test from 'node:test'
import {partnerChecks,settlePartners} from './partner.mjs'
import {resultExisting} from './run.mjs'
import {digest} from './rules.mjs'
const now=Date.parse('2026-12-30T12:00:00Z'),hour=3600000,day=24*hour
const ok={ok:true,duration:2800,width:1920,height:1080,adSignals:0,ms:600,bitrate:0}
const hosts={8:'bfikuncdn.com',22:'hn.bfvvs.com',23:'hd.kuktxu.com',25:'play.modujx10.com',12:'svip.ryiplay22.com',1:'v.fengbao14.com',212:'mujizybf08.com'}
function sample(n=3,len=10){
 const state={catalog:{films:[]},items:{},timings:{},retry:{},misses:{}}
 for(let i=0;i<n;i++){
  const id=String(i).padStart(20,'0'),film={id,title:'第'+i+'部海外剧',year:'2025',doubanId:String(5000000+i),area:'美国',kind:'剧集',episodeCount:len}
  state.catalog.films.push(film)
  state.items[id]=Array.from({length:len},(_,j)=>{
   const lines=[['22','23','8','25','12'][i%5],['8','25','12','22','23'][i%5]].map((p,m)=>({
    provider:p,state:'ok',checkedAt:now-(m?2*hour:3*day),width:1280,height:720,
    url:'https://'+hosts[p]+'/part/'+i+'/'+j+'/index.m3u8'}))
   return {key:String(j+1),title:'第'+(j+1)+'集',lines}
  })
 }
 return state
}
const select=(s,remaining=1000000,skip=[],held=[])=>partnerChecks(s,now,remaining,skip,new Set(held))
const apply=(s,ts,rs)=>settlePartners(s,ts,rs,now,pass=>resultExisting(s,pass,{confirmed:0,down:0},now))
test('Spend only spare time, prioritize completing pairs and keep hard limits',()=>{
 const s=sample(6,130)
 const picked=select(s)
 assert.equal(picked.length,300)
 assert.equal(new Set(picked.map(t=>t.l.url)).size,300)
 assert.equal(Math.max(...Object.values(Object.groupBy(picked,t=>t.l.provider)).map(a=>a.length)),96)
 assert.equal(new Set(picked.slice(0,6).map(t=>t.film.id)).size,6)
 assert.equal(select(s,90000).length,0)
 assert.equal(select(s,95300).length,2)
 const a=sample(1,120)
 assert.equal(select(a).length,96)
 assert.equal(select(a,1e6,[],[hosts[22]]).length,0)
 const ep=Object.values(a.items)[0][0]
 ep.lines[1].checkedAt=now-2*day
 assert(!select(a).some(t=>t.ep===ep))
 assert(!select(a,1e6,[ep.lines[1].url]).some(t=>t.ep===ep))
})
test('Keep pair checks away from unique, held, regional, expired and repeated-origin routes',()=>{
 const s=sample(1,10),e=Object.values(s.items)[0]
 e[0].lines.pop()
 e[1].lines[1].provider='212';e[1].lines[1].url='https://'+hosts[212]+'/ab/1/index.m3u8'
 e[2].lines[1].provider='1';e[2].lines[1].url='https://'+hosts[1]+'/ab/1/index.m3u8'
 e[3].lines[0].checkedAt=now
 e[4].lines[0].state='bad'
 e[5].lines[0].url='https://wrong.invalid/file.m3u8'
 e[6].lines[1]={...e[6].lines[0]}
 s.probeRetry={[digest(e[7].lines[0].url)]:now+hour}
 s.misses[digest(e[8].lines[0].url)]={stamp:now-hour,count:1}
 assert.deepEqual(select(s).map(t=>t.ep.key),['10'])
})
test('Refresh only actual successes and leave failed partners unchanged until an independent recheck',()=>{
 const s=sample(1,5),ts=select(s),last=ts[4]
 s.timings[digest(last.other.url)]=8000
 const stats=apply(s,ts,[ok,{error:'timeout'},{error:'accessDenied'},{error:'deferred'},ok])
 assert.deepEqual(stats,{planned:5,checked:4,confirmed:1,both:1,deferred:1,conflicts:0})
 assert.equal(ts[0].l.checkedAt,now)
 assert.equal(ts[0].l.width,1920)
 for(const t of ts.slice(1)){
  assert.equal(t.l.state,'ok');assert.equal(t.l.checkedAt,now-3*day)
 }
 assert.deepEqual(s.misses,{})
 assert.equal(s.partnerRetry[digest(ts[2].l.url)],now+day)
 assert.deepEqual(select(s).map(t=>t.ep.key),['4'])
 assert.throws(()=>apply(s,ts,[ok]))
})
test('Do not report two stale editions with incompatible runtimes as reconfirmed',()=>{
 const s=sample(1,2)
 for(const ep of Object.values(s.items)[0])ep.lines[1].checkedAt=now-2*day
 const ts=select(s)
 assert.equal(ts.length,4)
 assert.equal(select(s,94000).length,0)
 const stats=apply(s,ts,[ok,{...ok,duration:7420},ok,{...ok,duration:2815}])
 assert.equal(stats.confirmed,2)
 assert.equal(stats.conflicts,1)
 assert.equal(stats.both,1)
 assert.equal(Object.keys(s.partnerRetry).length,2)
 assert.equal(select(s).length,0)
})

test('A metadata anomaly triggers only a positive playback check of that same known public line',async()=>{
 const {transportChecks}=await import('./partner.mjs')
 const s=sample(1,2),ep=Object.values(s.items)[0][0],l=ep.lines[1]
 const report={at:now-hour,hashes:[digest(l.url),digest('https://invalid.invalid/reference')]}
 const checks=(at=now,used=[],paused=[])=>transportChecks(s,at,used,new Set(paused),report)
 assert.equal(checks().length,1)
 assert.equal(checks(now-2*hour).length,0)
 assert.equal(checks(now+8*day).length,0)
 assert.equal(checks(now,[l.url]).length,0)
 assert.equal(checks(now,[],[hosts[l.provider]]).length,0)
 const stats=apply(s,checks(),[ok])
 assert.equal(stats.confirmed,1)
 assert.equal(stats.both,0)
 assert.equal(checks().length,0)
 assert.equal(ep.lines.length,2)
})

test('A pair already reconfirmed on non-default routes does not use a refresh slot',()=>{
 const s=sample(1,2),e=Object.values(s.items)[0][0]
 e.lines.push({...e.lines[1],provider:'25',url:'https://'+hosts[25]+'/different/pair/index.m3u8'})
 assert.equal(select(s).length,1)
 assert(!select(s).some(t=>t.ep===e))
})
