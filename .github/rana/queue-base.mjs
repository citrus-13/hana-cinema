import {execFileSync} from 'node:child_process'
import {appendFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const validSHA=value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value)
const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',timeout:45000,
  env:{...process.env,GIT_TERMINAL_PROMPT:'0'},stdio:['ignore','pipe','pipe']}).trim()
const ref='refs/heads/main'
const bot='github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>'
const remoteTip=cwd=>git(cwd,'ls-remote','--exit-code','--refs','origin',ref).split('\t')[0]

// A scheduled event is pinned before the single-writer queue is released.
// Accept at most the immediately preceding catalog publication. A code
// update, merge, mode change, deletion or a second intervening commit
// requires a fresh run. Never rebase or rewrite a revision.
export function checkBase(cwd,event,base){
 if(!validSHA(event)||!validSHA(base))throw Error('Missing or malformed catalog revision')
 if(base===event)return
 const parents=git(cwd,'rev-list','--parents','-n','1',base)
 if(parents!==base+' '+event)throw Error('Unexpected ancestry while the catalog was queued')
 const author=git(cwd,'log','-1','--format=%an <%ae>%n%s',base).split('\n')
 if(author[0]!==bot||!/^Refresh verified Rana catalog \d{4}-\d{2}-\d{2}-\d{4}$/.test(author[1])){
  throw Error('Intervening change is not a library publication')
 }
 const delta=git(cwd,'diff','--no-ext-diff','--no-renames','--raw',event,base,'--').split('\n')
 const names=new Set()
 for(const line of delta){
  const pair=line.match(/^:100644 100644 [a-f0-9]+ [a-f0-9]+ M\t(catalog\.json|index\.html|items\/[0-9a-f]\.json)$/)
  if(!pair)throw Error('Unexpected files or modes while the catalog was queued')
  names.add(pair[1])
 }
 if(!names.has('index.html')||!names.has('catalog.json'))throw Error('Incomplete library publication')
}

export function prepareBase(cwd,event){
 if(!validSHA(event)||git(cwd,'rev-parse','HEAD')!==event||git(cwd,'status','--porcelain')){
  throw Error('A clean checkout of the event revision is required')
 }
 const tip=remoteTip(cwd)
 if(!validSHA(tip))throw Error('No primary branch revision')
 if(tip!==event){
  git(cwd,'fetch','--no-tags','--no-recurse-submodules','--depth=2','origin',ref)
  if(git(cwd,'rev-parse','FETCH_HEAD')!==tip)throw Error('Primary branch moved during initialization')
  checkBase(cwd,event,tip)
  git(cwd,'merge','--ff-only','--no-edit',tip)
 }
 if(git(cwd,'rev-parse','HEAD')!==tip||git(cwd,'status','--porcelain'))throw Error('Incomplete initialization')
 return tip
}

export function checkWriter(cwd,event,base){
 checkBase(cwd,event,base)
 if(git(cwd,'rev-parse','HEAD')!==base||remoteTip(cwd)!==base){
  throw Error('Publication superseded, preserving the newer site')
 }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {GITHUB_REPOSITORY,GITHUB_REF,GITHUB_SHA,GITHUB_OUTPUT,RANA_START_SHA}=process.env
 if(GITHUB_REPOSITORY!=='citrus-13/hana-cinema'||GITHUB_REF!==ref)throw Error('Unexpected library origin')
 if(process.argv[2]==='prepare'){
  const sha=prepareBase(process.cwd(),GITHUB_SHA)
  console.log('Validated library base',sha,sha===GITHUB_SHA?'current':'advanced after queue')
  appendFileSync(GITHUB_OUTPUT,'sha='+sha+'\n')
 }else if(process.argv[2]==='verify')checkWriter(process.cwd(),GITHUB_SHA,RANA_START_SHA)
 else throw Error('Unknown catalog operation')
}
