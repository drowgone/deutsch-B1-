import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../assets/study-stats.js',import.meta.url),'utf8');
const helpers=source.slice(source.indexOf('  const displayPhoneName'),source.indexOf('  let phoneName='));
const {phoneSection,groupedPhoneTimes}=vm.runInNewContext(helpers+'\n({phoneSection,groupedPhoneTimes})');
test('old repeated installation IDs for the same named phone become one row per page',()=>{
  const rows=new Map([
    ['phone:dashboard:id1',{ms:614000,deviceName:'CMF by Nothing Phone 2 Pro'}],
    ['phone:dashboard:id2',{ms:527000,deviceName:'  CMF by Nothing Phone 2 Pro  '}],
    ['phone:dashboard:id3',{ms:138000,deviceName:'CMF BY NOTHING PHONE 2 PRO'}],
    ['phone:movie:id1',{ms:567000,deviceName:'CMF by Nothing Phone 2 Pro'}],
    ['dashboard',{ms:123000}]
  ]);
  const groups=groupedPhoneTimes(rows,new Map());
  assert.equal(groups.length,2);
  assert.equal(groups.find(r=>r.tab==='dashboard').ms,1279000);
  assert.equal(groups.reduce((n,r)=>n+r.ms,0),1846000);
});
test('a renamed device has new rows without rewriting its historical device label',()=>{
  const old=phoneSection('lessons','same-phone','Old name');
  const renamed=phoneSection('lessons','same-phone','Yangi: telefon');
  assert.notEqual(old,renamed);
  assert.equal(renamed.split(':').length,4);
  const groups=groupedPhoneTimes(new Map([
    [old,{ms:360000,deviceName:'Old name'}],
    [renamed,{ms:420000,deviceName:'Yangi: telefon'}],
  ]),new Map());
  assert.equal(groups.length,2);
  assert.equal(groups.find(r=>r.label==='Old name').ms,360000);
  assert.equal(groups.find(r=>r.label==='Yangi: telefon').ms,420000);
});
