// Each group must be bounded by discontinuities (or an endpoint). Ordinary
// fragments and unrecognized transitions are never treated as advertisements.
const matches=(durations,pattern)=>durations.length===pattern.length && durations.every((d,i)=>Math.abs(d-pattern[i])<.025)
export function knownBreak(provider,durations,first=false){
 const p=String(provider),duration=durations.reduce((a,b)=>a+b,0)
 if(p==='12')return [[4,4,4,4,3],[4,4,4,4,3.88],[4,4,4,4,4,1]].some(a=>matches(durations,a))
 if(p==='25')return matches(durations,[3,3,5,3,3,.64])||matches(durations,[3.333,1.667,1.667,2.933,1.667,1.667,1.667,1.667,1.3])
 if(p==='27')return matches(durations,[5,5,3.2])
 if(p==='19')return first&&matches(durations,[5.84858])
 if(p==='8')return matches(durations,[3,3,5,3,3,.64])
 if(p==='13'||p==='15')return Math.abs(duration-17.567)<.02 && (matches(durations,[4,4,4,4,1.5667])||matches(durations,[5,5,5,2.567])||matches(durations,[7.9333,8.3333,1.3]))
 if(p==='10')return [[4.8667,3.3333,5.6,2.8667,2.9667],[6.0333,3.3333,5.7667,2.2333]].some(a=>matches(durations,a))
 return false
}
export function identifyBreaks(provider,fragments){
 if(!fragments||fragments.length<2)return []
 const groups=[]
 for(const f of fragments){
  if(!groups.length||f.cc!==groups.at(-1)[0].cc)groups.push([])
  groups.at(-1).push(f)
 }
 if(groups.length<2)return []
 const result=[]
 for(const [i,group] of groups.entries()){
  if(['25','27'].includes(String(provider))&&(i===0||i===groups.length-1))continue
  if(String(provider)==='12'&&(i===0||i===groups.length-1||group[0].start<300))continue
  if(group.length>12||!knownBreak(provider,group.map(s=>s.duration),i===0))continue
  const start=group[0].start,end=group.at(-1).start+group.at(-1).duration
  if(Number.isFinite(start)&&Number.isFinite(end)&&end>start)result.push({start,end})
 }
 return result
}
// This is an observation about a single complete timeline. It neither edits
// the playlist nor changes its duration. A tag count alone is insufficient.
export function measuredIntervals(provider,fragments,spans){
 if(String(provider)!=='8'||![3,4].includes(spans.length)||!fragments.length)return
 let end=0
 for(const f of fragments){
  if(!Number.isFinite(f.start)||!Number.isFinite(f.duration)||f.duration<=0||Math.abs(f.start-end)>.1)return
  end=f.start+f.duration
 }
 if(end<1500||end>2160)return
 let last=0,seconds=0
 for(const span of spans){
  const n=span.end-span.start
  if(!Number.isFinite(n)||span.start<last||span.end>end+.01||Math.abs(n-17.64)>.1)return
  last=span.end;seconds+=n
 }
 if(Math.abs(seconds-17.64*spans.length)>.2)return
 return {count:spans.length,seconds,duration:end}
}
export function compareLines(a,b){
 const state={ok:0,unknown:1,bad:2}
 const resolution=x=>(x.height||0)*(x.width||0)
 const grade=x=>{
  const long=Math.max(x.width||0,x.height||0),short=Math.min(x.width||0,x.height||0)
  if(x.width>=3840&&x.height>=2160&&x.adSignals===0)return 8
  if(x.width>=3840&&x.height>=1500&&x.adSignals===0)return 7
  if(x.width>=1920&&x.height>=1080&&x.adSignals===0)return 6
  return long>=3800&&short>=1500?5:long>=2500&&short>=1050?4:short>=1000||long>=1900&&short>=700?3:short>=700||long>=1260&&short>=500?2:short?1:0
 }
 const order=x=>({0:0,13:1,15:2,8:3,19:4,10:6}[x.provider]??5)
 return state[a.state]-state[b.state] || grade(b)-grade(a) ||
  (a.adSignals??100)-(b.adSignals??100)||resolution(b)-resolution(a)||
  (b.bitrate||0)-(a.bitrate||0)|| (a.ms||999999)-(b.ms||999999) || order(a)-order(b)
}

// Native HLS does not expose a fragment list. Accept only complete media playlists
// with an unambiguous VOD timeline. Check total length against the playing video.
export function vodBreaks(provider, text, duration){
 if(!Number.isFinite(duration)||duration<60||!text.trimStart().startsWith('#EXTM3U')||
   !/^#EXT-X-ENDLIST\s*$/m.test(text)||/^#EXT-X-(?:STREAM-INF|I-FRAME|GAP|SKIP|PART|START|DATERANGE)/m.test(text))return null
 const fragments=[]
 let cc=0,start=0,pending=null
 for(const raw of text.split(/\r?\n/)){
  const line=raw.trim()
  if(!line)continue
  if(line==='#EXT-X-DISCONTINUITY'){if(pending!==null)return null;cc++;continue}
  if(line.startsWith('#EXTINF:')){
   if(pending!==null)return null
   pending=Number(line.slice(8).split(',')[0])
   if(!Number.isFinite(pending)||pending<=0)return null
  }else if(!line.startsWith('#')){
   if(pending===null)return null
   fragments.push({cc,start,duration:pending});start+=pending;pending=null
  }
 }
 if(pending!==null||!fragments.length||Math.abs(start-duration)>.75)return null
 return identifyBreaks(provider,fragments)
}
