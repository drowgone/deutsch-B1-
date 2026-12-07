import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../assets/study-transfer.js',import.meta.url),'utf8');

function setup({mobile=false,reduced=false,busy=false,hidden=false,tucked=false,barVisible=true}={}){
  const timers=new Map(), recorded=[], requests=[], answers=[], notices=[];
  let id=0;
  const frames=new Map(), attrs=new Map(), cache=new Map();
  const zoom=[],nativeMessages=[],fills=[];
  const context={setTransform(){},clearRect(){},beginPath(){},moveTo(){},quadraticCurveTo(){},closePath(){},
    createLinearGradient(){return {addColorStop(){}};},fill(rule){fills.push({rule,alpha:this.globalAlpha});}};
  let cardQueries=0;
  const page={getAttribute:()=>busy?'true':'false',getBoundingClientRect:()=>({top:-180,height:1600}),
    animate(frames,options){const entry={frames,options,cancelled:false};zoom.push(entry);return {cancel(){entry.cancelled=true;}};}};
  const bottom={classList:{contains:k=>tucked&&k==='phone-tucked'},dataset:{}};
  const phoneButton={getClientRects:()=>barVisible?[{}]:[],
    getBoundingClientRect:()=>({top:785,left:1070,width:85,height:50})};
  const sty=()=>({setProperty(key,value){this[key]=value;},getPropertyValue(key){return this[key]||'';},
    getPropertyPriority(){return '';},removeProperty(key){delete this[key];}});
  const cards=[60,500,950].map(left=>({isConnected:true,style:sty(),getContext:()=>context,
    getBoundingClientRect:()=>({left,top:330,right:left+180,bottom:450,width:180,height:120})
  }));
  const create=(tag)=>({tag,children:[],dataset:{},attributes:{},style:sty(),getContext:()=>context,
    append(...nodes){this.children.push(...nodes);},setAttribute(key,value){this.attributes[key]=value;},remove(){this.removed=true;}});
  const doc={hidden,documentElement:{classList:{contains:()=>false}},querySelectorAll:()=>{cardQueries++;return cards;},
    querySelector:sel=>sel==='#phone-tabs [data-link-indicator]'?phoneButton:null,addEventListener(k,f){attrs.set(k,f);},body:{append(el){recorded.push(el);}},
    getElementById:(id)=>id==='app-root'?page:
      id==='phone-tabs'?bottom:{getBoundingClientRect:()=>({top:10,left:1000,width:36,height:36})},
    createElement:create,createElementNS:create};
  const window={androidBase:mobile?'http://127.0.0.1:12345':undefined,devicePixelRatio:3,prompt:(key,body)=>nativeMessages.push([key,JSON.parse(body).action])};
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
    ready(){busy=false;},showBar(){barVisible=true;},get cardQueries(){return cardQueries;},bottom,zoom,nativeMessages,fills};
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
  const f=setup({mobile:true,busy:true,hidden:true});
  const id='12345678-1234-1234-aabc-000000000001';
  f.feedback.videoReceipt(id+':0');
  f.feedback.videoReceipt(id+':1');
  f.feedback.videoReceipt(id+':1');
  const kinds=f.feedback.profileKinds({state:{customLessons:[{id:1}]}},{state:{customLessons:[{id:2}]}});
  assert.equal(kinds.join(','),'lesson');
  f.feedback.receive(kinds);
  assert.equal(f.recorded.length,0);
  f.setHidden(false);f.ready();
  const readyWave = f.run(300);
  await new Promise(setImmediate);
  assert.equal(f.recorded[0].style['--transfer-x'],'1112.5px');
  assert.equal(f.recorded[0].style['--transfer-y'],'810px');
  const [veil]=f.recorded[0].children;
  assert.equal(veil.className,'study-transfer-veil');
  assert.equal(veil.tag,'canvas');
  assert.equal(f.recorded[0].children.length,1);
  assert.equal(veil.width,1440);
  f.frame(0);f.frame(250);
  assert.ok(f.fills.length>=4);
  assert.ok(f.fills.every(fill=>fill.rule==='evenodd' && fill.alpha>=0 && fill.alpha<=.13));
  assert.equal(f.cardQueries,0);
  assert.ok(f.cards.every(card=>!card.style.filter));
  assert.equal(f.zoom.length,0);
  assert.deepEqual(f.nativeMessages,[['deutsch-android','eco-zoom']]);
  assert.deepEqual(f.notices,[]);
  await f.run(1560);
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

test('Android reduced motion does not zoom the page or touch cards',async()=>{
  const f=setup({mobile:true,reduced:true});
  f.feedback.receive(['lesson']);
  assert.deepEqual(f.recorded[0].children.map(x=>x.className),['study-transfer-glint']);
  assert.equal(f.zoom.length,0);
  assert.equal(f.nativeMessages.length,0);
  assert.equal(f.cardQueries,0);
  await f.run(340);
});

test('Android starts at the bottom right without opening hidden navigation',async()=>{
  for(const options of [{tucked:true,barVisible:true},{tucked:false,barVisible:false}]){
    const f=setup({mobile:true,...options});
    f.feedback.receive(['video']);
    assert.equal(f.recorded.length,1);
    assert.equal(f.recorded[0].style['--transfer-x'],'1188px');
    assert.equal(f.recorded[0].style['--transfer-y'],'838px');
    assert.equal(f.bottom.dataset.ecoWave,undefined);
      await f.run(1560);
    assert.equal(f.notices[0].message,'Video qo‘shildi.');
  }
});
