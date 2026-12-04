import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import '../assets/import-json.js';
const guard=globalThis.DeutschImportGuard;
const fixture=name=>readFileSync(new URL('../assets/'+name,import.meta.url),'utf8');

test('shipped lessons and word samples still import',()=>{
  const sample=guard.lessons(guard.parse(fixture('namunalar/dars.json'),'lesson'));
  assert.ok(sample[0].words.length>=3);
  assert.ok(guard.words(guard.parse(fixture('namunalar/sozlar.json'),'words')).length>=3);
  const bundled=fixture('base-lessons.js');
  const source=bundled.slice(bundled.indexOf('=')+1).trim().replace(/;$/,'');
  assert.equal(guard.lessons(guard.parse(source)).length,12);
});

test('valid vocabulary imports of more than 3000 entries remain supported',()=>{
  const word={de:'Weg',uz:'yo‘l'};
  assert.equal(guard.words(guard.parse(JSON.stringify(Array(3100).fill(word)),'words')).length,3100);
});

test('type and size limits are enforced before importing',()=>{
  assert.throws(()=>guard.lessons([{title:'Test',table:{headers:['a'],rows:[['a','b']]}}]),/table/);
  assert.throws(()=>guard.parse('x'.repeat(8*1024*1024+1)),/hajmi/);
  assert.throws(()=>guard.parse('['.repeat(27)+'0'+']'.repeat(27)),/chuqur/);
  assert.throws(()=>guard.parse('not JSON'),/formati/);
  assert.throws(()=>guard.parse(JSON.stringify({prototype:'reserved'})),/ruxsat/);
  assert.throws(()=>guard.words([{de:'Weg',uz:{text:'yo‘l'}}]),/oddiy matn/);
});

test('import discards unsupported fields and keeps lesson content as plain data',()=>{
  const [lesson]=guard.lessons([{title:'Maktab',scratchpad:{comment:'unused'},words:[{de:'Buch',uz:'kitob',extra:42}]}]);
  assert.deepEqual(lesson,{title:'Maktab',words:[{de:'Buch',uz:'kitob'}]});
  assert.throws(()=>guard.lessons([{title:'<b>Maktab</b>',summary:'Dars'}]),/oddiy matn/);
  assert.throws(()=>guard.lessons([{title:'Dars',video:{url:'https://example.org/movie'}}]),/YouTube/);
  const [withVideo]=guard.lessons([{title:'Dars',video:{url:'https://youtu.be/g0Zo17VXDAA'}}]);
  assert.equal(withVideo.video.url,'https://www.youtube.com/watch?v=g0Zo17VXDAA');
});

test('file checks actual UTF-8 JSON and accepts a normal file',async()=>{
  const good=new Blob(['{"title":"Dars","summary":"Oddiy matn"}'],{type:'application/octet-stream'});
  assert.equal((await guard.read(good,'lesson')).value.title,'Dars');
  const malformed=new Blob([new Uint8Array([0xc3,0x28])],{type:'application/json'});
  await assert.rejects(guard.read(malformed,'lesson'),/UTF-8/);
});
