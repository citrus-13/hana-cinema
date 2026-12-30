import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,chmodSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import test from 'node:test'
import {checkBase,prepareBase,checkWriter} from './queue-base.mjs'

test('A queued shallow checkout accepts one data-only publication, never code or a second writer',()=>{
 const tmp=mkdtempSync(join(tmpdir(),'rana-queue.noindex-'))
 const origin=join(tmp,'source'),local=join(tmp,'checkout')
 const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe'],
  env:{...process.env,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}}).trim()
 const write=(path,data)=>writeFileSync(join(origin,path),data)
 const commit=(author='github-actions[bot]',message='Refresh verified Rana catalog 2026-12-30-1946')=>{
  git(origin,'add','--','.')
  git(origin,'-c','user.name='+author,'-c','user.email=41898282+github-actions[bot]@users.noreply.github.com','commit','-m',message)
  return git(origin,'rev-parse','HEAD')
 }
 mkdirSync(origin)
 git(origin,'init','--initial-branch=main','--object-format=sha1')
 mkdirSync(join(origin,'items'))
 write('catalog.json','[]');write('index.html','A');write('items/0.json','{}');write('code.mjs','// inert')
 const event=commit('Test Author','Initial fixture')
 git(tmp,'clone','--depth=1',pathToFileURL(origin).href,local)
 assert.equal(git(local,'rev-parse','--is-shallow-repository'),'true')
 assert.equal(prepareBase(local,event),event)
 assert.throws(()=>checkWriter(local,event,undefined))
 assert.throws(()=>checkBase(local,'invalid',event))
 write('catalog.json','[1]');write('index.html','B');write('items/0.json','{"example":1}')
 const base=commit()
 assert.throws(()=>checkWriter(local,event,event))
 assert.equal(prepareBase(local,event),base)
 assert.equal(readFileSync(join(local,'index.html'),'utf8'),'B')
 assert.equal(git(local,'rev-parse','HEAD'),base)
 checkWriter(local,event,base)
 assert.throws(()=>prepareBase(local,event))
 write('catalog.json','[2]');write('index.html','C')
 const second=commit()
 assert.throws(()=>checkWriter(local,event,base))
 assert.throws(()=>checkBase(origin,event,second),/ancestry/)
 write('catalog.json','[3]');write('index.html','D');write('code.mjs','// changed')
 const code=commit()
 assert.throws(()=>checkBase(origin,second,code),/files or modes/)
 write('catalog.json','[4]');write('index.html','E')
 const human=commit('Test Author')
 assert.throws(()=>checkBase(origin,code,human),/publication/)
 write('catalog.json','[5]');write('index.html','F')
 chmodSync(join(origin,'index.html'),0o755)
 const mode=commit()
 assert.throws(()=>checkBase(origin,human,mode),/files or modes/)
 write('catalog.json','[6]')
 const incomplete=commit()
 assert.throws(()=>checkBase(origin,mode,incomplete),/Incomplete/)
 assert.throws(()=>prepareBase(local,base))
 assert.equal(git(local,'rev-parse','HEAD'),base)
})

test('The starting revision remains fixed for the publisher and caches prefer matching catalog bytes',()=>{
 const workflow=readFileSync(new URL('../workflows/rana.yml',import.meta.url),'utf8')
 const publish=readFileSync(new URL('./publish.sh',import.meta.url),'utf8')
 assert(workflow.indexOf('queue-base.mjs prepare')<workflow.indexOf('npm ci'))
 assert(workflow.includes('RANA_START_SHA: ${{ steps.publicBase.outputs.sha }}'))
 const versioned=workflow.split("rana-stage-v4-${{ hashFiles('catalog.json', 'items/*.json') }}-")
 assert.equal(versioned.length,4)
 assert(publish.includes('queue-base.mjs verify'))
 assert(publish.indexOf('queue-base.mjs verify')<publish.indexOf('git add --'))
 assert(!publish.includes('--force'))
})
