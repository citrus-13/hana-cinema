import {readFileSync,writeFileSync,renameSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readBase,validate} from './state.mjs'
import {flagged,onHold} from './rules.mjs'
import assert from 'node:assert/strict'

// Regenerate just the inert public data element and keep all executable assets unchanged.
export function compact({catalog,items}){
 const standby={}
 for(const f of catalog.films){
  if(!catalog.uhd?.[f.id]&&!catalog.inspectedFilms?.[f.id])continue
  const eps=items[f.id].map(e=>({...e,lines:e.lines.filter(l=>l.state==='ok'&&!flagged(f,l)&&!onHold(l.url)).slice(0,catalog.uhd?.[f.id]?undefined:1)}))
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
