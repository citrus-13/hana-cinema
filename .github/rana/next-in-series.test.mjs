import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recommendNext} from '../../next-in-series.mjs';

const today='2026-12-17';
const real=JSON.parse(readFileSync(new URL('../../catalog.json',import.meta.url))).films;
const f=(id,title,over={})=>({id,title,year:'2018',kind:'剧集',verified:1,episodeCount:8,actors:'某演员',...over});
const n=(current,candidates)=>recommendNext(current,[current,...candidates],today);
test('adjacent Chinese and English season markers, converts larger ordinals',()=>{
 const a=f('a','小镇故事 第九季'), b=f('b','小镇故事 第10季',{year:'2019'});
 assert.deepEqual(n(a,[b]),{item:b,label:'下一季'});
 assert.equal(n(f('x','Testing Show Season 2'),[f('y','Testing Show S03')]).item.id,'y');
});
test('single-part starting title requires later year and shared cast',()=>{
 const a=f('a','小镇故事'), b=f('b','小镇故事第二季',{year:'2019'});
 assert.equal(n(a,[b]).item.id,'b');
 assert.equal(n(a,[{...b,actors:'另一位'}]),null);
});
test('no gaps, unrelated spinoffs, category mismatches, blocked or future entries',()=>{
 const a=f('a','小镇故事 第一季');
 assert.equal(n(a,[f('b','小镇故事 第三季'),f('c','小镇故事：衍生 第二季'),f('d','小镇故事 第二季',{kind:'电影'})]),null);
 for(const opts of [{failed:true},{verified:0},{premiere:'2027-01-03'},{year:'2027'}]){
   assert.equal(n(a,[f('e','小镇故事 第二季',opts)]),null);
 }
});
test('ambiguous matches hidden; duplicated same verified subject chooses stronger listing',()=>{
 const a=f('a','小镇故事 第一季'), b=f('b','小镇故事 第二季'), c=f('c','小镇故事 第二季',{verified:2});
 assert.equal(n(a,[b,c]),null);
 assert.equal(n(a,[{...b,subjectId:'10'},{...c,subjectId:'10'}]).item.id,'c');
});
test('verified release order for established movie series; feature points to a different catalog title',()=>{
 for(const [title,expected] of [
  ['教父','教父2'],['指环王1：护戒使者','指环王2：双塔奇兵'],['哈利波特与魔法石','哈利·波特与密室'],['流浪地球','流浪地球2'],
 ]){
   const current=real.find(x=>x.title===title);
   assert.equal(recommendNext(current,real,today)?.item.title,expected);
   assert.equal(recommendNext(current,real,today)?.label,'下一部');
 }
 assert.equal(recommendNext(real.find(x=>x.title==='教父3'),real,today),null);
});
test('real episodic catalog fixture',()=>{
 const a=real.find(x=>x.title==='克拉克森的农场 第一季');
 assert.equal(recommendNext(a,real,today)?.item.title,'克拉克森的农场 第二季');
});
test('inferred movies require ascending part, later release and an actor link',()=>{
 const a=f('a','小镇故事1',{kind:'电影',episodeCount:1});
 const b=f('b','小镇故事2：续章',{kind:'电影',episodeCount:1,year:'2020'});
 assert.equal(n(a,[b]).item.id,'b');
 assert.equal(n(a,[{...b,actors:'无关演员'}]),null);
});

test('next movie uses release order, skips spinoffs and never jumps over a missing installment',()=>{
 const movie=id=>f(id,'电影',{doubanId:id,kind:'电影',episodeCount:1});
 for(const [a,b,c] of [['26260853','25728006','26631790'],['1866479','10741834','24773958'],
   ['26336252','30433455','30433456'],['3878157','25788426','33450426']]){
   const spinoff=movie('27163278');
   assert.equal(n(movie(a),[spinoff,movie(c),movie(b)]).item.id,b);
   assert.equal(n(movie(b),[spinoff,movie(c)]).item.id,c);
   assert.equal(n(movie(a),[spinoff,movie(c)]),null);
 }
});
