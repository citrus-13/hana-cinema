import test from 'node:test'
import assert from 'node:assert/strict'
import {mediaOK,reviewedFile,reviewedFilm,sampled,onHold} from './rules.mjs'
const source='https://images-assets.nasa.gov/video/Planetary%20Defenders%20Full%20Documentary/Planetary%20Defenders%20Full%20Documentary~orig.mp4'
const smaller=source.replace('~orig','~large')
test('Official 4K and HD files are distinct, pinned to the same documentary',()=>{
 assert(mediaOK(source,'nasa')&&mediaOK(smaller,'nasa-hd'))
 assert.equal(reviewedFile(source).id,reviewedFile(smaller).id)
 assert(!mediaOK(smaller,'nasa')&&!mediaOK(source,'nasa-hd'))
 assert(!mediaOK(source+'?extra=1','nasa')&&!mediaOK(source.replace('https:','http:'),'nasa'))
 assert(sampled({url:source})&&!onHold(source))
})
test('Copied URLs do not authorize a new unreviewed title',()=>{
 const f={id:reviewedFile(source).id,title:'Not the film',credit:'NASA'}
 const eps=[{lines:[{provider:'nasa',url:source},{provider:'nasa-hd',url:smaller}]}]
 assert(!reviewedFilm(f,eps))
 assert(!reviewedFilm({...f,id:'a'},eps))
})
