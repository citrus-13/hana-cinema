import {createRequire} from 'node:module'
const local=createRequire(import.meta.url)

// Only high-confidence promotions or recurring weaker combinations. A location,
// a broadcaster logo or a line of dialogue alone isn't an advertising signal.
const strong=/真人娱乐|真人娛樂|澳门(?:棋牌|赌场|金沙)|澳門(?:棋牌|賭場|金沙)|网投首选|投注返利|棋牌娱乐|开户注册|注册(?:即送|送彩金)|充值(?:即送|返利)|麻将胡了|高额回报|现金红包|线上赌场|博彩平台|免费领彩金|在线娱乐城|体育投注|體育投注|VIP专属彩金/i
const suggest=/娱乐|娛樂|现金|注册|註冊|充值|领钱|开户|返水|提现|提款|红包|彩金|棋牌|百家乐|赌场|彩票|博彩|投注|万人在线|体育平台|官方认证|推荐下载|扫码下载|扫码领取|新用户|www\.|https?:\/\/|[a-z0-9]{3,}\.(?:vip|bet|com|net|cc|top|app)\b/gi
export function suspectedOverlay(parts){
 let flagged=0
 for(const value of parts){
  const words=String(value).normalize('NFKC').slice(0,2000).replace(/[\s·|]/g,'').toLowerCase()
  if(strong.test(words))return true
  const hits=new Set(words.match(suggest)||[])
  if(hits.size>=3)return true
  if(hits.size>=2)flagged++
 }
 return flagged>=2
}
function bounded(work,ms){
 let timer
 const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Inspection timeout')),ms)})
 return Promise.race([work,timeout]).finally(()=>clearTimeout(timer))
}
async function engine(){
 // Resolve both WASM and language data from the CI lockfile. No remote OCR.
 const {createWorker,OEM,PSM}=local('tesseract.js')
 const {code,langPath}=local('@tesseract.js-data/chi_sim')
 const worker=await createWorker(code,OEM.LSTM_ONLY,{
  langPath:langPath+'_best_int',gzip:true,cacheMethod:'none',errorHandler:()=>{}
 })
 try{
  await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT,user_defined_dpi:'150'})
  return worker
 }catch(e){await worker.terminate();throw e}
}
// One worker per batch, normally 2–3 in-memory crops, eight for watched movies. Neither
// the image nor the OCR text is returned to the runner, cache, or public data.
export function createInspector(open=engine){
 let chain=Promise.resolve(),reader,disabled=false
 const stop=async()=>{
  const current=reader;reader=undefined
  if(current)await current.terminate().catch(()=>{})
 }
 async function run(images){
  if(disabled||!Array.isArray(images)||!images.length||(images.length>3&&images.length!==8)||
     images.some(b=>typeof b!=='string'||b.length>900000||b.length<100||!/^\/9j\/[a-z0-9+/]+=*$/i.test(b)))return {error:'screenUnavailable'}
  try{
   if(!reader)reader=await bounded(open(),20000)
   const words=[]
   for(const base64 of images){
    const reply=await bounded(reader.recognize(Buffer.from(base64,'base64')),8000)
    if(typeof reply?.data?.text!=='string')throw Error('Missing inspection')
    words.push(reply.data.text)
   }
   return {frameChecks:words.length,overlay:suspectedOverlay(words)}
  }catch{
   disabled=true;await stop()
   return {error:'screenUnavailable'}
  }
 }
 return {
  inspect(images){const next=chain.then(()=>run(images));chain=next.then(()=>{},()=>{});return next},
  async close(){await chain;disabled=true;await stop()}
 }
}
export async function inspectCandidate(result,samples,reader){
 const {bands,...metrics}=result
 if(!metrics.ok||!samples)return metrics
 if(!Array.isArray(bands)||bands.length!==samples||!reader)return {...metrics,ok:false,error:'screenUnavailable'}
 const review=await reader.inspect(bands)
 if(review.error||review.frameChecks!==samples)return {...metrics,ok:false,error:'screenUnavailable'}
 if(review.overlay)return {...metrics,ok:false,error:'overlay',frameChecks:samples,overlay:true}
 return {...metrics,frameChecks:samples,overlay:false}
}
