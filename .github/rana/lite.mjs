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
export function refresh(html,state){
 const token=/<script type="application\/json" id="rana-library" data-date="[^"]*">([^]*?)<\/script>/g
 assert.equal([...html.matchAll(token)].length,1,'unexpected catalog entry')
 const date=new Intl.DateTimeFormat('zh-CN',{timeZone:'Europe/Paris',month:'numeric',day:'numeric'}).format(state.catalog.publishedAt)
 const encode=value=>JSON.stringify(value).replaceAll('<','\\u003c')
 const payload=compact(state)
 // Progressive releases put the six featured titles before the app and slow-path data last.
 // Older templates still receive the complete original payload in one element.
 const feature=/<script type="application\/json" id="rana-feature">[^]*?<\/script>/g
 const details=/<script type="application\/json" id="rana-details">[^]*?<\/script>/g
 const nf=[...html.matchAll(feature)].length,nd=[...html.matchAll(details)].length
 if(nf||nd){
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
  html=html.replace(feature,()=>'<script type="application/json" id="rana-feature">'+encode(picks)+'</script>')
   .replace(details,()=>'<script type="application/json" id="rana-details">'+encode({descriptions,standby:payload.standby})+'</script>')
  delete payload.standby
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
