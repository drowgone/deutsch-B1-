import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../assets/study-transfer.js',import.meta.url),'utf8');

function setup({mobile=false,reduced=false,busy=false,hidden=false,tucked=false,barVisible=true}={}){
  const timers=new Map(), recorded=[], requests=[], answers=[], notices=[];
  let id=0;
  const frames=new Map(), attrs=new Map(), cache=new Map();
  let draws=0;
  const context={setTransform(){},clearRect(){},beginPath(){},moveTo(){},quadraticCurveTo(){},closePath(){},stroke(){draws++;}};
  const bottom={classList:{contains:k=>tucked&&k==='phone-tucked'},dataset:{}};
  const phoneButton={getClientRects:()=>barVisible?[{}]:[],
    getBoundingClientRect:()=>({top:785,left:1070,width:85,height:50})};
  const sty=()=>({setProperty(key,value){this[key]=value;},getPropertyValue(key){return this[key]||'';},
    getPropertyPriority(){return '';},removeProperty(key){delete this[key];}});
  const cards=[60,500,950].map(left=>({isConnected:true,style:sty(),
    getBoundingClientRect:()=>({left,top:330,right:left+180,bottom:450,width:180,height:120})
  }));
  const create=(tag)=>({tag,children:[],dataset:{},attributes:{},style:sty(),getContext:()=>context,
    append(...nodes){this.children.push(...nodes);},setAttribute(key,value){this.attributes[key]=value;},remove(){this.removed=true;}});
  const doc={hidden,documentElement:{classList:{contains:()=>false}},querySelectorAll:()=>cards,
    querySelector:sel=>sel==='#phone-tabs [data-link-indicator]'?phoneButton:null,addEventListener(k,f){attrs.set(k,f);},body:{append(el){recorded.push(el);}},
    getElementById:(id)=>id==='app-root'?{getAttribute:()=>busy?'true':'false'}:
      id==='phone-tabs'?bottom:{getBoundingClientRect:()=>({top:10,left:1000,width:36,height:36})},
    createElement:create,createElementNS:create};
  const window={androidBase:mobile?'http://127.0.0.1:12345':undefined,devicePixelRatio:3};
  vm.runInNewContext(src,{
    window,location:{protocol:'http:',hostname:'127.0.0.1'},
    document:doc,innerWidth:1200,innerHeight:850,matchMedia:()=>({matches:reduced}),AbortSignal,
    getComputedStyle:()=>({filter:'none'}),
    requestAnimationFrame(fn){frames.set(++id,fn);return id;},cancelAnimationFrame(id){frames.delete(id);},
    sessionStorage:{getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v)},
    showToast(message,type){notices.push({message,type,removed:recorded.at(-1)?.removed});},
    async fetch(url,opts){requests.push([url,opts]);return {ok:true,json:async()=>answers.shift()};},
    setTimeout(fn,ms){timers.set(++id,{fn,ms});return id;},clearTimeout(key){timers.delete(key);}
  });
  async function run(ms){
    const item=[...timers].find(([,job])=>job.ms===ms);
    assert.ok(item,`Expected timer at ${ms}`);
    timers.delete(item[0]);await item[1].fn();await new Promise(setImmediate);
  }
  function frame(ms){const [key,f]=frames.entries().next().value;frames.delete(key);f(ms);}
  return {recorded,requests,answers,run,timers,cards,notices,frame,feedback:window.studyTransferFeedback,
    setHidden(value){doc.hidden=value;attrs.get('visibilitychange')?.();},
    ready(){busy=false;},showBar(){barVisible=true;},get draws(){return draws;},bottom};
}

test('desktop renders organic glass for receiving and ignores sending',async()=>{
  const f=setup();
  f.answers.push({cursor:'epoch:4',directions:[]});
  await f.run(0);
  assert.equal(f.recorded.length,0);
  f.answers.push({cursor:'epoch:6',directions:['receive','send','other'],receivePolicy:'content-v2',received:['lesson']});
  await f.run(900);
  assert.equal(f.requests[1][0],'/api/study-transfer?since=epoch%3A4');
  assert.equal(f.recorded.length,1);
  assert.deepEqual(f.recorded[0].children.map(x=>x.className),[
    'study-transfer-glass',undefined]);
  const wave=f.recorded[0].children[1], rim=wave.children[1].children[1];
  f.frame(0);f.frame(250);
  assert.match(f.cards[2].style.filter,/eco-liquid-1-card-2/);
  assert.equal(f.cards[2].style.transform,undefined);
  assert.equal(f.cards[0].style.filter,undefined);
  const filter=wave.children[0].children[4];
  assert.ok(Number(filter.children[4].attributes.scale)>0);
  const initial=filter.children[2].attributes.dy;
  const passing=rim.attributes.d;
  assert.match(passing,/^M.*Q.*Z$/);
  f.frame(310);
  assert.notEqual(filter.children[2].attributes.dy,initial);
  assert.notEqual(rim.attributes.d,passing);
  assert.equal(wave.children[0].children[1].children[0].attributes['stop-color'],'white');
  f.frame(600);
  assert.equal(f.cards[2].style.filter,undefined);
  assert.equal(f.recorded[0].style['--transfer-x'],'1018px');
  assert.equal(f.recorded[0].style['--transfer-y'],'28px');
  assert.ok(parseFloat(f.recorded[0].style['--transfer-diameter']) > 3100);
  assert.deepEqual(f.notices,[]);
  f.answers.push({cursor:'epoch:7',directions:['receive'],receivePolicy:'content-v2',received:['video','external']});
  await f.run(900);
  assert.equal(f.recorded.length,1);
  assert.deepEqual(f.notices,[]);
  await f.run(2220);
  assert.deepEqual(f.notices,[{message:'Dars, video qo‘shildi.',type:'success',removed:true}]);
  assert.equal(f.recorded[0].removed,true);
  assert.equal(f.recorded.length,1);
});
test('Android never polls for platform animation and reduced motion skips large layers',async()=>{
  assert.equal(setup({mobile:true}).timers.size,0);
  const f=setup({reduced:true});
  f.answers.push({cursor:'epoch:1',directions:['receive'],receivePolicy:'content-v1'});
  await f.run(0);
  assert.deepEqual(f.recorded[0].children.map(x=>x.className),['study-transfer-glint']);
  assert.ok(f.cards.every(card=>!card.style.filter));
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

test('Android animates downloaded content from Wi-Fi; receipt is announced once',async()=>{
  const f=setup({mobile:true,busy:true,hidden:true,tucked:true,barVisible:false});
  const id='12345678-1234-1234-aabc-000000000001';
  f.feedback.videoReceipt(id+':0');
  f.feedback.videoReceipt(id+':1');
  f.feedback.videoReceipt(id+':1');
  const kinds=f.feedback.profileKinds({state:{customLessons:[{id:1}]}},{state:{customLessons:[{id:2}]}});
  assert.equal(kinds.join(','),'lesson');
  f.feedback.receive(kinds);
  assert.equal(f.recorded.length,0);
  f.setHidden(false);f.ready();
  await f.run(300);
  assert.equal(f.recorded.length,0);
  f.showBar();
  const readyWave = f.run(300);
  await new Promise(setImmediate);
  assert.equal(f.recorded[0].style['--transfer-x'],'1112.5px');
  assert.equal(f.recorded[0].style['--transfer-y'],'810px');
  assert.equal(f.bottom.dataset.ecoWave,'');
  assert.deepEqual(f.recorded[0].children.map(x=>x.tag),['canvas','http://www.w3.org/2000/svg']);
  assert.equal(f.recorded[0].children[0].width,1500);
  let bent=false;
  for(let t=0;t<=550;t+=16) {
    f.frame(t);
    const count=f.cards.filter(card=>card.style.filter).length;
    assert.ok(count<=1);
    bent ||= count===1;
  }
  assert.ok(f.draws>0);
  assert.ok(bent);
  for(const t of [620,680,740,800]) f.frame(t);
  assert.ok(f.cards.every(card=>!card.style.filter));
  assert.deepEqual(f.notices,[]);
  await f.run(1740);
  await readyWave;
  assert.equal(f.bottom.dataset.ecoWave,undefined);
  assert.deepEqual(f.notices,[{message:'Dars, video qo‘shildi.',type:'success',removed:true}]);
  assert.equal(f.requests.length,0);
});
test('Android does not treat theme/progress changes or deletes as downloads',()=>{
  const f=setup({mobile:true});
  assert.equal(f.feedback.profileKinds({state:{customLessons:[{id:1}]}},
    {state:{customLessons:[],themeMode:'dark',studyStats:{time:5}}}).length,0);
});
