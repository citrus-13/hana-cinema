import {ranaEdition} from './browser-edition.mjs'
import {readFileSync,writeFileSync,renameSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readBase,validate} from './state.mjs'
import {watchedMovie} from './backlog.mjs'
import {coveredParts,distinctOrigin,readyRoutes} from './coverage.mjs'
import {flagged,onHold,editionEpisode,reviewedFallback} from './rules.mjs'
import assert from 'node:assert/strict'

// Regenerate just the inert public data element and keep all executable assets unchanged.
export function compact({catalog,items}){
 const standby={}
 for(const f of catalog.films){
  const uhd=!!catalog.uhd?.[f.id]
  // Keep the entire checked season usable if an episode shard times out.
  const fallback=e=>e.lines.find(l=>l.state==='ok'&&editionEpisode(l.url)===e.key&&!flagged(f,l)&&!onHold(l.url))
   ??e.lines.find(l=>reviewedFallback(f,e,l))
  const season=f.kind==='剧集'&&f.episodeCount>1&&items[f.id].every(fallback)
  if(!season&&!uhd&&f.episodeCount!==1)continue
  const eps=items[f.id].map(e=>{
   const live=e.lines.filter(l=>l.state==='ok'&&!flagged(f,l)&&!onHold(l.url))
   if(season&&!uhd){
    const pinned=fallback(e)
    const extra=onHold(pinned.url)||flagged(f,pinned)
     ?readyRoutes(e,f)
     :live.filter(l=>distinctOrigin(pinned,l)).slice(0,1)
    return {...e,lines:[pinned,...extra]}
   }
   if(!live.length&&f.episodeCount===1&&watchedMovie(f.doubanId)){
    const backup=e.lines.find(l=>reviewedFallback(f,e,l))
    if(backup)return {...e,lines:[backup]}
   }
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
 // Episode selectors are persistent navigation keys. Present the actual
 // number of distinct episodes when one selector spans two numbered parts.
 const films=catalog.films.map(f=>{
  const eps=items[f.id]
  if(f.kind!=='剧集'||!eps||eps.length!==f.episodeCount||!eps.some(e=>coveredParts(e).length>1))return f
  const keys=eps.flatMap(coveredParts)
  if(!keys.every(k=>/^[1-9]\d{0,2}$/.test(k)))return f
  const total=new Set(keys).size
  return total===f.episodeCount?f:{...f,episodeTotal:total}
 })
 return {...catalog,films,standby}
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
// External lookup data stays in catalog.json for the maintenance task. The
// public release calendar only reads these five values from each track.
export function browseCatalog(library){
 const result={...library}
 const {subjectId,doubanId}=library.columns
 if(subjectId&&doubanId){
  // The next-season module falls back to doubanId. Keep distinct legacy IDs.
  const distinct=subjectId.map((id,i)=>id===doubanId[i]?null:id)
  result.columns={...library.columns,subjectId:distinct}
 }
 if(library.cinema?.tracks){
  const {first,up,soon,play,tracks}=library.cinema
  const visible=Object.entries(tracks).map(([id,{languages,audio,date,digital,rate}])=>
   [id,{languages,audio,date,digital,rate}])
  result.cinema={first,up,soon,play,tracks:Object.fromEntries(visible)}
 }
 return result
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
// The first grid needs its own covers, rankings and quality filters. Alternate
// artwork and per-stream warnings have a separate, revision-matched milestone.
export function splitArtwork(library){
 const fallback={},board={...library.board}
 const indexes=new Map()
 for(const [index,url] of (library.columns?.poster||[]).entries())if(url)indexes.set(url,index)
 for(const [tab,rows] of Object.entries(board))if(Array.isArray(rows)){
  const used=[]
  board[tab]=rows.map(({posters,...entry},i)=>{
   if(posters!==undefined){
    assert(Array.isArray(posters)&&posters.every(url=>typeof url==='string'))
    used.push([i,entry.id,...posters.map(url=>indexes.get(url)??url)])
   }
   return entry
  })
  if(used.length)fallback[tab]=used
 }
 const art={refs:1,publishedAt:library.publishedAt,fallback,banners:library.banners||[]}
 return {library:{...library,board,banners:[],art:1},art}
}
// Offscreen covers follow the grid and the charts in the same response.
// Keep the original URL for any poster referenced by the earlier artwork block.
export function splitPosters(library,art,featured=[]){
 const first=new Set(featured.map(f=>f.id))
 const keep=new Set()
 for(const rows of Object.values(library.board))if(Array.isArray(rows)){
  for(const entry of rows)if(entry.film)keep.add(entry.film.id)
 }
 for(const rows of Object.values(art.fallback))for(const [, , ...refs] of rows){
  for(const ref of refs)if(Number.isInteger(ref))keep.add(ref)
 }
 const columns=library.columns
 const recent=library.films.map((_,i)=>i).sort((a,b)=>(columns.updated?.[b]||0)-(columns.updated?.[a]||0))
 for(const index of recent.slice(0,72))keep.add(index)
 const count=new Map()
 for(const i of recent){
  const film=library.films[i],n=count.get(film.kind)||0
  if(n<24||first.has(film.id)||columns.credit?.[i]||columns.tvTopRank?.[i]<=30&&columns.tvTopRank[i]||
     columns.docRank?.[i]<=30&&columns.docRank[i])keep.add(i)
  count.set(film.kind,n+1)
 }
 const late=[]
 const poster=(columns.poster||library.films.map(()=>null)).map((url,i)=>{
  if(keep.has(i)||!url)return url
  assert(typeof url==='string'&&url.startsWith('https://'))
  late.push([i,url])
  return null
 })
 return {library:{...library,columns:{...columns,poster},later:late.length},posters:{refs:1,publishedAt:library.publishedAt,late}}
}
// Store a uniform, individually verified season once. Preserve all URLs and
// per-episode measurements, and leave irregular or multi-source rows untouched.
export function foldSeasons(details){
 const standby=[],seasons=[]
 for(const pair of details.standby){
  const [index,episodes]=pair
  const head=episodes[0]?.lines[0]
  if(!Number.isInteger(index)||episodes.length<2||head?.provider!=='212'||!episodes.every((e,i)=>{
   const l=e.lines[0]
   return Object.keys(e).length===3&&e.key===String(i+1)&&e.title==='第'+e.key.padStart(2,'0')+'集'&&
    e.lines.length===1&&Object.keys(l).length===10&&l.provider===head.provider&&l.label===head.label&&
    l.state==='ok'&&l.adSignals===0&&typeof l.url==='string'&&l.url.startsWith('https://')&&
    [l.checkedAt,l.ms,l.width,l.height,l.bitrate].every(Number.isSafeInteger)&&
    l.checkedAt>0&&l.ms>=0&&l.width>0&&l.height>0&&l.bitrate>=0
  })){standby.push(pair);continue}
  const {provider,label,width,height,bitrate,checkedAt}=head
  const rows=episodes.map(e=>{
   const l=e.lines[0],entry=[l.url,l.ms,l.checkedAt-checkedAt]
   if(l.width!==width||l.height!==height||l.bitrate!==bitrate)entry.push(l.width,l.height,l.bitrate)
   return entry
  })
  seasons.push([index,provider,label,checkedAt,width,height,bitrate,rows])
 }
 return seasons.length?{...details,standby,seasons}:details
}
export function refresh(html,state){
 const token=/<script type="application\/json" id="rana-library" data-date="[^"]*">([^]*?)<\/script>/g
 assert.equal([...html.matchAll(token)].length,1,'unexpected catalog entry')
 const date=new Intl.DateTimeFormat('zh-CN',{timeZone:'Europe/Paris',month:'numeric',day:'numeric'}).format(state.catalog.publishedAt)
 const encode=value=>JSON.stringify(value).replaceAll('<','\\u003c')
 let payload=compact(state)
 const pin=ranaEdition().indexEdition(state.catalog.films,state.items)
 if(pin)payload.browserEdition=pin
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
    const packed=packReferences(browseCatalog(library),extras)
    payload=packed.library
    extras=html.includes('id="rana-catalog-ready" data-rana-refs="1" data-rana-seasons="1"')?foldSeasons(packed.details):packed.details
    const art=/<script type="application\/json" id="rana-art">[^]*?<\/script>/g
    const na=[...html.matchAll(art)].length
    if(na){
     assert.equal(na,1,'unexpected artwork entry')
     const split=splitArtwork(payload)
     payload=split.library
     const posters=/<script type="application\/json" id="rana-posters">[^]*?<\/script>/g
     const np=[...html.matchAll(posters)].length
     if(np){
      assert.equal(np,1,'unexpected poster entry')
      const layers=splitPosters(payload,split.art,picks)
      payload=layers.library
      html=html.replace(posters,()=>'<script type="application/json" id="rana-posters">'+encode(layers.posters)+'</script>')
     }
     html=html.replace(art,()=>'<script type="application/json" id="rana-art">'+encode(split.art)+'</script>')
    }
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
