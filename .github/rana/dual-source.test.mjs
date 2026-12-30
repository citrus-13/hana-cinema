import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {distinctOrigin,readyRoutes,backupWindow,routeStats,pick} from './coverage.mjs'
import {pairRechecks,regular,resultExisting} from './run.mjs'
import {lookup} from './discovery.mjs'
import {charts,digest} from './rules.mjs'
import {searchCursors} from './state.mjs'
const now=Date.parse('2026-12-30T12:00Z')
const main={provider:'23',url:'https://hd.kuktxu.com/play/a/index.m3u8',state:'ok',height:1080,width:1920,adSignals:0}
const other={...main,provider:'22',url:'https://hn.bfvvs.com/play/b/index.m3u8'}
const ep=(key,...lines)=>({key,title:'第'+key+'集',lines})
const film={title:'山间故事 第二季',kind:'剧集',year:'2025',area:'美国',id:'f',doubanId:'7654321',episodeCount:2,verified:1}
function state(){
 return {catalog:{board:Object.fromEntries(charts.map(t=>[t,[]])),films:[film]},items:{f:[ep('1',main),ep('2',main,other)]},misses:{},timings:{},retry:{}}
}
test('Distinct standby requires two sources and hosts for the same part; failed and unverified rows do not count',()=>{
 assert(distinctOrigin(main,other))
 for(const copy of [{...other,url:main.url},{...other,provider:main.provider},{...other,url:main.url+'?copy'},{...other,state:'bad'},{...other,state:'unknown'}])
  assert.deepEqual(readyRoutes(ep('1',main,copy)),[main])
 const s=state()
 assert.deepEqual(routeStats(s),{titles:1,fullyCovered:0,single:1,none:0,dual:1})
 s.items.f[0].lines.push(other)
 assert.equal(routeStats(s).fullyCovered,1)
})
test('Coverage rotation includes already-HD movies and seasons, skips complete ones and retains cursor on metadata refresh',()=>{
 const s=state()
 for(let n=0;n<11;n++){
  const f={...film,id:'film'+n,doubanId:String(8100000+n),kind:'电影',title:'电影'+n,episodeCount:1}
  s.catalog.films.push(f)
  s.items[f.id]=[ep('1',main)]
 }
 const next=()=>backupWindow(s,lookup(s.catalog).byId,now,false).map(x=>x.id)
 const first=next()
 assert(first.includes(film.doubanId))
 assert.equal(first.length,4)
 assert(searchCursors(s).spareMovieAfter)
 s.items.f[0].lines.push(other)
 assert(next().every(id=>!first.includes(id)))
})
test('A queue saturated with missing releases leaves room for actual backup candidates',()=>{
 const s=state(),q=(id,num,line)=>({x:{id,tv:true},num,ep:{key:'1',url:line.url},row:film})
 const many=Array.from({length:24},(_,i)=>q('m'+i,23,main))
 const spare=q(film.doubanId,22,other)
 const same=q(film.doubanId,23,{...main,url:main.url+'2'})
 const selected=pick([...many,same,spare],12,s)
 assert(selected.includes(spare))
 assert(!selected.includes(same))
 assert.equal(selected.length,12)
 assert.equal(new Set(selected).size,12)
})
test('A prior failure can only return after cooldown, successful playback, matching duration and clean frame checks',()=>{
 for(const [age,duration,overlay,expected] of [[1,2400,false,false],[8,700,false,false],[8,2400,true,false],[8,2400,false,true]]){
  const s=state(),l={...other,state:'bad',checkedAt:now-age*86400000}
  s.catalog.films=[{...film}]
  s.items.f[0].lines.push(l)
  s.timings[digest(main.url)]=2400
  const tested=regular(s,{fill:true},now).filter(t=>t.backup)
  assert.equal(tested.length,age===1?0:1)
  if(tested.length){
   const r={ok:true,ms:600,adSignals:0,width:1920,height:1080,frameChecks:2,duration,overlay}
   resultExisting(s,[{...tested[0],r}],{confirmed:0,down:0},now)
  }
  assert.equal(l.state==='ok',expected)
 }
})
const source=readFileSync(new URL('../../index.html',import.meta.url),'utf8')
const start=source.indexOf('const ranaDelayedIndex ='),end=source.indexOf('function Ek({',start)
assert(start>0&&end>start)
const player=runInNewContext(source.slice(start,end)+';({ranaJoinParts,ranaStandbys,ranaChooseBackup})',{
 URL,ranaWebCut:{fallback:()=>false},ft:l=>l.provider,Jt:(l,h)=>({...l,...h[l.provider]})
})
test('Late indexes preserve the active source and cannot attach the wrong episode, title or duplicate URL',()=>{
 const one=ep('1',main)
 const two=ep('2',other)
 const parts=player.ranaJoinParts([one],[two,ep('1',main,other,{...main,provider:'8'},{...other,state:'bad',url:'bad'})])
 assert.deepEqual(Array.from(parts[0].lines),[main,other])
 assert.equal(one.lines.length,1)
 assert.equal(player.ranaJoinParts([one],[{...two,key:'1'}])[0],one)
})
test('Auto switch ignores duplicate/attempted URLs, failed, banner and locally blocked lines',()=>{
 const duplicate={...main,provider:'7'}
 const pool=[main,duplicate,other,{...other,provider:'3',url:'old',state:'bad'},
  {...other,provider:'9',url:'marked'},{...other,provider:'8',url:'banner',ad:'confirmed'}]
 const choices=attempts=>player.ranaStandbys(pool,main,{},new Set(attempts),new Set(['9']))
 assert.deepEqual(Array.from(choices([])),[other])
 assert.equal(choices(['42\n'+other.url]).length,0)
})
test('An expired but retryable route is a last resort and is not reported as freshly verified',()=>{
 const pending={...other,state:'unknown'},known={...main,url:main.url+'/mirror'}
 const choices=player.ranaStandbys([main,pending],main,{},new Set(),new Set())
 assert.equal(player.ranaChooseBackup(choices,main,{}),pending)
 assert.equal(pending.state,'unknown')
 assert.equal(player.ranaChooseBackup([pending,known],main,{}),known)
 assert.equal(player.ranaChooseBackup([known,other],main,{}),other)
})

test('Stale standby stays retryable behind a fresh check and ahead of an untested alias',()=>{
 const stale={...other,state:'unknown',ranaPriorPass:true}
 const never={...other,provider:'7',state:'unknown',url:'https://new.example/1'}
 const fresh={...other,provider:'8',url:'https://fresh.example/1'}
 assert.equal(player.ranaChooseBackup([never,stale],main,{}),stale)
 assert.equal(player.ranaChooseBackup([stale,fresh],main,{}),fresh)
 assert.equal(stale.state,'unknown')
 assert(!player.ranaStandbys([stale],main,{'22':{state:'bad'}},new Set(),new Set()).length)
 assert(source.includes('w.ranaPriorPass=w.state==="ok"'))
 assert(source.includes('N.ranaPriorPass?"待复测"'))
})
test('Paired rechecks share the prior budget without pairing across episodes or double scheduling',()=>{
 const rows=Array.from({length:6},(_,i)=>ep(String(i+1),main,other))
 const tasks=rows.map(e=>({ep:e,film,l:other}))
 const selected=rows.slice(4).map(e=>({ep:e,film,l:main}))
 assert.deepEqual(pairRechecks(selected,tasks,4),[tasks[4],tasks[5],tasks[0],tasks[1]])
 assert.deepEqual(pairRechecks(selected,tasks,2),[tasks[4],tasks[0]])
 assert.deepEqual(pairRechecks([],tasks,3),tasks.slice(0,3))
 assert.deepEqual(pairRechecks(selected,tasks,0),[])
 assert.deepEqual(pairRechecks(selected,tasks,1),[tasks[0]])
})
