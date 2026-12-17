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
 return {...catalog,films:catalog.films.map(f=>({...f,description:f.credit||f.language?f.description:'',backdrop:f.credit||f.language?f.backdrop:''})),standby}
}
export function refresh(html,state){
 const token=/<script type="application\/json" id="rana-library" data-date="[^"]*">([^]*?)<\/script>/g
 assert.equal([...html.matchAll(token)].length,1,'unexpected lite entry')
 const date=new Intl.DateTimeFormat('zh-CN',{timeZone:'Europe/Paris',month:'numeric',day:'numeric'}).format(state.catalog.publishedAt)
 const json=JSON.stringify(compact(state)).replaceAll('<','\\u003c')
 return html.replace(token,()=>'<script type="application/json" id="rana-library" data-date="'+date+'">'+json+'</script>')
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const root=process.argv[2]||process.cwd(),state=readBase(root)
 validate(state,state)
 const path=join(root,'lite.html'),html=refresh(readFileSync(path,'utf8'),state)
 writeFileSync(path+'.partial',html)
 renameSync(path+'.partial',path)
}
