import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
const source=readFileSync(new URL('../assets/profile-sync.js',import.meta.url),'utf8');

async function setup({iframe=false, blocked='', writeOk=true, section}={}){
  const state={activeTab:'lessons',customLessons:[{id:13}],themeMode:'light',studyStats:{}};
  const calls=[],writes=[],waves=[];
  let renders=0;
  const defaultLibrary=()=>({revision:'r1',library:{customLessons:[{id:13},{id:14}],themeMode:'system',studyStats:{}}});
  const window={androidBase:'http://127.0.0.1:9090',addEventListener(){},
    studyTransferFeedback:{
      backgroundProfileKinds(before,after){return after.state.customLessons && before.state.customLessons.length!==after.state.customLessons.length?['lesson']:[];},
      afterBackground(kinds){waves.push(kinds.join(','));}
    }};
  const doc={hidden:false,addEventListener(){},querySelector(){return iframe?{}:null;}};
  const context={window,document:doc,
    location:{protocol:'http:',hostname:'127.0.0.1'},state,replacingProfile:false,Blob,AbortSignal,crypto,
    setTimeout(){},setInterval(){},clearTimeout(){},
    studyStats:{flush(){}},getAllWords:()=>[],applyTheme(){},rebuildFastSets(){},reconcileLibrary(){},
    async persistImportRecovery(next){writes.push(structuredClone(next));return true;},
    render(){renders++;},
    async fetch(url,opts){
      calls.push(url);
      if(opts.method==='POST')return {ok:writeOk,status:writeOk?200:503,json:async()=>({})};
      return {ok:true,headers:{get:()=>blocked},json:async()=>section?await section(url,state):defaultLibrary()};
    }};
  const sync=vm.runInNewContext(source+'\nprofileSync',context);
  await sync.start({state},{baseline:{state}},async()=>true,{state});
  sync.activate({state});
  return {sync,state,calls,writes,waves,get renders(){return renders;},open(value){iframe=value;},block(value){blocked=value;}};
}
test('unrelated queued phone progress does not stop a new lesson or trigger loss of its own values',async()=>{
  const app=await setup({blocked:'studyStats,themeMode'});
  app.state.themeMode='dark';
  app.state.studyStats={local:4};
  app.sync.update('state',app.state);
  await app.sync.libraryPoll();
  assert.equal(app.state.customLessons.at(-1).id,14);
  assert.equal(app.state.themeMode,'dark');
  assert.equal(app.state.studyStats.local,4);
  await new Promise(setImmediate);
  assert.deepEqual(app.waves,['lesson']);
  await app.sync.libraryPoll();
  await new Promise(setImmediate);
  assert.deepEqual(app.waves,['lesson']);
});
test('do not overwrite queued local lessons; retry them after the queue clears',async()=>{
  const app=await setup({blocked:'customLessons'});
  await app.sync.libraryPoll();
  assert.equal(app.state.customLessons.length,1);
  app.block('');
  await app.sync.libraryPoll();
  assert.equal(app.state.customLessons.at(-1).id,14);
  assert.match(app.calls.at(-1),/library=$/);
});
test('a failed outbound write does not stop receiving unrelated information',async()=>{
  const app=await setup({writeOk:false});
  app.state.themeMode='dark';
  app.sync.update('state',app.state);
  await app.sync.libraryPoll();
  assert.equal(app.state.customLessons.at(-1).id,14);
  assert.equal(app.state.themeMode,'dark');
});
test('a playing lesson video defers rerender, not saving or notifications',async()=>{
  const app=await setup({iframe:true,section:url=>url.endsWith('r1')?{revision:'r1'}:
    {revision:'r1',library:{customLessons:[{id:13},{id:14}]}}});
  await app.sync.libraryPoll();
  assert.equal(app.writes.at(-1).customLessons.at(-1).id,14);
  assert.equal(app.renders,0);
  await new Promise(setImmediate);
  assert.deepEqual(app.waves,['lesson']);
  app.open(false);
  await app.sync.libraryPoll();
  assert.equal(app.renders,1);
});
