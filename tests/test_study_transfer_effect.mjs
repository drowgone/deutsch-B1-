import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../assets/study-transfer.js',import.meta.url),'utf8');

function setup({mobile=false,reduced=false}={}){
  const timers=new Map(), recorded=[], requests=[], answers=[], notices=[];
  let id=0;
  const moves=[];
  const cards=[60,500,950].map(left=>({
    getBoundingClientRect:()=>({left,top:330,right:left+180,bottom:450,width:180,height:120}),
    animate(frames,options){moves.push({left,frames,options});return {cancel(){}};}
  }));
  const doc={hidden:false,querySelectorAll:()=>cards,addEventListener(){},body:{append(el){recorded.push(el);}},
    getElementById:()=>({getBoundingClientRect:()=>({top:10,left:1000,width:36,height:36})}),
    createElement:()=>({children:[],dataset:{},style:{setProperty(key,value){this[key]=value;}},
      append(el){this.children.push(el);},setAttribute(){},remove(){this.removed=true;}})};
  vm.runInNewContext(src,{
    window:{androidBase:mobile?'http://127.0.0.1:12345':undefined},location:{protocol:'http:',hostname:'127.0.0.1'},
    document:doc,innerWidth:1200,innerHeight:850,matchMedia:()=>({matches:reduced}),AbortSignal,
    showToast(message,type){notices.push({message,type,removed:recorded.at(-1)?.removed});},
    async fetch(url,opts){requests.push([url,opts]);return {ok:true,json:async()=>answers.shift()};},
    setTimeout(fn,ms){timers.set(++id,{fn,ms});return id;},clearTimeout(key){timers.delete(key);}
  });
  async function run(ms){
    const item=[...timers].find(([,job])=>job.ms===ms);
    assert.ok(item,`Expected timer at ${ms}`);
    timers.delete(item[0]);await item[1].fn();await new Promise(setImmediate);
  }
  return {recorded,requests,answers,run,timers,moves,notices};
}

test('one desktop animation at a time with distinct water and light effects; no false positive at startup',async()=>{
  const f=setup();
  f.answers.push({cursor:'epoch:4',directions:[]});
  await f.run(0);
  assert.equal(f.recorded.length,0);
  f.answers.push({cursor:'epoch:6',directions:['receive','send','other'],receivePolicy:'content-v2',received:['lesson']});
  await f.run(900);
  assert.equal(f.requests[1][0],'/api/study-transfer?since=epoch%3A4');
  assert.equal(f.recorded.length,1);
  assert.deepEqual(f.recorded[0].children.map(x=>x.className),[
    'study-transfer-glass-wave','study-transfer-wake','study-transfer-wake','study-transfer-wake']);
  assert.equal(f.moves.length,3);
  assert.ok(f.moves[1].options.delay < f.moves[0].options.delay);
  assert.ok(f.moves[2].options.delay < f.moves[1].options.delay);
  assert.equal(f.recorded[0].style['--transfer-x'],'1018px');
  assert.equal(f.recorded[0].style['--transfer-y'],'28px');
  assert.ok(parseFloat(f.recorded[0].style['--transfer-diameter']) > 3100);
  assert.deepEqual(f.notices,[]);
  assert.equal(f.moves[1].options.composite,'add');
  f.answers.push({cursor:'epoch:7',directions:['receive'],receivePolicy:'content-v2',received:['video','external']});
  await f.run(900);
  assert.equal(f.recorded.length,1);
  assert.deepEqual(f.notices,[]);
  await f.run(2220);
  assert.deepEqual(f.notices,[{message:'Dars, video qo‘shildi.',type:'success',removed:true}]);
  assert.equal(f.recorded[0].removed,true);
  assert.equal(f.recorded[1].dataset.direction,'send');
  assert.deepEqual(f.recorded[1].children.map(x=>x.className),['study-transfer-flow','study-transfer-glint']);
  await f.run(1150);
  assert.equal(f.recorded[1].removed,true);
});
test('Android never polls for platform animation and reduced motion skips large layers',async()=>{
  assert.equal(setup({mobile:true}).timers.size,0);
  const f=setup({reduced:true});
  f.answers.push({cursor:'epoch:1',directions:['receive'],receivePolicy:'content-v1'});
  await f.run(0);
  assert.deepEqual(f.recorded[0].children.map(x=>x.className),['study-transfer-glint']);
  assert.equal(f.moves.length,0);
  assert.deepEqual(f.notices,[]);
  await f.run(340);
  assert.equal(f.notices[0].message,'Ma’lumot qo‘shildi.');
});

test('old server signals cannot make routine receives show a large wave',async()=>{
  const f=setup();
  f.answers.push({cursor:'old:7',directions:['receive']});
  await f.run(0);
  assert.equal(f.recorded.length,0);
});
