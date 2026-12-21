// Treat only known production regions as evidence. Audio and title language can
// describe a dub. Unknown regions remain in the ordinary rotation.
const foreign=/^(?:美[国國]|英[国國]|[韓韩][国國]|日本|法[国國]|德[国國]|泰[国國]|意大利|義大利|加拿大|澳大利亚|澳洲|新西兰|爱尔兰|印度|巴西|墨西哥|哥伦比亚|希腊|瑞典|丹麦|挪威|冰岛|芬兰|荷兰|比利时|波兰|瑞士|俄罗斯|土耳其|阿根廷|南非|马来西亚|新加坡|菲律宾|印度尼西亚|越南|以色列|欧美|日韩|u\.?s\.?a?\.?|uk|united states|united kingdom|france|germany|italy|japan|south korea|korea|canada|australia|thailand)$/i
export function overseas(f){
 return f?.kind==='剧集'&&String(f.area||'').split(/[,，/、|]/).some(s=>foreign.test(s.trim()))
}

// Four preferred slots, then one ordinary slot. Either pool can use spare slots.
function weave(preferred,other){
 const result=[]
 let i=0,j=0
 while(i<preferred.length&&j<other.length){
  for(let n=0;n<4&&i<preferred.length;n++)result.push(preferred[i++])
  result.push(other[j++])
 }
 return result.concat(preferred.slice(i),other.slice(j))
}

// Stable within both queues. Leave movie, variety and other non-drama slots alone.
export function dramaOrder(list,film){
 const preferred=[],other=[]
 for(const t of list){
  const f=film(t)
  if(f?.kind==='剧集')(overseas(f)?preferred:other).push(t)
 }
 if(!preferred.length||!other.length)return list
 const order=weave(preferred,other)
 let i=0
 return list.map(t=>film(t)?.kind==='剧集'?order[i++]:t)
}

// Independent positions prevent a large domestic batch from resetting the
// overseas rotation, and vice versa. Input is sorted by the supplied key.
export function seriesWindow(state,cursor,list,limit,film,key,initial=0){
 const preferred=[],other=[]
 for(const entry of list)(overseas(film(entry))?preferred:other).push(entry)
 const foreignCursor=cursor+'Overseas'
 const rotate=(pool,after)=>{
  if(!pool.length)return []
  const start=after?Math.max(0,pool.findIndex(t=>key(t).localeCompare(after)>0)):initial%pool.length
  return pool.slice(start).concat(pool.slice(0,start))
 }
 const selected=weave(rotate(preferred,state[foreignCursor]),rotate(other,state[cursor])).slice(0,limit)
 const positions={}
 for(const t of selected)positions[overseas(film(t))?foreignCursor:cursor]=key(t)
 return {selected,positions}
}
