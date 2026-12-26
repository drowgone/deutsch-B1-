import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('Android has no avatar tour or replay icon, while desktop keeps its guide',()=>{
  for(const path of ['android/src/main/assets/android.js','android/src/main/assets/phone-ui.js',
    'android/src/main/java/MainActivity.kt']){
    assert.doesNotMatch(read(path),/window\.phoneGuide|data-phone-guide|phone-guide\.(?:js|css)/);
  }
  assert.match(read('index.html'),/assets\/guide\.js/);
  assert.match(read('index.html'),/id="guide-replay"/);
});

test('first launch goes straight to pairing without waiting for a guide',async()=>{
  const source=read('android/src/main/assets/android.js');
  const enrollment=source.slice(source.indexOf('window.firstPhoneProfile ='));
  const controls=new Map(),opens=[];
  const element={
    setAttribute(){},showModal(){opens.push(this.id);},close(){},remove(){},
    querySelector(key){if(!controls.has(key))controls.set(key,{});return controls.get(key);}
  };
  const context={
    window:{},document:{hidden:false,body:{append(){}},createElement:()=>element},
    prompt:()=>JSON.stringify({paired:true}),
    localStorage:{getItem:()=>null,setItem(){}},idbGet:async()=>null,idbSet:async()=>true,
    BUILTIN_LESSONS:[],androidBase:'http://localhost',AbortSignal,setTimeout,openWifi(){},
    fetch:async url=>({ok:true,json:async()=>url.endsWith('phone-import')
      ?{entries:[{id:1,words:0,key:'one',kind:'base'}],profile:{state:{}}}:{id:1}})
  };
  vm.runInNewContext(enrollment,context);
  await context.window.firstPhoneProfile(false);
  assert.deepEqual(opens,['phone-welcome']);
  assert.equal(context.BUILTIN_LESSONS.length,1);
});
