import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const ui=readFileSync(new URL('../android/src/main/assets/phone-ui.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../android/src/main/assets/phone-glass.css',import.meta.url),'utf8');
const motion=ui.slice(ui.indexOf('  const pullThreshold'),ui.indexOf('  function mountSpeechBar'));
function fixture(reduced=false){
  let syncs=0, next=0, release, prevented=0;
  const waves=[];
  const timers=new Map(), frames=new Map(), events={};
  const element=()=>{
    const values=new Map(), classes=new Set();
    const label={textContent:''};
    return {style:{setProperty:(key,value)=>values.set(key,value),removeProperty:key=>values.delete(key)},
      value:key=>values.get(key),classList:{contains:key=>classes.has(key),toggle:(key,on)=>on?classes.add(key):classes.delete(key)},
      querySelector:()=>label,label,dataset:{motionView:'lessons'},contains:()=>false,
      append(){},setAttribute(){},getBoundingClientRect:()=>({bottom:86})};
  };
  const root=element(), header=element(), sub=element(), bottom=element(), speech=element(), body=element(), looking=element();
  body.append=e=>{looking.status=e;};
  header.append=e=>{looking.shortcut=e;};
  const target={closest:()=>null,parentElement:root};
  root.contains=e=>e===target;
  const viewport={scrollTop:0};
  const document={body,scrollingElement:viewport,querySelector:()=>null,getElementById:()=>speech,
    addEventListener:(key,value)=>{events[key]=value;}};
  const context={document,window:{addEventListener:document.addEventListener,studyTransferFeedback:{videoCheckpoint:()=>null,completedLargeVideo:()=>false,afterPull:kinds=>waves.push({kinds,hidden:looking.status.hidden,shift:shifts()[0]})}},element,icon:name=>name,reducePhoneMotion:{matches:reduced},
    getComputedStyle:()=>({overflowY:'visible',overflowX:'visible'}),
    requestAnimationFrame:fn=>{frames.set(++next,fn);return next;},cancelAnimationFrame:id=>{frames.delete(id);},
    setTimeout:(fn,ms)=>{timers.set(++next,{fn,ms});return next;},clearTimeout:id=>{timers.delete(id);},
    profileSync:{refreshPhone(){syncs++;return new Promise(resolve=>{release=resolve;});}}};
  vm.runInNewContext(motion+'\nmountPhoneRefresh',context)(root,header,sub,bottom);
  const touch=(y,x=20)=>({identifier:2,clientX:x,clientY:y});
  const shifts=()=>[root,sub,bottom,speech,header].map(e=>e.value('translate'));
  function flushFrames(n=1){while(n--){const q=[...frames.values()];frames.clear();q.forEach(f=>f());}}
  return {looking,shifts,events,viewport,waves,flushFrames,prevented:()=>prevented,release:(status,waveKinds)=>release({status,waveKinds}),syncs:()=>syncs,
    start:()=>events.touchstart({touches:[touch(0)],target}),
    move:(y,x)=>{events.touchmove({touches:[touch(y,x)],cancelable:true,preventDefault:()=>prevented++});flushFrames();},
    end:()=>events.touchend({changedTouches:[touch(120)]}),
    timer:ms=>{const item=[...timers].find(([,v])=>v.ms===ms);assert.ok(item,ms);timers.delete(item[0]);item[1].fn();}};
}
test('the study rail, page, bottom tabs and captions follow the pull; the header never moves',async()=>{
  const f=fixture();
  f.start();
  f.move(145);
  assert.equal(f.looking.status.dataset.phase,'pull');
  assert.equal(f.looking.status.value('--phone-refresh-top'),'86px');
  const releasePosition=f.shifts()[0];
  assert.match(releasePosition,/^0 \d/);
  assert.equal(f.prevented(),1);
  assert.deepEqual(f.shifts(),Array(4).fill(f.shifts()[0]).concat(undefined));
  f.end();
  assert.equal(f.syncs(),1);
  assert.equal(f.looking.status.dataset.phase,'loading');
  assert.equal(f.shifts()[0],releasePosition);
  f.flushFrames(1);
  assert.equal(f.shifts()[0],releasePosition);
  f.flushFrames(1);
  assert.deepEqual(f.shifts(),['0 100px','0 100px','0 100px','0 100px',undefined]);
  f.release('updated',['lesson']);f.timer(600);
  await new Promise(setImmediate);
  assert.equal(f.looking.status.dataset.phase,'result');
  f.timer(420);
  assert.equal(f.looking.status.dataset.phase,'closing');
  assert.deepEqual(f.shifts(),Array(5).fill(undefined));
  assert.deepEqual(f.waves,[]);
  f.timer(320);
  assert.equal(f.looking.status.hidden,true);
  assert.deepEqual(f.waves,[]);
  f.flushFrames(1);
  assert.equal(f.waves[0].kinds.join(','),'lesson');
  assert.equal(f.waves[0].hidden,true);
  assert.equal(f.waves[0].shift,undefined);
});
test('a short pull settles without syncing; offline state opens no second sync',async()=>{
  const f=fixture();
  f.start();f.move(45);f.end();
  f.flushFrames(3);f.timer(320);
  assert.equal(f.syncs(),0);
  assert.equal(f.looking.status.hidden,true);
  assert.deepEqual(f.shifts(),Array(5).fill(undefined));
  f.start();f.move(155);f.end();f.flushFrames(2);
  f.release('offline');f.timer(600);
  await new Promise(setImmediate);
  assert.equal(f.looking.status.dataset.phase,'offline');
  assert.match(f.looking.status.label.textContent,/ulanmagan/);
  f.start();f.move(155);f.end();
  assert.equal(f.syncs(),1);
  f.timer(1250);f.timer(320);
  assert.equal(f.looking.status.hidden,true);
});
test('pull indicator is transparent and clipped at the panel edge',()=>{
  const block=css.match(/\.phone-pull-refresh\s*\{([^}]+)\}/)?.[1];
  assert.ok(block);
  assert.match(block,/overflow:hidden/);
  assert.doesNotMatch(block,/(?:background|box-shadow|border-radius)\s*:/);
});

test('loading uses three theme-colored beads and supports reduced motion',()=>{
  assert.match(ui,/phone-refresh-pulse" aria-hidden="true"><i><\/i><i><\/i><i><\/i>/);
  assert.match(css,/\.phone-refresh-pulse\s*\{[^}]*var\(--liquid-accent/);
  assert.match(css,/@media \(prefers-reduced-motion:reduce\)\s*\{[^}]+\}[^}]+\.phone-refresh-pulse i \{animation:none;/);
  const f=fixture();f.start();f.move(105);
  assert.equal(f.looking.status.dataset.armed,'false');
  f.move(150);
  assert.equal(f.looking.status.dataset.armed,'true');
});

test('accessible sync shortcut and small swipe never play the camera wave',async()=>{
  const shortcut=fixture();
  shortcut.looking.shortcut.onclick();
  shortcut.release('updated',['lesson']);shortcut.timer(600);
  await new Promise(setImmediate);
  shortcut.timer(420);shortcut.timer(320);shortcut.flushFrames(1);
  assert.equal(shortcut.waves.length,0);
  const small=fixture();
  small.start();small.move(155);small.end();small.flushFrames(2);
  small.release('updated',[]);small.timer(600);
  await new Promise(setImmediate);
  small.timer(420);small.timer(320);small.flushFrames(1);
  assert.equal(small.waves.length,0);
});
