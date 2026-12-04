import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source=readFileSync(new URL('../assets/wifi.js',import.meta.url),'utf8');
function fixture(phone){
  const dialogButtons=new Map();
  const create=()=>({
    dataset:{}, value:'',textContent:'',children:[],
    append(...nodes){this.children.push(...nodes);},
    setAttribute(key,value){this[key]=value;},
    replaceChildren(){this.children=[];},
    querySelector(selector){
      if(!dialogButtons.has(selector))dialogButtons.set(selector,create());
      return dialogButtons.get(selector);
    }
  });
  const label=create(), indicator=create();
  indicator.querySelector=()=>phone?null:label;
  let dialog, calls=[], state={}, reachable=false;
  const doc=new EventTarget();
  doc.querySelector=id=>id==='#wifi-link'?indicator:dialog?.open?dialog:null;
  doc.querySelectorAll=id=>id.startsWith('#wifi-link')?[indicator]:[];
  doc.body={append(el){dialog=el;}};
  doc.createElement=tag=>{
    const el=create();
    if(tag==='dialog'){
      el.showModal=()=>{el.open=true;};
      el.close=()=>{el.open=false;el.onclose?.();};
      el.remove=()=>{el.open=false;};
    }
    return el;
  };
  const context=vm.createContext({
    document:doc,Event,AbortSignal,AbortController, navigator:{onLine:true},
    window:{androidBase:phone?'http://127.0.0.1:1':null,addEventListener(){}},
    androidBase:'http://127.0.0.1:1',setInterval(){},clearInterval(){},setTimeout(){},clearTimeout(){},
    prompt:()=>JSON.stringify(state),
    fetch:async (url,opts)=>{
      calls.push(opts.body?JSON.parse(opts.body).action:'probe');
      return phone?{ok:reachable}:{ok:true,json:async()=>state};
    }
  });
  vm.runInContext(source,context);
  return {
    indicator,label,calls,openPhone:context.openPhoneLink,info:()=>dialogButtons,
    dialog:()=>dialog,setStatus:async (value,ok=false)=>{
      state=value;reachable=ok;await context.checkLink();
    }
  };
}

test('Android Aloqa indicator follows pairing and transport',async()=>{
  const f=fixture(true);
  await f.setStatus({wifi:true,paired:false});
  assert.equal(f.indicator.dataset.connection,'offline');
  // The mobile button calls the same status-dialog entry point as the UI.
  assert.equal(f.calls.length,0);
  assert.equal(f.indicator.title,'Kompyuterni topish');
  await f.setStatus({wifi:false,paired:true});
  assert.equal(f.indicator.dataset.connection,'waiting');
  assert.equal(f.indicator.title,'Ulanish kutilmoqda');
  const peer={wifi:true,paired:true,computer:'192.168.0.4',deviceName:'Samsung'};
  await f.setStatus(peer,true);
  assert.equal(f.indicator.dataset.connection,'connected');
  await f.setStatus(peer,false);
  assert.equal(f.indicator.dataset.connection,'waiting');
});

test('Android opens each relevant dialog and updates it as the link changes',async()=>{
  const f=fixture(true);
  const select=k=>f.info().get(k);
  await f.setStatus({wifi:true,paired:false});
  f.openPhone();
  assert.equal(select('#wifi-heading').textContent,'Kompyuterni topish');
  assert.equal(f.calls.length,0,'Opening manual search must not start discovery');
  f.dialog().close();
  const peer={wifi:true,paired:true,computer:'192.168.0.4',deviceName:'Samsung'};
  await f.setStatus(peer,false);
  f.openPhone();
  assert.equal(select('#wifi-heading').textContent,'Ulanish kutilmoqda');
  assert.equal(select('[data-link-peers]').hidden,true);
  await new Promise(resolve=>setImmediate(resolve));
  await f.setStatus(peer,true);
  assert.equal(select('#wifi-heading').textContent,'Ulangan qurilmalar');
  assert.equal(select('[data-link-peers]').hidden,false);
  assert.equal(select('[data-computer]').textContent,'Kompyuter · 192.168.0.4');
  assert.equal(select('[data-phone]').textContent,'Samsung · Shu telefon');
});
test('desktop labels distinguish offline, ready, pending pairing, waiting peer and live peer',async()=>{
  const f=fixture(false);
  for(const [status,label,value] of [
    ['offline','Oflayn',{ip:'',devices:{}}],
    ['ready','Ulash',{ip:'192.168.0.4',devices:{}}],
    ['waiting','Kutish',{ip:'192.168.0.4',seconds:89,devices:{}}],
    ['waiting','Kutish',{ip:'192.168.0.4',seconds:0,devices:{k:'Samsung'}}],
    ['connected','Ulangan',{ip:'192.168.0.4',devices:{k:'Samsung'},connected:true}]
  ]){
    await f.setStatus(value);
    assert.equal(f.indicator.dataset.connection,status);
    assert.equal(f.label.textContent,label);
  }
  f.indicator.onclick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.calls.at(-1),'status','Opening connected device list does not generate an install QR');
  assert.equal(f.info().get('#wifi-heading').textContent,'Ulangan qurilmalar');
  assert.equal(f.info().get('section').children[0].children[0].textContent,'Samsung');
});

test('transfer speeds show the correct direction on desktop and Android and indicate idle',()=>{
  const fields=new Map();
  const panel={querySelector:key=>{
    if(!fields.has(key))fields.set(key,{});
    return fields.get(key);
  }};
  const ctx=vm.createContext({
    document:{querySelector:()=>({}),addEventListener(){}},
    window:{addEventListener(){}},setInterval(){}
  });
  vm.runInContext(source,ctx);
  const sample={toComputer:2100,toPhone:5600};
  ctx.paintWifiSpeed(panel,true,sample);
  assert.equal(fields.get('[data-speed-send]').textContent,'5,6 kB/s');
  assert.equal(fields.get('[data-speed-receive]').textContent,'2,1 kB/s');
  ctx.paintWifiSpeed(panel,true,sample,true);
  assert.equal(fields.get('[data-speed-send]').textContent,'2,1 kB/s');
  assert.equal(fields.get('[data-speed-receive]').textContent,'5,6 kB/s');
  ctx.paintWifiSpeed(panel,true,{toComputer:0,toPhone:0},true);
  assert.equal(fields.get('[data-speed-note]').textContent,'Hozir ma’lumot almashilmayapti.');
  ctx.paintWifiSpeed(panel,false);
  assert.equal(fields.get('[data-wifi-throughput]').hidden,true);
});
