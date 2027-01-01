import {overlayHolds} from './coverage.mjs'
import {recoverWatchlist} from './watchlist.mjs'
import {applySelection} from './apply-selection.mjs'
// Public metadata only. The runner must never read a local library or viewing history.
import {readFileSync,writeFileSync,mkdirSync,renameSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {optionalFeature,suspectedBanner,pairBinding,pairMatches,editionId,editionEpisode,episodeBinding,reviewedFilm,reviewedFile,bunnyFallback,firstPlayable,flagged,sampled,inspected,orderLines,openFilms,mediaOK,charts,digest,poster,premiereDate} from './rules.mjs'
import assert from 'node:assert/strict'

const buckets=Array.from('0123456789abcdef')
const read=p=>JSON.parse(readFileSync(p,'utf8'))
const write=(p,v)=>{writeFileSync(p+'.partial',JSON.stringify(v));renameSync(p+'.partial',p)}
export const readBase=root=>({catalog:read(join(root,'catalog.json')),items:Object.assign({},...buckets.map(k=>read(join(root,'items',k+'.json'))))})
// A derived list of public IDs is excluded from draft identity. Every
// release recalculates it from measured lines, so old drafts remain usable.
const fingerprint=state=>digest(JSON.stringify(state.catalog,(k,v)=>['quiet1080','quietWide','screened1080','inspectedFilms','banners','uhd'].includes(k)?undefined:v)+JSON.stringify(Object.keys(state.items).sort().map(k=>[k,state.items[k]])))
const allowedFilm=new Set('id title kind year alias language area actors director description poster backdrop credit genres updated views sourceCount episodeCount verified failed height doubanId rating subjectId premiere tvTopRank docRank docSeries'.split(' '))
const allowedLine=new Set('provider label url state ms checkedAt width height bitrate adSignals sizeBytes'.split(' '))
const id=/^[a-f0-9]{20}$/
const validateKeys=(x,allowed)=>assert(Object.keys(x).every(k=>allowed.has(k)),'unexpected metadata field')
function guardUrl(url,key,provider,episode){
 const bound=episodeBinding(url)
 if(bound){
  assert(bound.id===key&&bound.provider===provider&&mediaOK(url,provider),'incorrect bound episode source')
  assert(bound.key===episode,'incorrect selected episode mapping')
 }
 const selected=editionId(url)
 if(provider==='212'||selected)assert(provider==='212'&&selected===key&&mediaOK(url,provider),'incorrect selected edition mapping')
 if(selected)assert((editionEpisode(url)||'1')===episode,'incorrect selected episode mapping')
 const file=reviewedFile(url)
 if(file){
  assert(file.id===key&&file.provider===provider,'incorrect public release mapping')
  return
 }
 if(url===bunnyFallback)assert(key==='6b433fbf2493732e4c84'&&provider==='0','incorrect open film fallback')
 if(openFilms.has(url)){
  assert(provider==='commons'&&openFilms.get(url)===key,'incorrect open film mapping')
  return
 }
 const u=new URL(url)
 assert(u.protocol==='https:'&&!u.search&&!u.hash&&!u.username&&!u.password&&/\.(?:m3u8|mp4)$/i.test(u.pathname),'bad media URL')
}
export function validateDocumentary(f){
  if('docRank' in f){
   // The category chart can have ties. A documentary series is listed separately.
   assert(f.kind==='纪录片'&&!f.docSeries&&Number.isInteger(f.docRank)&&f.docRank>=1&&f.docRank<=250&&/^\d{5,10}$/.test(f.doubanId),'invalid documentary rank')
  }
  if('docSeries' in f)assert(f.kind==='纪录片'&&f.docSeries===true&&f.episodeCount>1,'invalid documentary series')
}
export function validate(state,base){
 const {catalog,items}=state
 const prev=new Map(base.catalog.films.map(f=>[f.id,f]))
 const current=new Map(catalog.films.map(f=>[f.id,f]))
 assert.equal(current.size,catalog.films.length)
 assert.equal(current.size,Object.keys(items).length)
 assert(current.size>=prev.size&&current.size<=prev.size+180,'implausible catalog size')
 for(const [key,f] of prev)assert(current.get(key)?.title===f.title&&current.get(key).year===f.year,'existing title missing or changed edition')
 const counts={movie:50,tv:50,top250:250,fresh:50}
 for(const t of charts){
  const rows=catalog.board[t]
  if(t==='showing')assert(rows.length>0&&rows.length<=250)
  else assert.equal(rows.length,counts[t])
  assert.equal(new Set(rows.map(x=>x.id)).size,rows.length)
  rows.forEach((x,i)=>{
   assert(x.rank===i+1&&/^\d{5,10}$/.test(x.id)&&x.title.length>0,'broken chart')
   if(x.film)assert(current.get(x.film.id)?.doubanId===x.id&&Object.keys(x.film).length===1,'chart linked to wrong subject')
  })
 }
 const ranked=new Set()
 const previousPass=base.catalog.films.filter(f=>f.verified).length
 assert(catalog.films.filter(f=>f.verified).length>=previousPass*.95,'unexpected loss of working films')
 assert(catalog.board.top250.filter(x=>current.get(x.film?.id)?.verified).length>=240,'sudden Top 250 regression')
 for(const [key,f] of current){
  validateKeys(f,allowedFilm)
  if('language' in f)assert(['法语','西班牙语'].includes(f.language)&&/^\d{5,10}$/.test(f.doubanId),'unverified language metadata')
  if('tvTopRank' in f){
   const rank=f.tvTopRank
   assert(f.kind==='剧集'&&Number.isInteger(rank)&&rank>=1&&rank<=250&&/^\d{5,10}$/.test(f.doubanId)&&!ranked.has(rank),'invalid TV list entry')
   ranked.add(rank)
  }
  validateDocumentary(f)
  if('premiere' in f)assert(f.kind==='剧集'&&premiereDate(f.premiere),'invalid premiere')
  assert(id.test(key)&&f.title&&!f.views,'unpublishable film')
  if(!prev.has(key))assert(f.verified>0&&(reviewedFilm(f,items[key])||f.doubanId&&(!f.poster||poster(f.poster))),'new film not validated')
  const es=items[key]
  assert(es.length===f.episodeCount&&es.length>0,'incomplete episodes')
  const old=base.items[key]||[]
  const saved=new Set(old.flatMap(e=>e.lines.map(l=>l.url)))
  assert(es.length>=old.length,'lost episode')
  const keys=new Set()
  for(const ep of es){
   assert(!keys.has(ep.key)&&ep.key&&ep.lines.length>0,'invalid episode');keys.add(ep.key)
   for(const l of ep.lines){
    validateKeys(l,allowedLine);guardUrl(l.url,key,l.provider,ep.key)
    if(l.label?.startsWith('149分钟版 · 疑似画面广告 · ')){
     assert(key==='8f6fa4c7c871481ea2c3'&&f.doubanId==='36011202'&&ep.key==='1'&&optionalFeature(l),
      'optional cut assigned to a different edition')
    }
    if(reviewedFile(l.url)?.secondary)assert(reviewedFilm(f,es),'incorrect alternate release metadata')
    if(pairBinding(l.url))assert(pairMatches(f,ep,l.url,l.provider),'incorrect alternate episode binding')
    if('sizeBytes' in l)assert(!!reviewedFile(l.url)&&Number.isSafeInteger(l.sizeBytes)&&l.sizeBytes>0,'unverified file size')
    if(!saved.has(l.url))assert(mediaOK(l.url,l.provider)&&l.state==='ok'&&l.width>0&&l.height>0,'unverified new stream')
   }
  }
  assert(old.every(e=>keys.has(e.key)),'missing episode')
 }
 const body=JSON.stringify({catalog,items})
 assert(!/\/Users\/|(?:127\.0\.0\.1|localhost):[0-9]+|Bearer [A-Za-z0-9]|X-Amz-Signature|\.sqlite|gh[pousr]_[A-Za-z0-9]{20}/i.test(body),'nonpublic data')
 return true
}
// A manual catalog release invalidates the draft data. Carry only the
// bounded cursors and subject hints. All lines must be rediscovered and retested.
export function searchCursors(state){
 const out={}
 const rotation=['priorityMoviesAfter','priorityShowsAfter','pairLocalAfter','pairShowAfter','pairMovieAfter','batchSeriesAfter','foreignSpareAfter','movieSpareAfter','seasonAfter','episodeAfter','holeAfter','incompleteAfter','seriesAfter','airingAfter','spareSeriesAfter','spareMovieAfter']
 for(const key of ['tvBacklogAfter','longSeriesAfter','filmBacklogAfter','finishAfter','qualityAfter','movieQualityAfter','movieAfter','collectionAfter','topicAfter','varietyAfter',...rotation,...rotation.map(k=>k+'Overseas')]){
  const value=state?.[key]
  if(typeof value==='string'&&value.length<=128&&/^[\p{L}\p{N}|]+$/u.test(value))out[key]=value
 }
 if(Number.isInteger(state?.featureQueryIndex)&&state.featureQueryIndex>=0&&state.featureQueryIndex<6)out.featureQueryIndex=state.featureQueryIndex
 if(Number.isInteger(state?.comedyOffset)&&state.comedyOffset>=0&&state.comedyOffset<8)out.comedyOffset=state.comedyOffset
 const totals=Object.entries(state?.episodeTotals||{}).filter(([id,n])=>/^\d{5,10}$/.test(id)&&Number.isInteger(n)&&n>=1&&n<=400)
 if(totals.length)out.episodeTotals=Object.fromEntries(totals.slice(-3000))
 for(const field of ['seasonNumbers','movieNumbers']){
  const values=Object.entries(state?.[field]||{}).filter(([k,n])=>/^[\p{L}\p{N}]+\|[\p{L}\p{N}]+$/u.test(k)&&k.length<=128&&Number.isInteger(n)&&n>=1&&n<100)
  if(values.length)out[field]=Object.fromEntries(values.slice(-3000))
 }
 return out
}
export function restore(root,cache){
 const base=readBase(root)
 let cursors={}
 const file=join(cache,'snapshot.json')
 if(existsSync(file)){
  try{
   const saved=read(file)
   if(saved.version===3&&saved.savedAt<=Date.now()&&Date.now()-saved.savedAt<3*86400000){
    if(saved.base!==fingerprint(base)){
     cursors=searchCursors(saved.state)
     const holds=overlayHolds(saved.state?.overlayHits,Date.now())
     if(Object.keys(holds).length)cursors.overlayHits=holds
     const watch=recoverWatchlist(saved.state,base,Date.now())
     if(watch.round||watch.entries.length)cursors.watchlist=watch
    }
    else {
     validate(saved.state,base)
     return {base,state:saved.state,warm:true}
    }
   }
  }catch{console.log('Ignoring incompatible staging data')}
 }
 return {base,state:{...structuredClone(base),...cursors,misses:{},timings:{},queue:[],retry:{}},warm:false}
}
export function quietSelection({catalog,items},wide=false){
 return catalog.films.filter(f=>{
  const line=firstPlayable(f,items[f.id])?.lines[0]
  return f.verified&&!suspectedBanner(line)&&!flagged(f,line)&&line?.state==='ok'&&line.width>=1920&&line.adSignals===0&&(wide?line.height>=700&&line.height<1080:line.height>=1080)
 }).map(f=>f.id)
}
export function inspectedFilms({catalog,items}){
 const result={}
 for(const f of catalog.films){
  if(!f.verified||f.episodeCount!==1)continue
  const l=firstPlayable(f,items[f.id])?.lines[0]
  if(l?.state==='ok'&&inspected(l)&&!suspectedBanner(l)&&!flagged(f,l)&&l.width>=1920&&l.height>=700&&l.adSignals===0)
   result[f.id]={width:l.width,height:l.height,checkedAt:l.checkedAt}
 }
 return result
}
export function persist(root,cache,base,state,publish){
 validate(state,base)
 mkdirSync(cache,{recursive:true})
 if(publish){
  // Check the full candidate against its predecessor before filtering the release.
  applySelection(state)
  validate(state,state)
  const banners={},screened=new Set(),uhd={}
  for(const f of state.catalog.films){
   const eps=state.items[f.id]
   for(const ep of eps){
    const hits=ep.lines.filter(line=>flagged(f,line))
    if(hits.length){
     const urls=banners[f.id]??=[]
     urls.push(...hits.map(l=>l.url))
     ep.lines=orderLines(ep.lines)
    }
   }
   const opening=firstPlayable(f,eps)
   const measured=l=>l.state==='ok'&&l.width>=3840&&l.height>=1500&&!flagged(f,l)
   const line=opening?.lines.find(measured)
   if(sampled(opening?.lines[0]))screened.add(f.id)
   if(line?.state==='ok'&&line.width>=3840&&line.height>=1500){
    uhd[f.id]={width:line.width,height:line.height,adSignals:line.adSignals,overlay:flagged(f,line),sampled:sampled(line),
     ...(line!==opening.lines[0]?{optional:true}:{}),
     ...(eps.length>1?{episodes:eps.filter(e=>e.lines.some(measured)).length}:{})}
   }
  }
  state.catalog.inspectedFilms=inspectedFilms(state)
  state.catalog.uhd=uhd
  state.catalog.banners=banners
  state.catalog.quiet1080=quietSelection(state)
  state.catalog.screened1080=state.catalog.quiet1080.filter(id=>screened.has(id))
  state.catalog.quietWide=quietSelection(state,true)
  const parts=Object.fromEntries(buckets.map(k=>[k,{}]))
  for(const [k,v] of Object.entries(state.items))parts[k[0]][k]=v
  for(const k of buckets)write(join(root,'items',k+'.json'),parts[k])
  write(join(root,'catalog.json'),state.catalog)
 }
 write(join(cache,'snapshot.json'),{version:3,base:fingerprint(publish?state:base),savedAt:Date.now(),state})
}
