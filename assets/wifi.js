function wifiSpeedMarkup(){
  return `<aside class="wifi-transfer" data-wifi-throughput aria-label="Ma’lumot almashinuvi tezligi" hidden>
    <h3>Almashinuv tezligi</h3>
    <dl><div><dt>↑ Jo‘natish</dt><dd data-speed-send>—</dd></div>
        <div><dt>↓ Qabul qilish</dt><dd data-speed-receive>—</dd></div></dl>
    <p data-speed-note>Tezlik aniqlanmoqda…</p>
  </aside>`;
}
function wifiRate(bytes){
  if(!Number.isFinite(bytes) || bytes<0)return '—';
  if(bytes>=1_000_000)return (bytes/1_000_000).toFixed(2).replace('.',',')+' MB/s';
  if(bytes>=1000)return (bytes/1000).toFixed(1).replace('.',',')+' kB/s';
  return Math.round(bytes)+' B/s';
}
function paintWifiSpeed(panel,connected,sample,phone=false){
  const q=s=>panel.querySelector(s);
  const box=q('[data-wifi-throughput]');
  box.hidden=!connected;
  if(!connected)return;
  const send=phone?sample?.toComputer:sample?.toPhone;
  const receive=phone?sample?.toPhone:sample?.toComputer;
  const set=(selector,value)=>{const el=q(selector);if(el.textContent!==value)el.textContent=value;};
  set('[data-speed-send]',wifiRate(send));
  set('[data-speed-receive]',wifiRate(receive));
  const valid=Number.isFinite(send)&&Number.isFinite(receive);
  set('[data-speed-note]',valid
    ?send===0&&receive===0?'Hozir ma’lumot almashilmayapti.':'So‘nggi 3 soniyadagi haqiqiy almashinuv.'
    :'Tezlik ma’lumoti hozircha mavjud emas.');
}
function openWifi({manual=false}={}){
  if(document.querySelector('#wifi-dialog'))return;
  const phone=Boolean(window.androidBase), panel=document.createElement('dialog');
  panel.id='wifi-dialog';
  panel.setAttribute('aria-labelledby','wifi-heading');
  panel.innerHTML=`
    <div><h2 id="wifi-heading">Wi-Fi orqali ulash</h2><button data-close aria-label="Yopish">×</button></div>
    <p data-info></p>
    <figure data-install hidden><img alt="Android ilovasini yuklash QR kodi">
      <figcaption>Telefon kamerasi bilan skanerlang va Deutsch B1 ilovasini o‘rnating. Kod 5 daqiqa amal qiladi. Keyin «Telefon ulash»ni bosing.</figcaption>
      <p>HTTPS · Mahalliy sertifikat. Brauzer ogohlantirsa, sertifikat SHA-256 qiymatini quyidagisi bilan solishtiring. Tekshira olmasangiz, yuklashni bekor qiling.</p>
      <code data-certificate style="display:block;overflow-wrap:anywhere"></code>
      <details data-checksum hidden><summary>APK faylini tekshirish · SHA-256</summary><small style="overflow-wrap:anywhere"></small></details>
    </figure>
    <details hidden><summary>IP manzilini qo‘lda kiritish</summary><input aria-label="Kompyuter IP manzili" inputmode="decimal" placeholder="192.168.…"></details>
    <div data-candidates hidden></div>
    <img hidden data-pair-image alt="Telefonni juftlash QR kodi" style="margin:auto;max-width:100%">
    <button hidden data-scan style="width:100%;padding:12px;border-radius:12px;background:#fbbf24;color:#0f172a;font-weight:700">QR kodni skanerlash</button>
    <video hidden playsinline muted style="width:100%;max-height:35vh;border-radius:12px"></video>
    <strong data-code hidden></strong>
    <p role="status"></p>
    <button data-action-wifi></button>
    <section></section>
    ${phone?'':wifiSpeedMarkup()}`;
  document.body.append(panel);
  const q=s=>panel.querySelector(s), btn=q('[data-action-wifi]'), info=q('[data-info]'), status=q('[role=status]'), code=q('[data-code]');
  const heading=q('#wifi-heading');
  const desktopHasLink=['connected','waiting'].includes(document.querySelector('#wifi-link').dataset.connection);
  if(phone && manual)heading.textContent='Kompyuterni topish';
  if(!phone){
    btn.hidden=true;
    status.textContent='Ulanish tekshirilmoqda…';
  }
  let action=phone?'search':'open',current,selectedId='',timer,windowOpen=false,busy=false,deviceList='',candidateList='';
  info.textContent=phone?'Kompyuterda Wi-Fi → Telefon ulashni bosing. Ikkala qurilma bir tarmoqda bo‘lsin.':'Kompyuter va telefonni bir Wi-Fi tarmog‘iga yoki telefon hotspotiga ulang.';
  q('details:not([data-checksum])').hidden=!phone;
  btn.textContent=phone?'Kompyuterni topish':'Telefon ulash';
  const api=async data=>{
    const response=await fetch(phone?androidBase+'/pair':'/api/pair',{method:'POST',
      headers:{'X-Deutsch-Profile':'1','Content-Type':'application/json'},body:JSON.stringify(data),
      signal:AbortSignal.timeout(9000)});
    if(!response.ok)throw Error();
    return response.json();
  };
  const scan=q('[data-scan]'), video=q('video'), pairImage=q('[data-pair-image]');
  const payload=r=>'B1Q:'+r.id+':'+r.code+':'+r.qr;
  let scanning=false, qrScanned=false, deadline=0;
  function stopCamera(){
    scanning=false;
    video.srcObject?.getTracks().forEach(track=>track.stop());
    video.srcObject=null;
    video.hidden=true;
  }
  scan.onclick=async()=>{
    if(scan.disabled || busy)return;
    scanning=true;scan.disabled=true;btn.hidden=true;
    status.textContent='Kompyuterdagi juftlash QR kodini kameraga ko‘rsating.';
    try{
      await import('./jsQR-1.4.js');
      if(!scanning)return;
      const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false});
      if(!scanning || document.hidden || !panel.open){stream.getTracks().forEach(track=>track.stop());return;}
      video.srcObject=stream;
      video.hidden=false;
      await video.play();
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
      canvas.width=640;canvas.height=Math.round(640*video.videoHeight/video.videoWidth);
      while(scanning && panel.open && performance.now()<deadline){
        ctx.drawImage(video,0,0,canvas.width,canvas.height);
        const frame=ctx.getImageData(0,0,canvas.width,canvas.height);
        const result=window.jsQR(frame.data,frame.width,frame.height,{inversionAttempts:'dontInvert'});
        if(result?.data?.startsWith('B1Q:'+current.id+':'+current.code+':')){
          const verified=await api({action:'scan',qr:result.data});
          if(!scanning || !panel.open)return;
          if(verified.scanned!==true)throw Error('qr');
          qrScanned=true;
          scan.hidden=true;
          info.textContent='QR kod mos keldi. Kompyuterda tasdiqlang.';
          status.textContent='Ruxsat kutilmoqda…';
          timer=setTimeout(()=>run('confirm'),900);
          return;
        }
        if(result)status.textContent='Bu kod mos emas. Joriy juftlash kodini skanerlang.';
        await new Promise(resolve=>setTimeout(resolve,200));
      }
      if(performance.now()>=deadline){
        status.textContent='Vaqt tugadi. Kompyuterda juftlashni qayta oching.';
        action='search';scan.hidden=true;btn.textContent='Qayta qidirish';
      }
    }catch{
      status.textContent=video.srcObject?'QR kod tasdiqlanmadi. Kompyuterdagi platforma yangilanganini tekshirib, yangi kodni skanerlang.':'Kameraga ruxsat bering va QR kodni qayta skanerlang.';
    }finally{
      stopCamera();scan.disabled=false;btn.hidden=qrScanned || action!=='search';
    }
  };
  const hideCamera=()=>{if(document.hidden)stopCamera()};
  document.addEventListener('visibilitychange',hideCamera);
  async function run(task,id){
    if(busy || (phone && task==='confirm' && !qrScanned))return;
    busy=true;clearTimeout(timer);
    const urlIP=q('input').value.trim();
    if(task!=='status')btn.disabled=true;
    if(task==='search'){
      qrScanned=false;
      status.textContent='Kompyuter qidirilmoqda…';
    }
    try{
      const r=await api({action:task,id,ip:urlIP});
      if(!panel.open){
        if(['install','open','revoke'].includes(task))api({action:'close'}).catch(()=>{});
        return;
      }
      if(phone){
        if(task==='search'){
          current=r;action='scan';btn.hidden=true;q('details:not([data-checksum])').hidden=true;
          deadline=performance.now()+120000;
          scan.hidden=false;
          info.textContent='Kompyuter ekranidagi juftlash QR kodini skanerlang. QR kodsiz ulab bo‘lmaydi.';
          status.textContent='Kompyuter · '+r.ip;
        }else{
          panel.close();showToast('Wi-Fi ulandi.','success');checkLink();profileSync.libraryPoll();
        }
        return;
      }
      const candidatesBox=q('[data-candidates]');
      const candidates=Array.isArray(r.candidates)?r.candidates:(r.candidate?[r.candidate]:[]);
      current=candidates.find(c=>c.id===selectedId)||candidates[0]||null;
      selectedId=current?.id||'';
      windowOpen=r.seconds>0;
      action=current?'approve':windowOpen?'close':'open';
      code.hidden=true;
      pairImage.hidden=!current || current.scanned;
      const candKey=JSON.stringify([candidates.map(c=>[c.id,c.name,c.address]),selectedId,windowOpen]);
      if(candKey!==candidateList){
        candidateList=candKey;
        candidatesBox.replaceChildren();
        candidatesBox.hidden=!candidates.length || !windowOpen;
        for(const item of candidates){
          const row=document.createElement('div'),pick=document.createElement('button'),reject=document.createElement('button');
          pick.type='button';reject.type='button';
          pick.className='wifi-cand-pick';reject.className='wifi-cand-reject';
          pick.setAttribute('aria-pressed',String(item.id===selectedId));
          pick.textContent=item.name+' · '+item.address;
          pick.onclick=()=>{selectedId=item.id;run('status');};
          reject.textContent='Rad etish';
          reject.onclick=()=>run('reject',item.id);
          row.append(pick,reject);
          candidatesBox.append(row);
        }
      }
      if(current){
        btn.textContent='Telefonni tasdiqlash';
        info.textContent=current.scanned?'QR kod skanerlandi. Telefoningizni tasdiqlang.':'Telefonda QR kodni skanerlang. Tasdiqlash tugmasi shundan keyin ochiladi.';
        if(!current.scanned && pairImage.dataset.key!==payload(current)){
          const {default:qrcode}=await import('./qr-code.js');
          const image=qrcode(0,'M');
          image.addData(payload(current));image.make();
          pairImage.src=image.createDataURL(6,24);
          pairImage.dataset.key=payload(current);
        }
      }
      else{
        btn.textContent=windowOpen?'Bekor qilish':'Telefon ulash';
        info.textContent=windowOpen?'Telefonda Wi-Fi belgisi → Kompyuterni topish tugmasini bosing.':
          'Kompyuter va telefonni bir Wi-Fi tarmog‘iga yoki telefon hotspotiga ulang.';
      }
      status.textContent=windowOpen?[current?.name||'Telefon kutilmoqda',r.ip,r.seconds+' s'].join(' · '):
        task==='approve'?'Ruxsat berildi. Telefon avtomatik ulanadi.':task==='revoke'?'Ruxsat bekor qilindi.':'';
      const devices=r.devices||{}, paired=Object.keys(devices).length>0, qr=q('[data-install]');
      const connected=!!r.connected;
      paintWifiSpeed(panel,connected,r.throughput);
      heading.textContent=connected?'Ulangan qurilmalar':(paired||windowOpen)?'Ulanish kutilmoqda':'Telefon ulash';
      btn.hidden=paired;
      if(paired)info.textContent=connected
        ?'Telefon platformaga ulangan. Boshqa telefon ulash uchun avval shu telefonni uzing.'
        :'Telefon juftlangan, lekin hozir ulanmagan. Ikkala qurilma bir xil Wi-Fi tarmog‘ida bo‘lsin.';
      q('section').setAttribute('aria-label',connected?'Ulangan qurilmalar':'Juftlangan qurilmalar');
      q('[data-checksum]').hidden=!r.sha256;
      q('[data-checksum] small').textContent=r.sha256||'';
      q('[data-certificate]').textContent=r.certificate?.toUpperCase().match(/.{4}/g)?.join(' ')||'';
      qr.hidden=paired || !r.download?.startsWith('https://') || !r.certificate || windowOpen;
      if(!qr.hidden && qr.dataset.url!==r.download){
        const {default:qrcode}=await import('./qr-code.js');
        const image=qrcode(0,'M');
        image.addData(r.download);image.make();
        qr.querySelector('img').src=image.createDataURL(5,20);
        qr.dataset.url=r.download;
      }
      if(!paired && !windowOpen && !r.download)
        status.textContent=!('download' in r)?'Serverning eski versiyasi ishlayapti. Server yangilangach Wi-Fi oynasini qayta oching.':
          'QR kodni yangilash uchun oynani qayta oching. Kompyuter mahalliy tarmoqqa ulangan bo‘lsin.';
      const deviceKey=JSON.stringify([devices,connected]);
      if(deviceKey!==deviceList){
        deviceList=deviceKey;
        q('section').replaceChildren();
        for(const [id,name] of Object.entries(devices)){
          const row=document.createElement('div'),remove=document.createElement('button');
          const desc=document.createElement('span'), state=document.createElement('small');
          desc.textContent=name;
          state.textContent=connected?'Ulangan':'Ulanish kutilmoqda';
          state.dataset.peerState=connected?'connected':'waiting';
          desc.append(state);row.append(desc);
          remove.textContent='Uzish';
          remove.onclick=()=>{
            if(remove.textContent==='Uzish'){remove.textContent='Tasdiqlash';setTimeout(()=>remove.textContent='Uzish',4000);}
            else run('revoke',id);
          };
          row.append(remove);q('section').append(row);
        }
      }
      if(panel.open && (paired || windowOpen || r.download))timer=setTimeout(()=>run('status'),windowOpen?800:connected?1000:3000);
    }catch{
      if(phone && task==='confirm' && qrScanned && panel.open && performance.now()<deadline){
        timer=setTimeout(()=>run('confirm'),2200);
        return;
      }
      if(phone && task==='confirm'){
        qrScanned=false;action='search';scan.hidden=true;btn.hidden=false;btn.textContent='Qayta qidirish';
      }
      if(!phone){paintWifiSpeed(panel,false);btn.hidden=false;btn.textContent='Qayta tekshirish';if(!current)action=task==='install'?'install':'status';}
      status.textContent=phone?(task==='confirm'?'Vaqt tugadi. Kompyuterda yangi QR kodni oching.':'Kompyuter topilmadi. Juftlashni qayta oching yoki IP manzilini kiriting.'):
        'Serverni va juftlash vaqtini tekshiring. Qayta ulash uchun oynani qayta oching.';
    }finally{busy=false;btn.disabled=!phone && !!current && !current.scanned;}
  }
  btn.onclick=()=>run(action,current?.id);
  q('[data-close]').onclick=()=>panel.close();
  panel.onclose=()=>{
    document.removeEventListener('visibilitychange',hideCamera);
    stopCamera();
    clearTimeout(timer);
    if(!phone)api({action:'close'}).catch(()=>{});
    panel.remove();
  };
  panel.showModal();
  if(!phone || !manual)run(phone?'search':desktopHasLink?'status':'install');
}
document.querySelector('#wifi-link').onclick=openWifi;

let phoneLink={status:'offline'};
function phoneLinkState(connected,link){
  return {
    status:connected?'connected':link?.paired?'waiting':'offline',
    computer:link?.computer||'',
    deviceName:link?.deviceName||'',
    wifi:link?.wifi
  };
}
function openPhoneLink(){
  if(document.querySelector('#wifi-dialog'))return;
  if(phoneLink.status==='offline')return openWifi({manual:true});
  const panel=document.createElement('dialog');
  panel.id='wifi-dialog';
  panel.setAttribute('aria-labelledby','wifi-heading');
  panel.innerHTML=`
    <div><h2 id="wifi-heading"></h2><button type="button" data-close aria-label="Yopish">×</button></div>
    <p data-info role="status"></p>
    <ul data-link-peers aria-label="Ulangan qurilmalar"><li data-computer></li><li data-phone></li></ul>
    ${wifiSpeedMarkup()}
    <button type="button" data-action-wifi>Ulanishni tekshirish</button>`;
  const q=s=>panel.querySelector(s);
  let speedCancel=null, speedSample;
  async function pollSpeed(){
    if(speedCancel || !panel.open || document.hidden || phoneLink.status!=='connected')return;
    const controller=new AbortController();
    speedCancel=controller;
    const timer=setTimeout(()=>controller.abort(),3200);
    try{
      const response=await fetch(androidBase+'/api/link-throughput',{signal:controller.signal,cache:'no-store'});
      if(!response.ok)throw Error('Speed unavailable');
      speedSample=await response.json();
    }catch{speedSample=undefined;}
    finally{clearTimeout(timer);speedCancel=null;}
    if(panel.open)paintWifiSpeed(panel,phoneLink.status==='connected',speedSample,true);
  }
  const refresh=()=>{
    renderPhoneLink(panel);
    if(phoneLink.status!=='connected'){speedCancel?.abort();speedSample=undefined;}
    paintWifiSpeed(panel,phoneLink.status==='connected',speedSample,true);
    pollSpeed();
  };
  document.addEventListener('phone-link-change',refresh);
  q('[data-action-wifi]').onclick=()=>{
    if(phoneLink.status==='offline'){
      panel.close();
      panel.remove();
      openWifi({manual:true});
    }else checkLink();
  };
  q('[data-close]').onclick=()=>panel.close();
  const speedTimer=setInterval(pollSpeed,1000);
  panel.onclose=()=>{
    clearInterval(speedTimer);
    speedCancel?.abort();
    document.removeEventListener('phone-link-change',refresh);
    panel.remove();
  };
  refresh();
  document.body.append(panel);
  panel.showModal();
  pollSpeed();
  checkLink();
}
function renderPhoneLink(panel){
  const {status,computer,deviceName,wifi}=phoneLink;
  const connected=status==='connected', waiting=status==='waiting';
  const q=s=>panel.querySelector(s);
  const set=(selector,value)=>{
    const el=q(selector);
    if(el.textContent!==value)el.textContent=value;
  };
  set('#wifi-heading',connected?'Ulangan qurilmalar':waiting?'Ulanish kutilmoqda':'Kompyuterni topish');
  set('[data-info]',connected?'Telefoningiz kompyuterga ulangan.':waiting
    ?(wifi?'Kompyuterdagi platforma ochiq va bir xil Wi-Fi tarmog‘ida ekanini tekshiring.':
      'Kompyuterga ulanish uchun telefonda Wi-Fi yoki hotspotni yoqing.')
    :'Saqlangan ulanish yo‘q. Kompyuterni qayta qidirishingiz mumkin.');
  q('[data-link-peers]').hidden=!connected;
  set('[data-computer]',connected?'Kompyuter'+(computer?' · '+computer:''):'');
  set('[data-phone]',connected?(deviceName||'Telefon')+' · Shu telefon':'');
  set('[data-action-wifi]',status==='offline'?'Kompyuterni topish':'Ulanishni tekshirish');
}
function paintLink(connected, network, pending=false){
  const phone=Boolean(window.androidBase);
  const status=phone?phoneLink.status:connected?'connected':pending?'waiting':network?'ready':'offline';
  const label=phone
    ?({connected:'Ulangan qurilmalar',waiting:'Ulanish kutilmoqda',offline:'Kompyuterni topish'})[status]
    :({connected:'Ulangan qurilmalar',waiting:'Ulanish kutilmoqda',ready:'Telefon ulash',offline:'Wi-Fi aloqasi yo‘q'})[status];
  document.querySelectorAll('#wifi-link,[data-wifi],[data-link-indicator]').forEach(button=>{
    button.dataset.connection=status;
    button.title=label;
    button.setAttribute('aria-label','Wi-Fi · '+label);
    const visible=button.querySelector('[data-wifi-label]');
    const short=({connected:'Ulangan',waiting:'Kutish',ready:'Ulash',offline:'Oflayn'})[status];
    if(visible && visible.textContent!==short)visible.textContent=short;
  });
  document.querySelectorAll('[data-link-description]').forEach(el=>el.textContent=label);
}
async function probePhoneEco(timeout=4500){
  const started=performance.now();
  try{
    const response=await fetch(window.androidBase+'/api/movies',{
      method:'HEAD',signal:AbortSignal.timeout(timeout),cache:'no-store'
    });
    return {connected:response.ok,ms:Math.round(performance.now()-started)};
  }catch{return {connected:false};}
}
let checkingLink=false;
async function checkLink(){
  if(document.hidden || checkingLink)return;
  checkingLink=true;
  let network=false,connected=false,link,pending=false;
  try{
    const signal=AbortSignal.timeout(4500);
    if(window.androidBase){
      link=JSON.parse(prompt('deutsch-android',JSON.stringify({action:'library'})));
      network=link.wifi;
      if(network && link.paired){
        const response=await fetch(androidBase+'/api/movies',{method:'HEAD',signal,cache:'no-store'});
        connected=response.ok;
      }
    }else{
      const response=await fetch('/api/pair',{method:'POST',headers:{'X-Deutsch-Profile':'1'},body:'{"action":"status"}',signal});
      if(!response.ok)throw Error();
      const status=await response.json();
      network=!!status.ip && navigator.onLine;
      connected=status.connected;
      pending=!!status.seconds || Object.keys(status.devices||{}).length>0;
    }
  }catch{}
  finally{
    checkingLink=false;
    if(window.androidBase && link){
      const next=phoneLinkState(connected,link);
      if(JSON.stringify(next)!==JSON.stringify(phoneLink)){
        phoneLink=next;
        document.dispatchEvent(new Event('phone-link-change'));
      }
    }
    paintLink(connected,network,pending);
    window.androidLinkStatus?.(connected);
  }
}
document.addEventListener('DOMContentLoaded',checkLink);
document.addEventListener('visibilitychange',checkLink);
for(const event of ['online','offline'])window.addEventListener(event,checkLink);
setInterval(checkLink,5000);
