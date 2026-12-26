import test from 'node:test'
import assert from 'node:assert/strict'
import {coveredParts,expectedRuntime,missingRow,numberedEpisode} from './backlog.mjs'

const x={id:'1234567',title:'海边小镇 第一季',year:'2022',tv:true,total:3,keys:new Set(['2']),cast:['张三','李四','张三']}
const row={subjectId:x.id,title:'海边小镇',year:x.year,kind:'剧集',actors:'张三 / 李四,王五',
 episodes:[{key:'1',title:'第01集'},{key:'2',title:'第2集'},{key:'3',title:'第03集完结'}]}

test('A complete original season needs title, subject, year, full sequence and two distinct credits',()=>{
 const candidate=missingRow(row,x)
 assert.equal(candidate.title,x.title)
 assert.deepEqual(candidate.episodes.map(e=>e.key),['1','3'])
 assert.equal(row.title,'海边小镇')
 for(const patch of [{subjectId:''},{year:'2021'},{actors:'张三,张三'},{actors:'小张三,李四'},{title:'海边小城'},
  {title:'海边小镇 第三季'},{episodes:row.episodes.slice(1)},{episodes:[row.episodes[0],row.episodes[0],row.episodes[2]]}]){
  assert.equal(missingRow({...row,...patch},x),undefined)
 }
 for(const change of [{title:'海边小镇 第二季'},{cast:undefined},{total:0},{total:4}])assert(!missingRow(row,{...x,...change}))
})
test('Keep explicit season matching strict, including normalized finale labels',()=>{
 for(const title of ['第03集','第3集已完结','第 03 集完结','第3集大结局','第３集','第3集：告别'])assert(numberedEpisode({key:'3',title},3))
 for(const title of ['第2集','第4集','第03集-04集','第3至4集','3+4','第3集—第4集'])assert(!numberedEpisode({key:'3',title},3))
 assert(!numberedEpisode({key:'2',title:'第02集完结'},3))
 assert(!numberedEpisode({key:'4',title:'第04集'},3))
 assert(!numberedEpisode({key:'2',title:'第03集：告别'},3))
 assert(!numberedEpisode({key:'2',title:'第2集完结：告别'},3))
 assert(!numberedEpisode({key:'2',title:'第2集大结局'},undefined))
 assert.equal(missingRow({...row,actors:'',title:x.title},x).episodes.length,2)
 assert.equal(missingRow({...row,title:x.title},{...x,keys:new Set(['1','2','3'])}),null)
})
test('Series artwork accepts only public TVmaze portrait paths',async()=>{
 const {poster}=await import('./rules.mjs')
 const url='https://static.tvmaze.com/uploads/images/medium_portrait/106/267340.jpg'
 assert.equal(poster(url),url)
 for(const bad of [url+'?s=1',url+'#test',url.replace('https:','http:'),url.replace('tvmaze.com','tvmaze.com.example'),url.replace('medium_portrait','other'),url.replace('/106/','/../')])assert.equal(poster(bad),'')
})

test('Recognize legacy adjacent double features without changing keys or conflating split episodes',()=>{
 for(const [key,title,parts] of [
  ['1-2','第01-02集',['1','2']],['第1718集','第17-18集',['17','18']],
  ['第2324集','第23-24集',['23','24']],['第0304集','第03-04集',['3','4']],
  ['第031集','第03-1集',['第031集']],['2','第2-3集',['2']],
  ['第0530集','第05-30集',['第0530集']],['第0304集','第03-04集预告',['第0304集']],
  ['49','第49集',['49']]
 ])assert.deepEqual(coveredParts({key,title}),parts)
})

test('Check runtime for curated follow-ups and preserve unrelated candidate rules',()=>{
 const film={id:'6860160',year:'2012',tv:false}
 const show={id:'2154324',year:'2006',tv:true}
 assert.equal(expectedRuntime(film,102*60),false)
 assert.equal(expectedRuntime(film,156*60),true)
 assert.equal(expectedRuntime(film,Infinity),false)
 assert.equal(expectedRuntime({...film,year:'2015'},102*60),true)
 assert.equal(expectedRuntime(show,16*60),false)
 assert.equal(expectedRuntime(show,48*60),true)
 assert.equal(expectedRuntime(show,88*60),true)
 assert.equal(expectedRuntime({...show,id:'123456789'},900),true)
})
