import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const script=readFileSync(new URL('../assets/profile-sync.js',import.meta.url),'utf8');
test('a blocked startup write preserves unsent lessons alongside readable remote fields',async()=>{
  const sent={id:26,title:'Reflexiv'};
  const unsent={id:27,title:'Komparativ'};
  const baseline={state:{customLessons:[sent],themeMode:'light'}};
  const remote={state:{customLessons:[sent],themeMode:'dark'}};
  const local={state:{customLessons:[sent,unsent],themeMode:'light'}};
  const context={
    window:{addEventListener(){}},document:{addEventListener(){}},location:{protocol:'http:',hostname:'127.0.0.1'},
    Blob,AbortSignal,crypto,clearTimeout,setTimeout:()=>{},setInterval:()=>{},
    async fetch(_,options){
      if(options.method==='POST')return {ok:false,status:503};
      return {ok:true,json:async()=>remote};
    }
  };
  const profileSync=vm.runInNewContext(script+'\nprofileSync',context);
  const result=await profileSync.start(local,{baseline},async()=>true);
  assert.deepEqual(JSON.parse(JSON.stringify(result.state)),{customLessons:[sent,unsent],themeMode:'dark'});
});
