import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source=readFileSync(new URL('../assets/profile-sync.js',import.meta.url),'utf8');
const saved={state:{customLessons:Array.from({length:15},(_,i)=>({id:13+i})),customWords:[{id:'Wasser'}]}};
function load(fetch){
  return vm.runInNewContext(source+'\nprofileSync',{
    location:{protocol:'http:',hostname:'127.0.0.1'},window:{addEventListener(){}},
    document:{addEventListener(){}},fetch,AbortSignal,Blob,crypto,
    setInterval(){},setTimeout(){},clearTimeout(){}
  });
}
const ok=data=>({ok:true,json:async()=>data});
test('a stale desktop POST does not hide the server lessons; its journal is retained',async()=>{
  let journal;
  const local={state:{customLessons:[],favoriteWords:['new']}};
  const sync=load(async (_,req)=>req.method==='POST'?{ok:false,status:400}:ok(saved));
  const visible=await sync.start(local,{baseline:{state:{customLessons:[],favoriteWords:[]}}},async data=>{journal=data;return true;});
  assert.equal(visible.state.customLessons.length,15);
  assert.ok(journal.pending.body.includes('favoriteWords'));
});
test('transient desktop startup error retries the shared profile read',async()=>{
  let tries=0;
  const sync=load(async()=>++tries===1?{ok:false,status:503}:ok(saved));
  const visible=await sync.start({},null,async()=>true);
  assert.equal(tries,2);
  assert.equal(visible.state.customLessons.length,15);
});
test('if rereading after a desktop save fails, keep the last good server profile',async()=>{
  let reads=0;
  const sync=load(async (_,req)=>req.method==='POST'?ok({saved:true}):++reads===1?ok(saved):{ok:false,status:503});
  const visible=await sync.start({state:{favoriteWords:['local']}},null,async()=>true);
  assert.equal(visible.state.customLessons.length,15);
});
