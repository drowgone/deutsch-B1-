import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source=readFileSync(new URL('../android/src/main/assets/android.js',import.meta.url),'utf8');
const enrollment=source.slice(source.indexOf('window.firstPhoneProfile ='));
function fixture({guide, hasCache=false}){
  const controls=new Map(), opens=[], calls=[];
  const element={
    setAttribute(){},showModal(){opens.push(this.id);},close(){},remove(){},
    querySelector(key){if(!controls.has(key))controls.set(key,{});return controls.get(key);}
  };
  const lesson={id:1,title:'Erste Lektion'};
  const context={
    window:{phoneGuide:guide},document:{hidden:false,body:{append(){}},createElement:()=>element},
    prompt:()=>JSON.stringify({paired:true}),
    localStorage:{getItem:()=>hasCache?JSON.stringify([lesson]):null,setItem(){}},
    idbGet:async()=>null,idbSet:async()=>true,BUILTIN_LESSONS:[],androidBase:'http://localhost',
    AbortSignal,setTimeout,openWifi(){throw Error('Already paired');},
    fetch:async url=>{
      const query=url.split('?')[1];calls.push(query);
      return {ok:true,json:async()=>query==='phone-import'
        ?{entries:[{id:1,words:0,key:'one',kind:'base'}],profile:{state:{}}}:lesson};
    }
  };
  vm.runInNewContext(enrollment,context);
  return {result:context.window.firstPhoneProfile(hasCache),opens,calls,lessons:context.BUILTIN_LESSONS};
}

test('first-use guide completes or skips before enrollment starts and then import proceeds normally',async()=>{
  let continueOpen, shown=0;
  const guide={firstOpen:()=>{shown++;return new Promise(resolve=>{continueOpen=resolve;});}};
  const f=fixture({guide});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(shown,1);
  assert.deepEqual(f.opens,[]);
  assert.deepEqual(f.calls,[]);
  continueOpen();
  await f.result;
  assert.deepEqual(f.opens,['phone-welcome']);
  assert.deepEqual(f.calls,['phone-import','phone-lesson=one']);
  assert.equal(f.lessons.length,1);
});

test('an unavailable guide cannot block enrollment',async()=>{
  const f=fixture({guide:{firstOpen:async()=>{throw Error('Cannot render tutorial');}}});
  await f.result;
  assert.deepEqual(f.opens,['phone-welcome']);
  assert.equal(f.lessons.length,1);
});

test('upgrading an existing paired app does not interrupt startup with an automatic tour',async()=>{
  const f=fixture({guide:{firstOpen:()=>assert.fail('Unexpected onboarding')},hasCache:true});
  await f.result;
  assert.deepEqual(f.opens,[]);
  assert.deepEqual(f.calls,[]);
  assert.equal(f.lessons.length,1);
});
