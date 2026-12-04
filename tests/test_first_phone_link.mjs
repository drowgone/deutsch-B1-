import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

test('first phone import opens the library without a Movie catalog or guide button', async () => {
  const source=readFileSync(new URL('../android/src/main/assets/android.js', import.meta.url),'utf8');
  const code=source.slice(source.indexOf('window.firstPhoneProfile ='));
  const controls=new Map();
  const welcome={
    setAttribute(){}, showModal(){}, close(){this.closed=true;}, remove(){this.removed=true;},
    querySelector(q){if(!controls.has(q))controls.set(q,{});return controls.get(q);}
  };
  const lesson={id:1,title:'Erste Lektion'};
  const calls=[];
  const context={
    window:{}, document:{hidden:false,body:{append(){}},createElement:()=>welcome},
    prompt:()=>JSON.stringify({paired:true,catalogCount:-1}),
    localStorage:{getItem:()=>null,setItem(){}},
    idbGet:async()=>null,idbSet:async()=>true,BUILTIN_LESSONS:[],androidBase:'http://localhost',
    AbortSignal,setTimeout,openWifi(){throw Error('Already paired');},
    fetch:async url=>{
      const query=url.split('?')[1];calls.push(query);
      return {ok:true,json:async()=>query==='phone-import'
        ?{entries:[{id:1,words:0,key:'one',kind:'base'}],profile:{state:{}}}:lesson};
    }
  };
  vm.runInNewContext(code,context);
  const result=await context.window.firstPhoneProfile(false);
  assert.equal(result.state.customLessons.length,0);
  assert.equal(context.BUILTIN_LESSONS[0],lesson);
  assert.deepEqual(calls,['phone-import','phone-lesson=one']);
  assert.equal(welcome.closed,true);
  assert.equal(welcome.removed,true);
  assert.doesNotMatch(welcome.innerHTML,/Qanday ulanaman|Kutubxonani ochish/);
});
