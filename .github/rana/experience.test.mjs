import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext,Script} from 'node:vm'

const html = readFileSync(new URL('../../index.html',import.meta.url),'utf8')
const extract = (start,end) => {
  const a=html.indexOf(start), b=html.indexOf(end,a)
  assert(a!==-1 && b>a)
  return html.slice(a,b)
}
const api = runInNewContext(
  extract('function ranaVisits(', 'function ranaTvLabel(') +
  extract('function qu(e){let a=e.premiere', 'function Qh(') +
  '\n;({ranaContinue,ranaTimeLeft,ranaSearchText,ranaVisits,ranaSortLabel,Yh})',
  {Oo:()=>false,Object})
const row=(id, title, seconds=100, area='英国', kind='剧集')=>({
  film:{id,title,area,kind}, progress:{seconds,duration:200}
})

test('Resume takes the latest numbered season without changing raw history or merging other regions or films',()=>{
  const rows=[row('a','小镇故事 第二季'),row('b','小镇故事 第一季'),
    row('c','小镇故事 第一季',30,'美国'),row('d','小镇故事 第一季',50,'英国','电影')]
  const before=structuredClone(rows)
  assert.deepEqual(Array.from(api.ranaContinue(rows),r=>r.film.id),['a','c','d'])
  assert.deepEqual(rows,before)
})
test('Completed shows do not revive earlier seasons or displace unfinished entries from the ten cards',()=>{
  const rows=[row(0,'家庭故事 第三季',196),row(1,'家庭故事 第二季'),row(2,'新故事',0),
    ...Array.from({length:14},(_,i)=>row(3+i,'作品'+i))]
  assert.deepEqual(Array.from(api.ranaContinue(rows),r=>r.film.id),[3,4,5,6,7,8,9,10,11,12])
})
test('Remaining time hides unavailable and completed durations and rounds up partial minutes',()=>{
  for (const duration of [undefined,0,Infinity,105]) assert.equal(api.ranaTimeLeft({seconds:100,duration}),'')
  assert.equal(api.ranaTimeLeft({seconds:100,duration:161}),'剩 2 分钟')
  assert.equal(api.ranaTimeLeft({seconds:100,duration:159}),'剩不到 1 分钟')
})
test('Overseas selection retains availability, release and area checks',()=>{
  const film={kind:'剧集',area:'法国 / 英国',episodeCount:8,sourceCount:1,verified:1,premiere:'2026-03-15'}
  const accepted=changes=>api.Yh({...film,...changes},'overseas',new Date(2026,6,1))
  assert.equal(accepted({}),true)
  for(const changes of [{kind:'电影'},{area:''},{area:'其它'},{area:'中国大陆'},{area:'中国台湾 / 英国'},
    {verified:0},{failed:true},{episodeCount:0},{sourceCount:0},{premiere:'2026-12-01'}])
    assert.equal(accepted(changes),false,JSON.stringify(changes))
})
test('Search folds Latin accents and retains Chinese, Japanese and Korean text',()=>{
  for(const [a,b] of [['Été à Paris','ete a paris'],['Sœur','soeur'],['Gözler','gozler'],['ＡＢＣ 第２季','abc第2季']])
    assert.equal(api.ranaSearchText(a),api.ranaSearchText(b))
  assert.equal(api.ranaSearchText('剧集 かが 한글'),'剧集かが한글')
})
test('A fresh visit starts at zero while traversal restores the matching entry and route only',()=>{
  const browser={navigation:{currentEntry:{key:'a'}}},visit=api.ranaVisits(browser)
  const first='#/library?q=film', second=first+'&page=2'
  function go(id,from,to,y){
    browser.navigation.currentEntry={key:id}
    return visit(from,to,{top:y})?.top
  }
  assert.equal(go('b',first,second,850),undefined)
  assert.equal(go('c',second,first,98),undefined)
  assert.equal(go('b',first,second,29),98)
  assert.equal(go('a',second,first,76),850)
  assert.equal(go('b',first,'#/library?q=other',800),undefined)
})
test('History fallback preserves other state and works when navigation keys are unavailable',()=>{
  const history={state:{other:true},replaceState(state){this.state=state}}
  const visit=api.ranaVisits({history}), first=history.state
  assert.equal(first.other,true)
  history.state=null
  assert.equal(visit('#/','#/rank',{top:390}),undefined)
  history.state=first
  assert.equal(visit('#/rank','#/',{top:0}).top,390)
  const blocked=api.ranaVisits({history:{state:null,replaceState(){throw Error()}}})
  assert.equal(blocked('#/','#/new',{top:32}),undefined)
})
test('Native sort labels distinguish chart order, update order and release order',()=>{
  assert.equal(api.ranaSortLabel('',true),'原榜排名')
  assert.equal(api.ranaSortLabel('',false),'最近更新')
  assert.equal(api.ranaSortLabel('premiere',false),'首播时间')
  assert.equal(api.ranaSortLabel('relevance',false),'最相关')
})
test('Inline scripts parse and search metadata is available ahead of deferred covers',()=>{
  for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new Script(script)
  let last=0
  for(const name of ['library','catalog-ready','art','art-ready','credits','credits-ready','posters','posters-ready','details']){
    const next=html.indexOf('id="rana-'+name+'"')
    assert(next>last,name)
    last=next
  }
})
