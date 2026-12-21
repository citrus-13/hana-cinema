import https from 'node:https'
import {publicLookup,secureJSON} from './charts.mjs'
import {norm,poster,premiereDate,safeLabel} from './rules.mjs'
import {excluded} from './selection.mjs'
import {paidRelease} from './coverage.mjs'

const pages={
 fr:'https://www.allocine.fr/film/agenda/',
 streamFR:'https://www.justwatch.com/fr/nouveau',
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const valid=id=>/^[1-9]\d{4,9}$/.test(id)
const clean=v=>typeof v==='string'&&!/[<>]|https?:|www\.|微信|付费|成人片|情色|里番|演唱会/i.test(v)?safeLabel(v,90):''
const names=xs=>[...new Set(xs.map(clean).filter(v=>v&&norm(v).length>1))].slice(0,16)
const day=86400000
// Metadata only, fixed destinations. Never follow links from third-party pages.
function readPage(key,params){
 const wiki=key==='wiki'
 const url=wiki?'https://www.wikidata.org/w/api.php?'+new URLSearchParams({...params,format:'json'}):pages[key]
 return new Promise((resolve,reject)=>{
  const req=https.get(url,{family:4,lookup:publicLookup,headers:{'Accept-Encoding':'identity','User-Agent':'RanaCinema/1.0 (https://github.com/citrus-13/hana-cinema)'}},res=>{
   if(res.statusCode!==200||!(wiki?/application\/json/:/text\/html/).test(res.headers['content-type']||'')){res.destroy();reject(Error('metadata unavailable'));return}
   const chunks=[];let size=0
   res.on('data',b=>{if((size+=b.length)>4500000)res.destroy(Error('oversize'));else chunks.push(b)})
   res.on('error',reject)
   res.on('end',()=>{try{const text=Buffer.concat(chunks).toString();resolve(wiki?JSON.parse(text):text)}catch(e){reject(e)}})
  })
  const timer=setTimeout(()=>req.destroy(Error('timeout')),8000)
  req.on('close',()=>clearTimeout(timer));req.on('error',reject)
 })
}
export function localTitles(key,s){
 const stream=key.startsWith('stream')
 const re=stream?/<a href="\/fr\/film\/[^"]{1,200}"[^>]*>[\s\S]{0,3500}?alt="([^"]{1,150})"/g:
 /<a class="meta-title-link" href="\/film\/fichefilm_gen_cfilm=[^"]{1,60}">([^<]{1,150})<\/a>/g
 return [...s.matchAll(re)].slice(0,100).map(m=>norm(m[1].replace(/&#039;|&apos;/g,"'").replaceAll('&amp;','&'))).filter(t=>t.length>=4)
}
export function coming(rows,now){
 const found=new Map(),year=new Date(now+28800000).getUTCFullYear()
 for(const x of rows){
  if(x.type!=='movie'||!valid(x.id)||!clean(x.title)||excluded(x)||paidRelease(x)||!/^\d{4}$/.test(x.year)||!/^\d\d\.\d\d$/.test(x.release_date))continue
  const date=[year,year+1].map(y=>premiereDate(y+'-'+x.release_date.replace('.','-'))).find(d=>Date.parse(d)>now+28800000&&Date.parse(d)<now+120*day)
  if(!date)continue
  const rate=Number(x.rating?.value)
  if(rate&&rate<5)continue
  found.set(String(x.id),{id:String(x.id),title:clean(x.title),year:String(x.year),date,cover:poster(x.cover?.url),rate:rate>0&&rate<=10?rate.toFixed(1):''})
 }
 return [...found.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(0,60)
}
export function details(x,doc,now){
 if(String(doc.id)!==x.id||String(doc.year)!==x.year||norm(doc.title)!==norm(x.title)||doc.is_tv)return null
 const dates=(doc.pubdate||[]).filter(s=>typeof s==='string'&&premiereDate(s.slice(0,10)))
 const date=(dates.find(s=>s.includes('中国大陆'))||dates[0]||'').slice(0,10)
 const digital=dates.find(s=>/网络|流媒体|线上|網絡|streaming|digital/i.test(s))?.slice(0,10)||''
 const minutes=parseInt(doc.durations?.[0])
 const rating=Number(doc.rating?.value)
 return {checked:now,date,digital,aliases:names([doc.original_title,...(doc.aka||[]).map(t=>t.replace(/[（(](?:台|港|中国大陆)[)）]$/,''))]),
  languages:(doc.languages||[]).slice(0,1).filter(t=>['法语','西班牙语'].includes(t)),minutes:minutes>0&&minutes<480?minutes:0,
  rate:rating>0&&rating<=10?rating.toFixed(1):''}
}
export function crosswalk(rows,entities){
 const results={},dupes=new Set()
 for(const entity of Object.values(entities)){
  const values=p=>(entity.claims?.[p]||[]).filter(v=>v.rank!=='deprecated').map(v=>v.mainsnak?.datavalue?.value)
  const ids=[...new Set(values('P4529'))]
  if(ids.length!==1||!rows.includes(ids[0]))continue
  const id=ids[0]
  if(results[id]){dupes.add(id);continue}
  const out=results[id]={translations:names(Object.values(entity.labels||{}).map(v=>v.value))}
  for(const [key,p] of Object.entries({imdb:'P345',tmdb:'P4947',allocine:'P1265'})){
   const ids=values(p)
   if(ids.length===1&&(key==='imdb'?/^tt\d{7,10}$/:/^\d{1,12}$/).test(ids[0]))out[key]=ids[0]
  }
 }
 for(const id of dupes)delete results[id]
 return results
}
export async function international(ids,read=readPage){
 const result={}
 for(let i=0;i<ids.length;i+=12){
  const batch=ids.slice(i,i+12).filter(valid)
  if(!batch.length)continue
  const srsearch='haswbstatement:'+batch.map(id=>'P4529='+id).join('|')
  const s=await read('wiki',{action:'query',list:'search',srsearch,srprop:'',srlimit:20})
  const q=s.query.search.map(x=>x.title).filter(v=>/^Q\d+$/.test(v))
  for(let n=0;n<q.length;n+=4){
   await sleep(450)
   const response=await read('wiki',{action:'wbgetentities',ids:q.slice(n,n+4).join('|'),languages:'en|fr|es|zh-hk|zh-tw',props:'labels|claims'})
   Object.assign(result,crosswalk(batch,response.entities))
  }
  await sleep(500)
 }
 return result
}
export async function market(read=readPage){
 const out={}
 await Promise.all(Object.keys(pages).map(async k=>{
  try{const titles=localTitles(k,await read(k));if(titles.length)out[k]=titles}catch{}
 }))
 return out
}
export async function upcoming(now,get=secureJSON){
 const json=await get('https://m.douban.com/rexxar/api/v2/subject_collection/movie_soon/items?start=0&count=50','https://m.douban.com/movie/')
 return coming(json.subject_collection_items,now)
}
export async function detail(x,now){
 const doc=await secureJSON('https://m.douban.com/rexxar/api/v2/movie/'+x.id,'https://m.douban.com/movie/subject/'+x.id+'/')
 return details(x,doc,now)
}
