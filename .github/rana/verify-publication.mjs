import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'

const repo='citrus-13/hana-cinema'
const files=['catalog.json','index.html',...Array.from('0123456789abcdef',key=>'items/'+key+'.json')]
const gh=(...args)=>execFileSync('gh',['api',...args],{encoding:'utf8',timeout:12000}).trim()
function remoteHead(){
 try{return gh('repos/'+repo+'/git/ref/heads/main','--jq','.object.sha')}
 catch{return null}
}
function requestBuild(revision){
 // A push may already have queued Pages. Only request a build if needed.
 try{
  const {commit,status}=JSON.parse(gh('repos/'+repo+'/pages/builds/latest','--jq','{commit,status}'))
  if(commit===revision&&['queued','building','built'].includes(status))return
 }catch{}
 if(remoteHead()!==revision)return
 gh('--method','POST','repos/'+repo+'/pages/builds','--silent')
}
export async function verifyFiles(revision,{load=readFileSync,request=fetch,until=Infinity}={}){
 async function matches(file){
  if(Date.now()>=until)return false
  const path=file==='index.html'?'':file
  const url='https://citrus-13.github.io/hana-cinema/'+path+'?release='+revision
  const expected=load(file)
  const signal=AbortSignal.timeout(Math.max(1,Math.min(18000,until-Date.now())))
  try{
   const response=await request(url,{redirect:'error',signal})
   if(response.status!==200||!response.body)return false
   let offset=0
   for await(const bytes of response.body){
    if(offset+bytes.length>expected.length||!expected.subarray(offset,offset+bytes.length).equals(bytes))return false
    offset+=bytes.length
   }
   return offset===expected.length
  }catch{return false}
 }
 // Avoid downloading other shards while the catalog is still propagating.
 if(!await matches(files[0]))return false
 for(let i=1;i<files.length;i+=4){
  const batch=await Promise.all(files.slice(i,i+4).map(matches))
  if(!batch.every(Boolean))return false
 }
 return true
}
export async function verifyPublication(revision,{head=remoteHead,build=requestBuild,verify=verifyFiles,wait=delay}={}){
 if(!/^[a-f0-9]{40}$/.test(revision))throw Error('Invalid release revision')
 const until=Date.now()+210000
 const current=()=>{
  const value=head()
  if(value!==null&&value!==revision)throw Error('Publication superseded, draft not saved')
  return value===revision
 }
 let requested=false
 for(let n=1;n<=28&&Date.now()<until;n++){
  await wait(7000)
  if(!current())continue
  if(await verify(revision,{until})){
   if(current())return files.length
   continue
  }
  if(!requested&&n>=3&&Date.now()<until&&current()){
   try{build(revision);requested=true}
   catch{console.log('Build request not confirmed, continuing live verification')}
  }
 }
 throw Error('Public catalog did not match the reviewed release')
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!==repo||process.env.GITHUB_REF!=='refs/heads/main')throw Error('Unexpected release environment')
 const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
 const count=await verifyPublication(sha)
 console.log('Verified',count,'public files for',sha)
}
