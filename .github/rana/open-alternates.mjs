import {checkPlayback,digest,onHold,mediaOK,orderLines,summarize,reviewedFilm,publicAlternates} from './rules.mjs'
import {readyRoutes,distinctOrigin} from './coverage.mjs'

// A few credited films have a second, separately hosted public edition.
// Check both exact files again. Neither the file nor screen data are stored.
export function openSelection(state,now){
 const found=[]
 for(const film of state.catalog.films){
  const other=publicAlternates.get(film.id)
  if(!other||!film.credit||film.kind!=='电影'||!film.verified)continue
  const eps=state.items[film.id]
  if(!reviewedFilm(film,eps)||eps[0].lines.some(t=>t.url===other.url)||
    onHold(other.url)||!mediaOK(other.url,other.provider)||(state.openRetry?.[other.hash]||0)>now)continue
  const live=readyRoutes(eps[0],film)
  if(live.length!==1||!mediaOK(live[0].url,live[0].provider)||!distinctOrigin(live[0],other))continue
  found.push({film,ep:eps[0],main:live[0],other})
 }
 return found
}
export async function checkOpenAlternates(state,now,run,options){
 const selection=openSelection(state,now)
 const stats={planned:selection.length,checked:0,added:0,deferred:0,errors:{}}
 if(!selection.length)return stats
 const targets=selection.flatMap(({main,other})=>[
  {url:main.url,provider:main.provider},{url:other.url,provider:other.provider,samples:3}
 ])
 const results=await run(targets,options)
 if(results.length!==targets.length)throw Error('Incomplete open release checks')
 for(const [i,{film,ep,main,other}] of selection.entries()){
  const a=results[2*i],b=results[2*i+1]
  if([a,b].some(r=>r?.error==='deferred')){stats.deferred++;continue}
  stats.checked++
  const matches=r=>checkPlayback(r,'短集',other.seconds)&&Math.abs(r.duration-other.seconds)<=3
  const reason=!matches(a)?'primary':!matches(b)?'alternate':
   b.width!==other.width||b.height!==other.height?'dimensions':b.overlay!==false||b.frameChecks!==3||b.adSignals!==0?'screen':''
  if(reason){
   stats.errors[reason]=(stats.errors[reason]||0)+1
   const detail=a?.ok?b?.error:a?.error
   if(['blockedRequest','mediaNetwork','mediaDecode','unsupportedMedia','timeout','screenUnavailable','overlay'].includes(detail)){
    const errors=stats.failureTypes??={}
    errors[detail]=(errors[detail]||0)+1
   }
   state.openRetry??={}
   state.openRetry[other.hash]=now+([a,b].some(r=>r?.error==='screenUnavailable')?3:24)*3600000
   continue
  }
  const line={provider:other.provider,label:other.provider==='archive'?'Internet Archive':'维基共享资源',url:other.url,state:'ok',ms:Math.round(b.ms),
   checkedAt:now,width:b.width,height:b.height,bitrate:Math.round(8*other.bytes/b.duration),sizeBytes:other.bytes,adSignals:0}
  const merged=orderLines([...ep.lines,line])
  const credit=film.credit+other.credit
  if(!reviewedFilm({...film,credit},[{...ep,lines:merged}]))throw Error('Invalid open release selection')
  Object.assign(main,{checkedAt:now,width:a.width,height:a.height,ms:Math.round(a.ms),adSignals:a.adSignals})
  ep.lines=merged
  film.credit=credit
  delete state.misses[digest(main.url)]
  state.timings[digest(main.url)]=a.duration
  state.timings[other.hash]=b.duration
  if(state.openRetry)delete state.openRetry[other.hash]
  summarize(film,[ep])
  stats.added++
 }
 return stats
}
