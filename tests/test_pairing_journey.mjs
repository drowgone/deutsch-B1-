import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../assets/wifi.js',import.meta.url),'utf8');
const ctx=vm.createContext({
    window:{addEventListener(){}},
    document:{querySelector:()=>({}),addEventListener(){}},
    setInterval(){}
});
vm.runInContext(src,ctx);
function view(){
    const items=new Map();
    return {querySelector(key){
        if(!items.has(key))items.set(key,{dataset:{},setAttribute(k,v){this[k]=v;}});
        return items.get(key);
    }};
}
test('QR and confirmation steps show the remaining time and maintain correct progression',()=>{
    const p=view(),find=k=>p.querySelector(k);
    ctx.paintPairingJourney(p,'scan','normal',61);
    assert.equal(find('[data-pair-clock]').textContent,'1:01');
    assert.equal(find('[data-pair-step="1"]').dataset.state,'done');
    assert.equal(find('[data-pair-step="2"]')['aria-current'],'step');
    assert.equal(find('[data-pair-step="3"]').dataset.state,'later');
    ctx.paintPairingJourney(p,'approve','warning',10);
    assert.equal(find('[data-pair-glyph]').textContent,'!');
    assert.equal(find('[data-pair-step="3"]')['aria-current'],'step');
    ctx.paintPairingJourney(p,'done','success');
    assert.equal(find('[data-pair-clock]').hidden,true);
    for(let i=1;i<=4;i++)assert.equal(find('[data-pair-step="'+i+'"]').dataset.state,'done');
});

test('first sync resumes the missing lesson without downloading the saved lesson again',async()=>{
    const app=readFileSync(new URL('../android/src/main/assets/android.js',import.meta.url),'utf8');
    const enrollment=app.slice(app.indexOf('window.firstPhoneProfile ='));
    const fields=new Map(), calls=[], checkpoints=[], steps=[];
    let offlineOnce=true;
    const welcome={
        setAttribute(){},showModal(){},close(){},remove(){},
        querySelector(key){
            if(!fields.has(key))fields.set(key,{});
            return fields.get(key);
        }
    };
    const context={
        window:{matchMedia:()=>({matches:true}),pairingJourney:{
            markup:()=>'',paint:(_,phase,tone)=>steps.push([phase,tone])
        }},
        document:{hidden:false,body:{append(){}},createElement:()=>welcome,querySelector:()=>null},
        prompt:()=>JSON.stringify({paired:true,wifi:true}),
        localStorage:{getItem:()=>null,setItem(){}},
        idbGet:async()=>null,idbSet:async(_,state)=>{checkpoints.push(JSON.parse(JSON.stringify(state)));return true;},
        BUILTIN_LESSONS:[],androidBase:'http://localhost',AbortSignal,
        setTimeout:fn=>setTimeout(fn,1),clearTimeout,openWifi(){assert.fail('unexpected pairing');},
        fetch:async url=>{
            const query=url.split('?')[1];calls.push(query);
            if(query==='phone-lesson=second' && offlineOnce){offlineOnce=false;return {status:503,ok:false};}
            return {status:200,ok:true,json:async()=>query==='phone-import' ? {
                entries:[{id:1,words:2,key:'first',kind:'base'},{id:2,words:3,key:'second',kind:'base'}],
                profile:{state:{}}
            }:{id:query.endsWith('first')?1:2}};
        }
    };
    vm.runInNewContext(enrollment,context);
    await context.window.firstPhoneProfile(false);
    assert.deepEqual(calls,['phone-import','phone-lesson=first','phone-lesson=second','phone-lesson=second']);
    assert.ok(checkpoints.some(row=>row.items.first && !row.items.second));
    assert.ok(steps.some(([phase,tone])=>phase==='sync'&&tone==='warning'));
    assert.deepEqual(steps.at(-1),['done','success']);
    assert.equal(context.BUILTIN_LESSONS.length,2);
});

test('only the new QR payload can name a platform before pairing',()=>{
  assert.equal(ctx.isPairingQr('B1QR3:192.168.1.5:'+'ab'.repeat(32)+':'+'cd'.repeat(16)),true);
  assert.equal(ctx.isPairingQr('B1Q:'+'ab'.repeat(32)+':1234567890ABCDEF:'+'cd'.repeat(16)),false);
  assert.equal(ctx.isPairingQr('https://192.168.1.5:8744'),false);
});
