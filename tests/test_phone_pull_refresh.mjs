import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source=readFileSync(new URL('../assets/profile-sync.js',import.meta.url),'utf8');
const wifi=readFileSync(new URL('../assets/wifi.js',import.meta.url),'utf8');
const probe=wifi.slice(wifi.indexOf('async function probePhoneEco'),wifi.indexOf('let checkingLink;'));
const ui=readFileSync(new URL('../android/src/main/assets/phone-ui.js',import.meta.url),'utf8');

async function phone({paired=true,wifi=true,connected=true,fetchProfile,initialOutbox=false,manualStatus,clockStep=0,feedback}={}){
  const state={activeTab:'vocab',customWords:[],customLessons:[],favoriteWords:[]};
  const base=[];
  const calls=[];
  let journal,rendered=0,saved,oldOutbox=initialOutbox,now=0;
  const remote={state:{activeTab:'lessons',customWords:[{id:'desktop'}],customLessons:[{id:2}],favoriteWords:['phone']},
    baseLessons:[{id:1}]};
  const ctx={
    window:{androidBase:'http://127.0.0.1:23456/protected',studyTransferFeedback:feedback,addEventListener(){}},
    document:{addEventListener(){},hidden:false},
    location:{protocol:'http:',hostname:'127.0.0.1'},
    Blob,AbortSignal,crypto,performance,clearTimeout,setInterval(){},
    Date:clockStep ? {now(){now+=clockStep;return now;}} : Date,
    setTimeout(fn,ms){if(ms===250||ms===500||ms===1000)return setTimeout(fn,0);},
    replacingProfile:false,state,BUILTIN_LESSONS:base,
    prompt(_,json){const {action}=JSON.parse(json);calls.push(action);return JSON.stringify({paired,wifi,...manualStatus?.(action)});},
    async fetch(url,options){
      if(options.method==='HEAD'){calls.push('HEAD');return {ok:connected,status:connected?204:503};}
      if(options.method==='POST'){
        calls.push(['POST',JSON.parse(options.body).changes]);
        return {ok:true,json:async()=>({})};
      }
      calls.push('GET');
      assert.ok(url.endsWith('/api/study-profile') || url.endsWith('?first-phone-profile'));
      if(oldOutbox){oldOutbox=false;return {ok:false,status:503};}
      return {ok:true,json:async()=>fetchProfile?await fetchProfile():remote};
    },
    localStorage:{setItem(k,v){assert.equal(k,'phone-base-lessons-v1');assert.deepEqual(JSON.parse(v),remote.baseLessons);}},
    studyStats:{flush(){}}, getAllWords:()=>state.customWords,
    async persistImportRecovery(v){saved=structuredClone(v);return true;},
    rebuildFastSets(){calls.push('index');},applyTheme(){},reconcileLibrary(){},
    render(opts){assert.equal(opts.keepScroll,true);rendered++;}
  };
  const sync=vm.runInNewContext(probe+source+'\nprofileSync',ctx);
  const write=async x=>{journal=structuredClone(x);return true;};
  await sync.start({state},{baseline:{state}},write,{state});
  sync.activate({state});
  calls.length=0;
  return {sync,state,base,calls,remote,get journal(){return journal;},get rendered(){return rendered;},get saved(){return saved;}};
}

test('pushes phone edits, waits for the Eco acknowledgement, then updates the current tab',async()=>{
  const p=await phone({initialOutbox:true});
  p.state.favoriteWords.push('phone');
  assert.equal((await p.sync.refreshPhone()).status,'updated');
  assert.deepEqual(p.calls.slice(0,3),['library','HEAD','sync-profile']);
  assert.deepEqual(p.calls[3],['POST',[{path:['state','favoriteWords'],before:[],value:['phone']}]]);
  assert.deepEqual(p.calls.slice(4),['GET','GET','index','sync-status']);
  assert.equal(p.rendered,1);
  assert.equal(p.saved.activeTab,'vocab');
  assert.deepEqual(p.base,[{id:1}]);
  assert.deepEqual(p.saved.customWords,[{id:'desktop'}]);
  assert.deepEqual(p.saved.customLessons,[{id:2}]);
  assert.deepEqual(p.journal.baseline.state.favoriteWords,['phone']);
});

test('unpaired, no Wi-Fi and unreachable Eco never upload or download a profile',async()=>{
  for(const [options,status,actions] of [
    [{paired:false},'unpaired',['library']],
    [{wifi:false},'offline',['library']],
    [{connected:false},'offline',['library','HEAD']]
  ]){
    const p=await phone(options);
    p.state.favoriteWords.push('local');
    assert.equal((await p.sync.refreshPhone()).status,status);
    assert.deepEqual(p.calls,actions);
    assert.deepEqual(p.state.favoriteWords,['local']);
    assert.equal(p.rendered,0);
  }
});

test('concurrent refreshes share one request; an edit during pull is uploaded instead of overwritten',async()=>{
  let release, began, pull=0;
  const started=new Promise(resolve=>{began=resolve;});
  const waiting=new Promise(resolve=>{release=resolve;});
  const p=await phone({fetchProfile:async()=>{
    if(++pull===1){began();await waiting;}
    return {state:{favoriteWords:pull===1?['stale']:['new-local']},baseLessons:[{id:1}]};
  }});
  const first=p.sync.refreshPhone();
  assert.equal(p.sync.refreshPhone(),first);
  await started;
  p.state.favoriteWords=['new-local'];release();
  assert.equal((await first).status,'updated');
  assert.deepEqual(p.state.favoriteWords,['new-local']);
  assert.equal(p.calls.filter(x=>x==='HEAD').length,1);
  assert.equal(p.calls.filter(x=>Array.isArray(x)&&x[0]==='POST').length,1);
  assert.equal(p.rendered,1);
});

test('pull gesture rejects horizontal, upward and short swipes',()=>{
  const start=ui.indexOf('  const pullThreshold');
  const end=ui.indexOf('  function mountPhoneRefresh',start);
  const {phonePullDistance,pullThreshold}=vm.runInNewContext(ui.slice(start,end)+'\n({phonePullDistance,pullThreshold})');
  assert.equal(phonePullDistance(10,-120),0);
  assert.equal(phonePullDistance(150,100),0);
  assert.ok(phonePullDistance(0,55)<pullThreshold);
  assert.ok(phonePullDistance(10,120)>=pullThreshold);
  assert.match(ui,/icon\('wifi-off'\)/);
});

test('library import is not confirmed unless the just-saved entry is present on the server',async()=>{
  const p=await phone();
  p.state.customLessons=[{id:2}];
  p.sync.update('state',p.state);
  assert.equal(await p.sync.confirmLibraryEntries('customLessons',[{id:27}],(a,b)=>a.id===b.id),false);
  // Run the same verification against a server response representing a committed import.
  const saved=await phone({fetchProfile:async()=>({state:{customLessons:[{id:2}]},baseLessons:[]})});
  assert.equal(await saved.sync.confirmLibraryEntries('customLessons',[{id:2}],(a,b)=>a.id===b.id),true);
  assert.equal(await saved.sync.confirmLibraryEntries('customLessons',[{id:27}],(a,b)=>a.id===b.id),false);
});


test('manual sync retries media and waits for both upload and download, even when no lesson changed',async()=>{
  let checks=0;
  const p=await phone({
    fetchProfile:async()=>({state:{},baseLessons:[]}),
    manualStatus(action){
      if(action==='sync-profile')return {readyClips:1,videoReceipt:'before'};
      if(action==='sync-status')return ++checks===1
        ? {readyClips:1,videoReceipt:'before',media:{checked:true,online:true,missing:1}}
        : {readyClips:0,videoReceipt:'after',media:{checked:true,online:true,missing:0}};
    }
  });
  assert.equal((await p.sync.refreshPhone()).status,'synced');
  assert.equal(checks,2);
  assert.equal(p.calls.filter(x=>x==='sync-profile').length,1);
});

test('manual sync applies lessons but reports that a long video has not finished',async()=>{
  const p=await phone({clockStep:1500,manualStatus(action){
    if(action==='sync-status')return {media:{checked:true,online:true,missing:1}};
  }});
  assert.equal((await p.sync.refreshPhone()).status,'pending');
  assert.deepEqual(p.saved.customLessons,[{id:2}]);
});

test('manual sync shows the corner wave for a saved small lesson without the camera wave',async()=>{
  const corners=[];
  const p=await phone({feedback:{
    largeProfileKinds:()=>[],backgroundProfileKinds:()=>['lesson'],
    afterBackground:kinds=>corners.push(...kinds)
  }});
  assert.equal((await p.sync.refreshPhone()).status,'updated');
  assert.deepEqual(corners,['lesson']);
  assert.equal((await p.sync.refreshPhone()).status,'unchanged');
  assert.deepEqual(corners,['lesson']);
});
