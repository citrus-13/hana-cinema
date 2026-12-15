// Only run in Actions. This creates a restorable copy of already-public JSON on the runner.
import {mkdirSync,writeFileSync,readFileSync,realpathSync,lstatSync} from 'node:fs'
import {join,resolve,sep} from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {readBase,validate} from './state.mjs'
import assert from 'node:assert/strict'
const env=process.env
assert(env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY==='citrus-13/hana-cinema'&&env.GITHUB_REF==='refs/heads/main')
const dir=realpathSync(env.RUNNER_TEMP)
assert(!dir.startsWith(process.cwd()+sep)&&dir!==process.cwd())
const target=join(dir,'rana-public')
mkdirSync(target);mkdirSync(join(target,'items'))
const current=readBase('.')
validate(current,current)
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
const commit=git('rev-parse','HEAD')
assert.equal(git('status','--porcelain','--','catalog.json','items'),'')
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const manifest={commit,publishedAt:current.catalog.publishedAt,films:current.catalog.films.length,files:{}}
for(const name of ['catalog.json',...Array.from('0123456789abcdef',c=>'items/'+c+'.json')]){
 assert(lstatSync(name).isFile()&&realpathSync(name)===resolve(name))
 const bytes=readFileSync(name)
 manifest.files[name]=sha(bytes)
 writeFileSync(join(target,name),bytes,{flag:'wx'})
 assert.equal(sha(readFileSync(join(target,name))),manifest.files[name])
}
const restored=readBase(target)
validate(restored,current);assert.deepEqual(restored,current)
writeFileSync(join(target,'manifest.json'),JSON.stringify(manifest,null,2))
console.log('Public catalog restore check passed',commit,manifest.films)
