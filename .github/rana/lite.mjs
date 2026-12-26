import {readFileSync,writeFileSync,renameSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readBase,validate} from './state.mjs'
import {flagged,onHold,editionEpisode} from './rules.mjs'
import assert from 'node:assert/strict'

// Regenerate just the inert public data element and keep all executable assets unchanged.
export function compact({catalog,items}){
 const standby={}
 for(const f of catalog.films){
  const uhd=!!catalog.uhd?.[f.id]
  // Keep the entire checked season usable if an episode shard times out.
  const season=f.kind==='剧集'&&f.episodeCount>1&&items[f.id].every(e=>
   e.lines.some(l=>l.state==='ok'&&editionEpisode(l.url)===e.key&&!flagged(f,l)&&!onHold(l.url)))
  if(!season&&!uhd&&f.episodeCount!==1)continue
  const eps=items[f.id].map(e=>{
   const live=e.lines.filter(l=>l.state==='ok'&&!flagged(f,l)&&!onHold(l.url))
   if(season&&!uhd)return {...e,lines:live.filter(l=>editionEpisode(l.url)===e.key).slice(0,1)}
   if(uhd||live.length<2)return {...e,lines:live}
   // Preserve the inspected default. Prefer independent hosts for the two spare slots.
   const selected=[live[0]],hosts=new Set([new URL(live[0].url).hostname])
   for(const l of live.slice(1).sort((a,b)=>Number(b.adSignals===0)-Number(a.adSignals===0))){
    const host=new URL(l.url).hostname
    if(!hosts.has(host)){selected.push(l);hosts.add(host)}
    if(selected.length===3)break
   }
   for(const l of live)if(selected.length<3&&!selected.includes(l))selected.push(l)
   return {...e,lines:selected}
  })
  if(eps.length&&eps.every(e=>e.lines.length))standby[f.id]=eps
 }
 return {...catalog,standby}
}
// Separate strings that are only needed for person / alias search and details.
// Column order follows the release, never a sorted or filtered view of the films.
export function splitCatalog(payload){
 const columns={},credits={publishedAt:payload.publishedAt}
 const names=new Set(payload.films.flatMap(f=>Object.keys(f)))
 for(const name of names){
  if(['id','title','kind','year'].includes(name))continue
  assert(!['__proto__','prototype','constructor','publishedAt'].includes(name))
  const target=['director','actors','alias'].includes(name)?credits:columns
  target[name]=payload.films.map(f=>{
   assert.notEqual(f[name],null,'unexpected null in public metadata')
   return f[name]??null
  })
 }
 const films=payload.films.map(({id,title,kind,year})=>({id,title,kind,year}))
 return {library:{...payload,films,columns},credits}
}
// These numbers are positions within this HTML document only. The canonical
// catalog, episode files, deep links and local viewing history keep stable IDs.
export function packReferences(library,extras){
 const positions=new Map(library.films.map((f,i)=>[f.id,i]))
 assert.equal(positions.size,library.films.length,'ambiguous catalog order')
 const ref=id=>positions.get(id)??id
 const packMap=obj=>Object.entries(obj).map(([k,v])=>[ref(k),v])
 const result={...library,refs:1}
 for(const key of ['quiet1080','quietWide','screened1080'])if(result[key])result[key]=result[key].map(ref)
 for(const key of ['banners','inspectedFilms','uhd'])if(result[key])result[key]=packMap(result[key])
 if(library.cinema){
  const c=result.cinema={...library.cinema}
  if(c.play)c.play=c.play.map(ref)
  for(const key of ['first','retry','up'])if(c[key])c[key]=packMap(c[key])
 }
 if(library.board){
  const board=result.board={...library.board}
  for(const [key,rows] of Object.entries(board))if(Array.isArray(rows)){
   board[key]=rows.map(x=>x.film?.id?{...x,film:{id:ref(x.film.id)}}:x)
  }
 }
 return {library:result,details:{refs:1,publishedAt:library.publishedAt,
  descriptions:packMap(extras.descriptions),standby:packMap(extras.standby)}}
}
export function refresh(html,state){
 const token=/<script type="application\/json" id="rana-library" data-date="[^"]*">([^]*?)<\/script>/g
 assert.equal([...html.matchAll(token)].length,1,'unexpected catalog entry')
 const date=new Intl.DateTimeFormat('zh-CN',{timeZone:'Europe/Paris',month:'numeric',day:'numeric'}).format(state.catalog.publishedAt)
 const encode=value=>JSON.stringify(value).replaceAll('<','\\u003c')
 let payload=compact(state)
 // Progressive releases put the six featured titles before the app and slow-path data last.
 // Older templates still receive the complete original payload in one element.
 const feature=/<script type="application\/json" id="rana-feature">[^]*?<\/script>/g
 const details=/<script type="application\/json" id="rana-details">[^]*?<\/script>/g
 const search=/<script type="application\/json" id="rana-credits">[^]*?<\/script>/g
 const nc=[...html.matchAll(search)].length
 const nf=[...html.matchAll(feature)].length,nd=[...html.matchAll(details)].length
 if(nf||nd||nc){
  assert.equal(nf,1,'unexpected feature entry')
  assert.equal(nd,1,'unexpected details entry')
  const picks=['星际穿越','蓝色星球 第二季','请回答1988','盗梦空间','春日','流浪地球2']
   .map(title=>payload.films.find(f=>f.title===title&&f.verified&&!f.failed)).filter(Boolean)
   .map(f=>({...f,description:'',uhd:payload.uhd?.[f.id]}))
  const descriptions={}
  payload.films=payload.films.map(f=>{
   if(!f.description||f.description.includes('短剧'))return f
   descriptions[f.id]=f.description
   return {...f,description:''}
  })
  let extras={descriptions,standby:payload.standby}
  html=html.replace(feature,()=>'<script type="application/json" id="rana-feature">'+encode(picks)+'</script>')
  delete payload.standby
  if(nc){
   assert.equal(nc,1,'unexpected credits entry')
   const {library,credits}=splitCatalog(payload)
   payload=library
   if(html.includes('id="rana-catalog-ready" data-rana-refs="1"')){
    const packed=packReferences(library,extras)
    payload=packed.library
    extras=packed.details
   }
   html=html.replace(search,()=>'<script type="application/json" id="rana-credits">'+encode(credits)+'</script>')
  }
  html=html.replace(details,()=>'<script type="application/json" id="rana-details">'+encode(extras)+'</script>')
 }
 const json=encode(payload)
 return html.replace(token,()=>'<script type="application/json" id="rana-library" data-date="'+date+'">'+json+'</script>')
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const root=process.argv[2]||process.cwd(),state=readBase(root)
 validate(state,state)
 const path=join(root,'index.html'),html=refresh(readFileSync(path,'utf8'),state)
 writeFileSync(path+'.partial',html)
 renameSync(path+'.partial',path)
}
