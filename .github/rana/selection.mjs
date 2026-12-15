// Treat an absent rating as unknown. Short films are different from vertical mini dramas.
export const minimumScore=5
const junkTitle=/(抢先版|抢先看|枪版|尝鲜版|蓝光真高清|成人版|影视解说|电影解说|短剧版|电影速看|独家特辑|预告片|幕后花絮|(?:^|[\s【[(（-])(?:TC|HDCAM|CAM|HDTC)(?:版|中字|\W|$))/i
const junkCategory=/(短剧|爽文短|竖屏剧|竖屏短|微剧|漫剧|里番|微短剧|广告片|解说剪辑|成人版)/
// Editions checked across multiple sources; do not infer format from a short trailer or a title alone.
const miniSeries=new Set(['天命在我手|2026','北派笔记第二季|2026','风景这边独好|2026','我的大小姐|2026','夜班后突如其来的吻|2026','卿本佳人|2024',
 '卿本红尘却相宜|2026','一昭成名|2026','nova：新星|2026','胜意昭华|2026','反诈对决|2026','夜玲珑|2026','夜玲珑|2027','何生菩提·半世萤梦|2026','大事件|2026','大事件2026|2026'])
const sameTitle=f=>String(f.title||'').normalize('NFKC').toLowerCase().replace(/\s+/gu,'')+'|'+f.year+'|'+f.kind
export function excluded(f){
 if(!f)return ''
 if(f.title==='[未收录]')return '未收录'
 if(f.kind==='体育'&&/(联赛|足协杯|vs)/i.test(f.title))return '赛事录像'
 if(junkTitle.test(f.title||'')||/里番|成人版/.test(f.genres||''))return '抢先版、解说或无关版本'
 if(/动态漫/.test(f.title||'')&&f.kind==='动漫')return '动态漫'
 if(miniSeries.has(f.title+'|'+f.year)&&(!f.kind||f.kind==='剧集'))return '短剧或爽文'
 if(f.kind==='剧集'&&/^(?:这部|本片为|网[络路])?(?:微短剧|短剧)[《「：]/.test(f.description||''))return '短剧或爽文'
 if(junkCategory.test(f.genres||'')||/(?:爽文|短剧|竖屏剧)$/.test(f.title||''))return '短剧或爽文'
 const score=Number(f.rating||f.rate)
 if(score>0&&score<minimumScore)return '豆瓣低于 '+minimumScore+' 分'
 return ''
}
export function catalogExclusions(films,protectedIds=new Set()){
 const blocked=new Map(),best=new Map()
 const weight=f=>(protectedIds.has(f.id)?1e5:0)+(f.doubanId?1e4:0)+(f.verified?1e3:0)+Math.min(f.verified||0,100)
 for(const f of films){
  const reason=excluded(f)
  if(reason){blocked.set(f.id,reason);continue}
  if(!f.year)continue
  const key=sameTitle(f),prev=best.get(key)
  if(!prev){best.set(key,f);continue}
  if(prev.doubanId&&f.doubanId&&prev.doubanId!==f.doubanId)continue
  if(protectedIds.has(f.id)&&protectedIds.has(prev.id))continue
  const keep=weight(f)>weight(prev)?f:prev
  blocked.set(keep===f?prev.id:f.id,'同名同年重复条目')
  best.set(key,keep)
 }
 return blocked
}
