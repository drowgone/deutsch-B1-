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
function pairingCorners(location,width,height){
  if(!(width>0) || !(height>0))return '';
  const corners=['topLeftCorner','topRightCorner','bottomRightCorner','bottomLeftCorner'];
  const points=corners.map(key=>location?.[key]);
  if(points.some(point=>!Number.isFinite(point?.x)||!Number.isFinite(point?.y)))return '';
  return points.map(({x,y})=>Math.max(0,Math.min(width,x))+','+Math.max(0,Math.min(height,y))).join(' ');
}

const pairStages={
  prepare:[1,'Wi‑Fi','Qurilmalarni tayyorlang','↔'],
  scan:[2,'QR kod','QR kodni skanerlang','▣'],
  camera:[2,'QR kod','Kamera kodni qidirmoqda','▣'],
  verify:[2,'QR kod','Kod tekshirilmoqda','▣'],
  approve:[3,'Tasdiqlash','Ulanishga ruxsat bering','✓'],
  finish:[4,'Yakunlash','Ulanish yakunlanmoqda','↻'],
  sync:[4,'Yakunlash','Darslar yuklanmoqda','↓'],
  done:[4,'Ulandi','Qurilmalar ulandi','✓']
};
function pairingJourneyMarkup(){
  return `<header class="pair-journey" data-pair-journey>
    <ol aria-label="Ulanish bosqichlari">
      ${['Wi‑Fi','QR kod','Tasdiqlash','Ulandi'].map((name,i)=>`<li data-pair-step="${i+1}"><b>${i+1}</b><span>${name}</span></li>`).join('')}
    </ol>
    <div class="pair-hero" data-pair-hero>
      <span class="pair-glyph" data-pair-glyph aria-hidden="true">↔</span>
      <div><span data-pair-label>Wi‑Fi</span><strong data-pair-title>Qurilmalarni tayyorlang</strong></div>
      <span data-pair-clock hidden aria-label="QR kodning qolgan vaqti"></span>
    </div>
  </header>`;
}
function paintPairingJourney(panel,phase,kind='normal',seconds=null){
  const stage=pairStages[phase] || pairStages.prepare;
  const q=s=>panel.querySelector(s);
  const set=(s,v)=>{const node=q(s);if(node && node.textContent!==v)node.textContent=v;};
  const hero=q('[data-pair-hero]');
  if(hero.dataset.phase!==phase || hero.dataset.tone!==kind){
    hero.dataset.phase=phase;hero.dataset.tone=kind;
    if(hero.classList){
      hero.classList.remove('pair-stage-enter');
      void hero.offsetWidth;
      hero.classList.add('pair-stage-enter');
    }
    set('[data-pair-glyph]',kind==='warning'?'!':stage[3]);
    set('[data-pair-label]',stage[1]);
    set('[data-pair-title]',stage[2]);
    for(let i=1;i<=4;i++){
      const entry=q('[data-pair-step="'+i+'"]');
      entry.dataset.state=phase==='done'||i<stage[0]?'done':i===stage[0]?'current':'later';
      entry.setAttribute('aria-current',i===stage[0] && phase!=='done'?'step':'false');
    }
  }
  const clock=q('[data-pair-clock]');
  clock.hidden=!(Number.isFinite(seconds) && seconds>0);
  if(!clock.hidden){
    const countdown=Math.max(0,Math.ceil(seconds));
    set('[data-pair-clock]',Math.floor(countdown/60)+':'+String(countdown%60).padStart(2,'0'));
  }
}
const QR_SUCCESS_HOLD_MS=500;
function isPairingQr(value){
  return /^B1QR3:(?:[0-9]{1,3}\.){3}[0-9]{1,3}:[0-9a-f]{64}:[0-9a-f]{32}$/.test(value);
}
function pairingPhoneNetwork(){
  try{return JSON.parse(prompt('deutsch-android','{"action":"library"}')||'{}').wifi;}
  catch{return undefined;}
}
window.pairingJourney={markup:pairingJourneyMarkup,paint:paintPairingJourney};
function openWifi({manual=false,first=false,onExit}={}){
  if(document.querySelector('#wifi-dialog'))return;
  const phone=Boolean(window.androidBase), panel=document.createElement('dialog');
  panel.id='wifi-dialog';
  panel.className='pair-dialog';
  panel.dataset.pairSide=phone?'phone':'desktop';
  panel.setAttribute('aria-labelledby','wifi-heading');
  panel.innerHTML=`
    <div class="pair-titlebar"><h2 id="wifi-heading">Qurilma ulash</h2><button type="button" data-close aria-label="Yopish">×</button></div>
    ${pairingJourneyMarkup()}
    <p class="pair-instruction" data-info></p>
    <div class="pair-same-network" data-network-tip hidden><span aria-hidden="true">↔</span> Telefon va kompyuter bir Wi‑Fi tarmog‘ida bo‘lsin.</div>
    <details data-install-wrap hidden><summary>Ilova hali o‘rnatilmaganmi? Android uchun yuklash</summary>
    <figure data-install hidden><img alt="Android ilovasini yuklash QR kodi">
      <figcaption>Telefon kamerasi bilan skanerlang va Deutsch B1 ilovasini o‘rnating. Kod 5 daqiqa amal qiladi. Keyin ulash uchun quyidagi ulanish QR kodidan foydalaning.</figcaption>
      <p>HTTPS · Mahalliy sertifikat. Brauzer ogohlantirsa, sertifikat SHA-256 qiymatini quyidagisi bilan solishtiring. Tekshira olmasangiz, yuklashni bekor qiling.</p>
      <code data-certificate style="display:block;overflow-wrap:anywhere"></code>
      <details data-checksum hidden><summary>APK faylini tekshirish · SHA-256</summary><small style="overflow-wrap:anywhere"></small></details>
    </figure></details>
    <div data-candidates hidden></div>
    <figure data-pair-qr hidden><img hidden data-pair-image alt="Telefonni juftlash QR kodi">
      <figcaption><strong>Ulanish QR kodi</strong><span>Deutsch B1 → QR kodni skanerlash</span></figcaption></figure>
    <button hidden data-scan style="width:100%;padding:12px;border-radius:12px;background:#fbbf24;color:#0f172a;font-weight:700">QR kodni skanerlash</button>
    <div data-qr-camera hidden>
      <video hidden playsinline muted></video>
      <canvas data-qr-frame hidden aria-hidden="true"></canvas>
      <svg data-qr-outline aria-hidden="true" viewBox="0 0 1 1" preserveAspectRatio="xMidYMid slice" hidden>
        <polygon vector-effect="non-scaling-stroke"></polygon>
      </svg>
      <div class="qr-camera-top">
        <button type="button" data-scanner-back aria-label="Orqaga qaytish">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6m-6-6h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <strong>QR kodni skanerlash</strong>
      </div>
      <div class="qr-camera-target" aria-hidden="true"></div>
      <span data-qr-success hidden>✓ QR tasdiqlandi</span>
    </div>
    <p class="pair-status" role="status"></p>
    <button type="button" data-action-wifi></button>
    <div class="pair-subactions"><button type="button" data-restart-pair hidden>Yangi QR bilan qayta urinish</button>
    <button type="button" data-cancel-pair hidden>Bekor qilish</button></div>
    <section></section>
    ${phone?'':wifiSpeedMarkup()}`;
  document.body.append(panel);
  const q=s=>panel.querySelector(s), btn=q('[data-action-wifi]'), info=q('[data-info]'), status=q('[role=status]');
  const heading=q('#wifi-heading'), restart=q('[data-restart-pair]');
  const cancelPair=q('[data-cancel-pair]'), networkTip=q('[data-network-tip]');
  let initialDesktop=!phone, wasPaired=false, recentlyDisconnected=false;
  heading.textContent='Qurilma ulash';
  if(!phone){
    btn.hidden=true;
    status.textContent='Ulanish tekshirilmoqda…';
  }
  let action=phone?'scan':'open',current,selectedId='',timer,windowOpen=false,busy=false,deviceList='',candidateList='';
  let expired=false, desktopError=false, confirmFaults=0, clockDeadline=0, clockPhase='prepare', clockTone='normal';
  const stage=(phase,tone='normal',seconds=null)=>{
    clockPhase=phase;clockTone=tone;
    clockDeadline=Number.isFinite(seconds)?performance.now()+seconds*1000:0;
    paintPairingJourney(panel,phase,tone,seconds);
  };
  const clockTimer=setInterval(()=>{
    if(panel.open && clockDeadline)paintPairingJourney(panel,clockPhase,clockTone,Math.max(0,(clockDeadline-performance.now())/1000));
    if(phone && panel.open && !busy && !qrScanned && action==='scan' && deadline && performance.now()>=deadline)
      renewAfterError();
  },350);
  stage(phone?'scan':'prepare');
  info.textContent=phone?'Kompyuterdagi Wi‑Fi oynasida ko‘rsatilgan QR kodni skanerlang.':'QR orqali telefonni platformaga ulang.';
  networkTip.hidden=false;
  btn.textContent='QR kodni ko‘rsatish';
  if(phone)btn.hidden=true;
  const api=async data=>{
    const response=await fetch(phone?androidBase+'/pair':'/api/pair',{method:'POST',
      headers:{'X-Deutsch-Profile':'1','Content-Type':'application/json'},body:JSON.stringify(data),
      signal:AbortSignal.timeout(9000)});
    if(!response.ok)throw Error('HTTP '+response.status);
    return response.json();
  };
  const scan=q('[data-scan]'), video=q('video'), pairImage=q('[data-pair-image]');
  const camera=q('[data-qr-camera]'), frameView=q('[data-qr-frame]'), outline=q('[data-qr-outline]');
  const polygon=q('[data-qr-outline] polygon'), badge=q('[data-qr-success]');
  const scannerBack=q('[data-scanner-back]');
  let scanEpoch=0, scannerDoneTimer, verifying=false, qrScanned=false, deadline=0;
  if(phone)scan.hidden=false;
  function markQr(location,w,h,state){
    const points=pairingCorners(location,w,h);
    outline.toggleAttribute('hidden',!points);
    if(!points)return;
    outline.setAttribute('viewBox','0 0 '+w+' '+h);
    polygon.setAttribute('points',points);
    camera.dataset.qrState=state;
  }
  function stopCamera(keep=false){
    scanEpoch++;
    video.srcObject?.getTracks().forEach(track=>track.stop());
    video.srcObject=null;
    video.hidden=true;
    if(!keep){
      frameView.hidden=true;
      // Release any previous picture when leaving or retrying pairing.
      if(frameView.width!==1 || frameView.height!==1){frameView.width=1;frameView.height=1;}
      badge.hidden=true;
      outline.setAttribute('hidden','');
      camera.hidden=true;
      delete panel.dataset.scanner;
      camera.dataset.qrState='';
    }
    scan.disabled=verifying;
  }
  function finishQrScan(){
    clearTimeout(scannerDoneTimer);
    if(!panel.open || !qrScanned)return;
    stopCamera();
    stage('approve','normal',Math.max(0,(deadline-performance.now())/1000));
    info.textContent='QR tasdiqlandi. Kompyuter ekranida «Telefonni tasdiqlash»ni bosing.';
    status.textContent='Kompyuter tasdig‘i kutilmoqda…';
    if(!document.hidden)q('[data-close]').focus();
    void run('confirm');
  }
  function leaveScanner(){
    if(panel.dataset.scanner!=='open')return;
    if(qrScanned){finishQrScan();return;}
    stopCamera();
    stage('scan');
    status.textContent=verifying?'QR tekshiruvi yakunlanmoqda…':'QR skaneri yopildi.';
    if(!verifying)scan.focus();
  }
  scannerBack.onclick=leaveScanner;
  panel.oncancel=event=>{
    if(panel.dataset.scanner==='open'){
      event.preventDefault();
      leaveScanner();
    }
  };
  function renewAfterError(){
    stage('scan','warning');
    action='renew';deadline=0;confirmFaults=0;
    qrScanned=false;
    networkTip.hidden=false;
    stopCamera();
    scan.hidden=true;
    btn.hidden=true;
    restart.hidden=false;
    status.textContent='Ulanish yakunlanmadi. Yangi QR bilan qayta urinib ko‘ring.';
  }
  scan.onclick=async()=>{
    if(scan.disabled || busy || verifying || qrScanned)return;
    if(pairingPhoneNetwork()===false){
      stage('scan','warning');
      status.textContent='Wi‑Fi yoqilmagan. Ikki qurilmani bir tarmoqqa ulang.';
      return;
    }
    const epoch=++scanEpoch;
    const active=()=>epoch===scanEpoch && panel.open && !document.hidden;
    scan.disabled=true;btn.hidden=true;
    panel.dataset.scanner='open';
    camera.hidden=false;
    scannerBack.focus();
    stage('camera');
    status.textContent='Platformadagi QR kodni kameraga ko‘rsating.';
    try{
      await import('./jsQR-1.4.js');
      if(!active())return;
      const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false});
      if(!active()){stream.getTracks().forEach(track=>track.stop());return;}
      video.srcObject=stream;
      camera.hidden=false;
      video.hidden=false;
      await video.play();
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
      while(active()){
        if(video.readyState>=2 && video.videoWidth>0 && video.videoHeight>0){
          const w=Math.min(video.videoWidth,720), h=Math.max(1,Math.round(w*video.videoHeight/video.videoWidth));
          if(canvas.width!==w || canvas.height!==h){canvas.width=w;canvas.height=h;}
          ctx.drawImage(video,0,0,w,h);
          const data=ctx.getImageData(0,0,w,h);
          const result=window.jsQR(data.data,w,h,{inversionAttempts:'dontInvert'});
          if(!result)outline.setAttribute('hidden','');
          if(result){
            const matches=isPairingQr(result.data);
            markQr(result.location,w,h,matches?'checking':'different');
            if(matches){
              // Freeze the detected frame, then release the camera. Green is
              // shown only when the server accepts the current challenge.
              frameView.width=w;frameView.height=h;
              frameView.getContext('2d').drawImage(canvas,0,0);
              frameView.hidden=false;video.hidden=true;
              stream.getTracks().forEach(track=>track.stop());
              video.srcObject=null;
              stage('verify');
              status.textContent='Topildi. QR tekshirilmoqda…';
              let verified;
              verifying=true;
              try{verified=await api({action:'scan',qr:result.data});}
              catch{}
              finally{verifying=false;}
              if(!active()){
                if(panel.open){
                  if(verified?.scanned)await run('restart');
                  else{scan.disabled=false;status.textContent='QR skaneri yopildi.';}
                }
                return;
              }
              if(verified?.scanned!==true){renewAfterError();return;}
              markQr(result.location,w,h,'verified');
              badge.hidden=false;
              networkTip.hidden=true;
              deadline=performance.now()+120000;
              qrScanned=true;
              scan.hidden=true;
              status.textContent='';
              scannerDoneTimer=setTimeout(finishQrScan,QR_SUCCESS_HOLD_MS);
              return;
            }
            status.textContent='Bu boshqa QR kod. Joriy juftlash kodini ko‘rsating.';
          }
        }
        await new Promise(resolve=>setTimeout(resolve,125));
      }
    }catch(error){
      if(active()){
        stage('scan','warning',Math.max(0,(deadline-performance.now())/1000));
        status.textContent=error?.name==='NotAllowedError'?'Kameraga ruxsat yo‘q. Telefon sozlamalari → Deutsch B1 → Ruxsatlar → Kamera.':'Kamera ishlamadi. Kamerani ishlatayotgan boshqa ilovani yoping va qayta skanerlang.';
        scan.textContent='Qayta skanerlash';
      }
    }finally{
      if(epoch===scanEpoch){
        stopCamera(qrScanned);
        if(!qrScanned && panel.open && !document.hidden && !scan.hidden)scan.focus();
      }
    }
  };
  const hideCamera=()=>{
    if(!document.hidden)return;
    if(phone && action==='scan' && !qrScanned && !camera.hidden){
      stage('scan','normal',Math.max(0,(deadline-performance.now())/1000));
      status.textContent='Kamera to‘xtatildi. Davom etish uchun QR kodni qayta skanerlang.';
    }
    if(!qrScanned)clearTimeout(scannerDoneTimer);
    stopCamera();
  };
  document.addEventListener('visibilitychange',hideCamera);
  async function run(task,id){
    if(busy || (phone && task==='confirm' && !qrScanned))return;
    busy=true;clearTimeout(timer);
    if(phone && task==='confirm' && pairingPhoneNetwork()===false){
      busy=false;
      stage(task==='confirm'?'approve':'prepare','warning',task==='confirm'?Math.max(0,(deadline-performance.now())/1000):null);
      status.textContent='Wi‑Fi uzilgan. Qurilmalarni bir xil Wi‑Fi tarmog‘iga yoki telefon hotspotiga ulang.';
      if(task==='confirm' && performance.now()<deadline)timer=setTimeout(()=>run('confirm'),2200);
      else if(task==='confirm')renewAfterError();
      return;
    }
    if(phone && task==='restart'){
      stopCamera();
      qrScanned=false;deadline=0;scan.hidden=true;btn.hidden=true;restart.hidden=true;
      stage('scan');
      status.textContent='Eski urinishlar bekor qilinmoqda…';
    }
    if(task!=='status')btn.disabled=true;
    cancelPair.disabled=restart.disabled=task!=='status';
    try{
      const r=await api({action:task,id,...(!phone && ['open','restart'].includes(task)?{qrOnly:true}:{})});
      if(!panel.open){
        if(['install','open','restart','revoke'].includes(task))api({action:'close'}).catch(()=>{});
        return;
      }
      if(phone){
        if(task==='restart'){
          stage('scan',r.renewed?'normal':'warning');
          action='scan';current=null;qrScanned=false;
          stopCamera();
          scan.hidden=false;btn.hidden=true;
          scan.textContent='QR kodni skanerlash';
          info.textContent='Platformadagi yangi QR kodni skanerlang.';
          status.textContent=r.renewed?'Yangi kod tayyor.':'Kompyuterdagi Wi-Fi oynasida «Yangi QR»ni bosing.';
        }else if(task==='confirm' && r.pending && performance.now()<deadline){
          confirmFaults=0;stage('approve','normal',Math.max(0,(deadline-performance.now())/1000));
          status.textContent='Kompyuter tasdig‘i kutilmoqda…';
          timer=setTimeout(()=>run('confirm'),1200);
        }else if(task==='confirm' && r.paired){
          stage(first?'sync':'done');
          info.textContent=first?'Ulandi. Darslar avtomatik yuklanadi.':'Ulanish muvaffaqiyatli.';
          status.textContent='✓ Wi‑Fi ulandi';
          restart.hidden=true;
          const done=()=>{if(panel.open)panel.close();checkLink();profileSync.libraryPoll();};
          timer=setTimeout(done,matchMedia('(prefers-reduced-motion: reduce)').matches?0:550);
        }else if(task==='confirm')renewAfterError();
        return;
      }
      const devices=r.devices||{}, paired=Object.keys(devices).length>0;
      if(wasPaired && !paired)recentlyDisconnected=true;
      if(paired || task==='open')recentlyDisconnected=false;
      wasPaired=paired;
      if(initialDesktop){
        initialDesktop=false;
        if(!paired && !(r.seconds>0) && !!r.ip){
          busy=false;
          await run('open');
          return;
        }
      }
      const candidatesBox=q('[data-candidates]');
      const candidates=Array.isArray(r.candidates)?r.candidates:(r.candidate?[r.candidate]:[]);
      current=candidates.find(c=>c.id===selectedId)||candidates[0]||null;
      selectedId=current?.id||'';
      if(windowOpen && !(r.seconds>0) && !Object.keys(r.devices||{}).length && task==='status')expired=true;
      if(r.seconds>0 || ['open','restart','close','revoke'].includes(task))expired=false;
      windowOpen=r.seconds>0;
      action=current?'approve':windowOpen?'close':'open';
      pairImage.hidden=!(windowOpen && r.pairQr && !current);
      q('[data-pair-qr]').hidden=pairImage.hidden;
      const candKey=JSON.stringify([candidates.map(c=>[c.id,c.name,c.address,c.approved]),selectedId,windowOpen]);
      if(candKey!==candidateList){
        candidateList=candKey;
        candidatesBox.replaceChildren();
        candidatesBox.hidden=!candidates.length || !windowOpen;
        for(const item of candidates){
          const row=document.createElement('div'),pick=document.createElement('button'),reject=document.createElement('button');
          pick.type='button';reject.type='button';
          pick.className='wifi-cand-pick';reject.className='wifi-cand-reject';
          pick.setAttribute('aria-pressed',String(item.id===selectedId));
          pick.textContent=item.name+(candidates.length>1?' · '+item.address:'')+(item.approved?' · Tasdiqlandi':' · QR skanerlandi');
          pick.onclick=()=>{selectedId=item.id;run('status');};
          reject.textContent='Rad etish';
          reject.onclick=()=>run('reject',item.id);
          row.append(pick,reject);
          candidatesBox.append(row);
        }
      }
      if(current){
        stage(current.approved?'finish':current.scanned?'approve':'scan','normal',r.seconds);
        btn.textContent=current.approved?'Telefon kutilmoqda…':'Telefonni tasdiqlash';
        info.textContent=current.approved?'Ruxsat berildi. Telefon ulanishni yakunlamoqda.':current.scanned?'QR kod skanerlandi. Telefoningizni tasdiqlang.':'Telefonda QR kodni skanerlang. Tasdiqlash tugmasi shundan keyin ochiladi.';
      }else{
        stage(windowOpen||expired?'scan':'prepare','normal',windowOpen?r.seconds:null);
        btn.textContent='QR kodni ko‘rsatish';
        info.textContent=windowOpen
          ?'Telefon ilovasida «QR kodni skanerlash»ni bosing va shu kodni o‘qing.'
          :recentlyDisconnected?'Telefon uzildi. Qayta ulash uchun yangi QR kod oching.':'Telefonni ulash uchun QR kodni oching.';
      }
      if(!pairImage.hidden && pairImage.dataset.key!==r.pairQr){
        const {default:qrcode}=await import('./qr-code.js');
        const image=qrcode(0,'M');
        image.addData(r.pairQr);image.make();
        pairImage.src=image.createDataURL(6,24);
        pairImage.dataset.key=r.pairQr;
      }
      status.textContent=windowOpen && !r.pairQr && !current?'QR uchun kompyuterning Wi‑Fi aloqasini tekshiring.':'';
      const qr=q('[data-install]');
      desktopError=false;
      const connected=!!r.connected;
      paintWifiSpeed(panel,connected,r.throughput);
      heading.textContent=connected?'Ulangan qurilmalar':'Qurilma ulash';
      btn.hidden=paired || (windowOpen && !current);
      networkTip.hidden=paired || !!current;
      cancelPair.hidden=!windowOpen;
      restart.textContent='Yangi QR';
      restart.hidden=!(windowOpen || expired || r.recoverable);
      if(expired){
        info.textContent='QR muddati tugadi. «Yangi QR»ni bosing va telefonda skanerlang.';
        status.textContent='Eski kod endi ishlamaydi.';
        btn.hidden=true;
      }
      if(paired)stage(connected?'done':'finish',connected?'success':r.recoverable?'normal':'warning');
      if(connected)status.textContent='✓ Wi‑Fi ulandi';
      if(paired)info.textContent=connected
        ?'Telefon platformaga ulangan. Boshqa telefon ulash uchun avval shu telefonni uzing.'
        :'Telefon juftlangan, lekin hozir ulanmagan. Ikkala qurilma bir xil Wi-Fi tarmog‘ida bo‘lsin.';
      q('section').setAttribute('aria-label',connected?'Ulangan qurilmalar':'Juftlangan qurilmalar');
      q('[data-checksum]').hidden=!r.sha256;
      q('[data-checksum] small').textContent=r.sha256||'';
      q('[data-certificate]').textContent=r.certificate?.toUpperCase().match(/.{4}/g)?.join(' ')||'';
      qr.hidden=paired || !r.download?.startsWith('https://') || !r.certificate;
      q('[data-install-wrap]').hidden=paired;
      if(!qr.hidden && qr.dataset.url!==r.download){
        const {default:qrcode}=await import('./qr-code.js');
        const image=qrcode(0,'M');
        image.addData(r.download);image.make();
        qr.querySelector('img').src=image.createDataURL(5,20);
        qr.dataset.url=r.download;
      }
      if(!paired && !windowOpen && !expired && !r.ip)
        status.textContent='Kompyuter Wi‑Fi tarmog‘iga ulanmagan. Tarmoqqa ulang va QR kodni oching.';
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
      if(panel.open && (paired || windowOpen || r.download || !phone))timer=setTimeout(()=>run('status'),windowOpen?800:connected?1000:3000);
    }catch{
      if(!panel.open)return;
      if(phone && task==='confirm'){
        if(performance.now()<deadline && ++confirmFaults<=2){
          stage('approve','warning',Math.max(0,(deadline-performance.now())/1000));
          status.textContent='Javob kechikmoqda. Aloqa qayta tekshiriladi…';
          timer=setTimeout(()=>run('confirm'),1500);
        }else renewAfterError();
        return;
      }
      if(phone){
        stage('scan','warning');
        action='scan';btn.hidden=true;scan.hidden=false;restart.hidden=true;
        info.textContent='Kompyuterdagi Wi-Fi oynasida «Telefon ulash» yoki «Yangi QR»ni bosing.';
        status.textContent='Ikki qurilma bir tarmoqda ekanini tekshiring, keyin yangi kodni skanerlang.';
      }else{
        desktopError=true;stage('prepare','warning');
        cancelPair.hidden=true;restart.hidden=true;
        q('[data-pair-qr]').hidden=true;
        paintWifiSpeed(panel,false);btn.hidden=false;btn.textContent='Qayta tekshirish';
        action=task==='install'?'install':'status';
        timer=setTimeout(()=>run(action),3500);
        status.textContent='Serverni va juftlash vaqtini tekshiring. Zarur bo‘lsa, «Yangi QR»ni bosing.';
      }
    }finally{
      busy=false;
      cancelPair.disabled=restart.disabled=false;
      btn.disabled=!phone && !desktopError && !!current && (!current.scanned || !!current.approved);
    }
  }
  btn.onclick=()=>run(action,current?.id);
  restart.onclick=()=>run('restart');
  cancelPair.onclick=()=>run('close');
  q('[data-install-wrap]').ontoggle=event=>{if(!phone && event.currentTarget.open && !q('[data-install]').dataset.url)run('install');};
  q('[data-close]').onclick=()=>panel.close();
  panel.onclose=()=>{
    document.removeEventListener('visibilitychange',hideCamera);
    stopCamera();
    clearTimeout(timer);clearTimeout(scannerDoneTimer);clearInterval(clockTimer);
    if(!phone)api({action:'close'}).catch(()=>{});
    panel.remove();
    if(typeof onExit==='function')onExit();
  };
  panel.showModal();
  if(!phone)run('status');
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
    <button type="button" data-action-wifi>Ulanishni tekshirish</button>
    <p data-probe-status role="status" hidden></p>
    <button type="button" data-logout aria-expanded="false" aria-controls="link-logout-confirm">Chiqish</button>
    <section id="link-logout-confirm" data-logout-confirm hidden>
      <p>Bu telefon platformadan uziladi. Qayta ulanish uchun yangi QR kodni skanerlaysiz. Darslar, lug‘at va natijalar o‘chmaydi.</p>
      <p data-logout-status role="status"></p>
      <div><button type="button" data-logout-cancel>Bekor qilish</button>
      <button type="button" data-logout-accept>Chiqishni tasdiqlash</button></div>
    </section>`;
  const q=s=>panel.querySelector(s);
  let speedCancel=null, speedSample, loggingOut=false;
  const logout=q('[data-logout]'), confirm=q('[data-logout-confirm]'), result=q('[data-logout-status]');
  const cancel=q('[data-logout-cancel]'), accept=q('[data-logout-accept]');
  function toggleLogout(open){
    confirm.hidden=!open;
    logout.setAttribute('aria-expanded',String(open));
    result.textContent='';
    (open?cancel:logout).focus();
  }
  logout.onclick=()=>toggleLogout(confirm.hidden);
  cancel.onclick=()=>toggleLogout(false);
  accept.onclick=async()=>{
    if(loggingOut)return;
    loggingOut=true;
    for(const item of [accept,cancel,logout,q('[data-close]'),q('[data-action-wifi]')])item.disabled=true;
    result.textContent='Platformadan chiqilmoqda…';
    try{
      const response=await fetch(androidBase+'/pair',{method:'POST',headers:{
        'Content-Type':'application/json','X-Deutsch-Profile':'1'},
        body:'{"action":"logout"}'
      });
      if(!response.ok || !(await response.json()).loggedOut)throw Error();
      // Let the existing first-launch flow open QR pairing, without clearing study storage.
      window.location.reload();
    }catch{
      result.textContent='Chiqishni yakunlab bo‘lmadi. Kompyuterdagi platforma ochiqligini tekshirib, qayta urinib ko‘ring.';
      loggingOut=false;
      for(const item of [accept,cancel,logout,q('[data-close]'),q('[data-action-wifi]')])item.disabled=false;
    }
  };
  panel.oncancel=e=>{
    if(loggingOut)e.preventDefault();
    else if(!confirm.hidden){e.preventDefault();toggleLogout(false);}
  };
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
  const checkButton=q('[data-action-wifi]'), probeStatus=q('[data-probe-status]');
  checkButton.onclick=async()=>{
    if(checkButton.disabled || loggingOut)return;
    if(phoneLink.status==='offline'){
      panel.close();
      openWifi({manual:true});
      return;
    }
    checkButton.disabled=true;
    checkButton.setAttribute('aria-busy','true');
    probeStatus.hidden=false;
    probeStatus.dataset.probeState='checking';
    probeStatus.textContent='Eco tizimi bilan aloqa tekshirilmoqda…';
    try{
      const outcome=await checkLink();
      if(!panel.open || loggingOut)return;
      probeStatus.dataset.probeState=outcome?.connected?'ok':'error';
      probeStatus.textContent=outcome?.connected
        ?'✓ Platforma javob berdi · '+outcome.ms+' ms'
        :outcome?.network?'Platforma javob bermadi. Kompyuterdagi Deutsch B1 ochiqligini tekshiring.'
        :'Telefon Wi-Fi tarmog‘iga ulanmagan.';
    }finally{
      checkButton.setAttribute('aria-busy','false');
      if(!loggingOut)checkButton.disabled=false;
    }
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
  set('#wifi-heading',connected?'Ulangan qurilmalar':waiting?'Ulanish kutilmoqda':'QR orqali ulash');
  set('[data-info]',connected?'Telefoningiz kompyuterga ulangan.':waiting
    ?(wifi?'Kompyuterdagi platforma ochiq va bir xil Wi-Fi tarmog‘ida ekanini tekshiring.':
      'Kompyuterga ulanish uchun telefonda Wi-Fi yoki hotspotni yoqing.')
    :'Saqlangan ulanish yo‘q. Qayta ulanish uchun platformadagi QR kodni skanerlang.');
  q('[data-link-peers]').hidden=!connected;
  set('[data-computer]',connected?'Kompyuter'+(computer?' · '+computer:''):'');
  set('[data-phone]',connected?(deviceName||'Telefon')+' · Shu telefon':'');
  set('[data-action-wifi]',status==='offline'?'QR orqali ulash':'Ulanishni tekshirish');
  q('[data-logout]').hidden=status==='offline';
}
function paintLink(connected, network, pending=false){
  const phone=Boolean(window.androidBase);
  const status=phone?phoneLink.status:connected?'connected':pending?'waiting':network?'ready':'offline';
  const label=phone
    ?({connected:'Ulangan qurilmalar',waiting:'Ulanish kutilmoqda',offline:'QR orqali ulash'})[status]
    :({connected:'Ulangan qurilmalar',waiting:'Ulanish kutilmoqda',ready:'Qurilma ulash',offline:'Wi-Fi aloqasi yo‘q'})[status];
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
let checkingLink;
function checkLink(){
  if(document.hidden)return Promise.resolve();
  if(!checkingLink)checkingLink=runLinkCheck().finally(()=>{checkingLink=undefined;});
  return checkingLink;
}
async function runLinkCheck(){
  let network=false,connected=false,link,pending=false,ms;
  try{
    if(window.androidBase){
      link=JSON.parse(prompt('deutsch-android',JSON.stringify({action:'library'})));
      network=link.wifi;
      if(link.paired) window.studyTransferFeedback?.videoReceipt(link.videoReceipt);
      if(network && link.paired)({connected,ms}=await probePhoneEco());
    }else{
      const signal=AbortSignal.timeout(4500);
      const response=await fetch('/api/pair',{method:'POST',headers:{'X-Deutsch-Profile':'1'},body:'{"action":"status"}',signal});
      if(!response.ok)throw Error();
      const status=await response.json();
      network=!!status.ip && navigator.onLine;
      connected=status.connected;
      pending=!!status.seconds || Object.keys(status.devices||{}).length>0;
    }
  }catch{}
  finally{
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
  return {connected,network,ms};
}
document.addEventListener('DOMContentLoaded',checkLink);
document.addEventListener('visibilitychange',checkLink);
for(const event of ['online','offline'])window.addEventListener(event,checkLink);
setInterval(checkLink,5000);
