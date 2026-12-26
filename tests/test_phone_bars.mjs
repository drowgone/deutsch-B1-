import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const s=readFileSync(new URL('../android/src/main/assets/phone-ui.js',import.meta.url),'utf8');
const a=s.indexOf('  function phoneBarScroll('),b=s.indexOf('  function phoneScrollFade(',a);
const decide=vm.runInNewContext(s.slice(a,b)+'\nphoneBarScroll;');
test('rails ignore tiny reversals, hide downward, and return upward',()=>{
  assert.equal(decide(false,100,115).tucked,false);
  assert.equal(decide(false,100,124).tucked,true);
  assert.equal(decide(true,200,187).tucked,true);
  assert.equal(decide(true,200,181).tucked,false);
  assert.equal(decide(true,200,54).tucked,false);
  assert.equal(decide(false,100,280,true).tucked,false);
});

test('scroll frame coalesces both rails and reads page height only after resize',()=>{
  const q=[], listeners={}, states=new Set(), framesPaused=[], bodyFlags=new Set();
  let heightReads=0, resize, offset=0, now=0;
  const make=(flags=new Set())=>({
    dataset:{motionView:'lessons'},classList:{
      add:key=>flags.add(key),remove:key=>flags.delete(key),contains:key=>flags.has(key),
      toggle(key,value){if(value)flags.add(key);else flags.delete(key);}
    },addEventListener(){},setAttribute(){}
  });
  const fade=make(states),topFlags=new Set(),bottomFlags=new Set();
  const top=make(topFlags),bottom=make(bottomFlags),body=make(bodyFlags);
  body.append=()=>{};
  const page={get scrollHeight(){heightReads++;return 1800},clientHeight:500,get scrollTop(){return offset}};
  const context=vm.createContext({
    reducePhoneMotion:{matches:true},innerHeight:700,restoringPlace:false,performance:{now:()=>now},
    get scrollY(){return offset;},
    document:{body,scrollingElement:page,createElement:()=>fade,addEventListener(){}},
    window:{addEventListener:(event,fn)=>{listeners[event]=fn;}},
    ResizeObserver:class {constructor(fn){resize=fn}observe(){}},
    requestAnimationFrame:callback=>{q.push(callback);return q.length;},
    setTimeout:cb=>{framesPaused.push(cb);return framesPaused.length;},clearTimeout(){}
  });
  const end=s.indexOf('  function animatePhonePane(',b);
  const attach=vm.runInContext(s.slice(a,end)+'\nphoneScrollFade;',context);
  attach(make(),top,bottom);
  q.shift()();assert.equal(heightReads,1);
  offset=100;now=8;
  listeners.scroll();listeners.scroll();listeners.scroll();
  assert.equal(q.length,1);
  q.shift()();
  assert.ok(bodyFlags.has('phone-scroll-active'));
  assert.ok(topFlags.has('phone-tucked')&&bottomFlags.has('phone-tucked'));
  assert.equal(heightReads,1);
  offset=70;now=16;listeners.scroll();q.shift()();
  assert.ok(!topFlags.has('phone-tucked'));
  assert.equal(heightReads,1);
  resize();q.shift()();assert.equal(heightReads,2);
  now=200;framesPaused.shift()();assert.ok(!bodyFlags.has('phone-scroll-active'));
});
