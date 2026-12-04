function openWifi(){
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
    <img hidden data-pair-image alt="Telefonni juftlash QR kodi" style="margin:auto;max-width:100%">
    <button hidden data-scan style="width:100%;padding:12px;border-radius:12px;background:#fbbf24;color:#0f172a;font-weight:700">QR kodni skanerlash</button>
    <video hidden playsinline muted style="width:100%;max-height:35vh;border-radius:12px"></video>
    <strong data-code hidden></strong>
    <p role="status"></p>
    <button data-action-wifi></button>
    <section></section>`;
  document.body.append(panel);
  const q=s=>panel.querySelector(s), btn=q('[data-action-wifi]'), info=q('[data-info]'), status=q('[role=status]'), code=q('[data-code]');
  let action=phone?'search':'open',current,timer,windowOpen=false,busy=false,deviceList='';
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
  function compare(value){
    code.hidden=false;code.textContent=value.match(/.{4}/g).join(' ');
    info.textContent='Kod ikkala ekranda aynan bir xil bo‘lsa, avval kompyuterda, keyin telefonda tasdiqlang.';
    btn.textContent='Kod bir xil · Tasdiqlash';
  }
  const scan=q('[data-scan]'), video=q('video'), pairImage=q('[data-pair-image]');
  const payload=r=>'B1:'+r.id+':'+r.code;
  let scanning=false, deadline=0;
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
      video.srcObject=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false});
      if(!scanning || document.hidden)return;
      video.hidden=false;
      await video.play();
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
      canvas.width=640;canvas.height=Math.round(640*video.videoHeight/video.videoWidth);
      while(scanning && panel.open && performance.now()<deadline){
        ctx.drawImage(video,0,0,canvas.width,canvas.height);
        const frame=ctx.getImageData(0,0,canvas.width,canvas.height);
        const result=window.jsQR(frame.data,frame.width,frame.height,{inversionAttempts:'dontInvert'});
        if(result?.data===payload(current)){
          scan.hidden=true;
          info.textContent='QR kod mos keldi. Kompyuterda tasdiqlang.';
          status.textContent='Ruxsat kutilmoqda…';
          timer=setTimeout(()=>run('confirm'),900);
          return;
        }
        if(result)status.textContent='Bu kod mos emas. Joriy juftlash kodini skanerlang.';
        await new Promise(resolve=>setTimeout(resolve,200));
      }
      if(performance.now()>=deadline)status.textContent='Vaqt tugadi. Juftlashni qayta oching.';
    }catch{
      status.textContent='Kameraga ruxsat bering yoki ikkala ekrandagi kodni solishtiring.';
    }finally{
      stopCamera();scan.disabled=false;btn.hidden=scan.hidden;
    }
  };
  const hideCamera=()=>{if(document.hidden)stopCamera()};
  document.addEventListener('visibilitychange',hideCamera);
  async function run(task,id){
    if(busy)return;
    busy=true;clearTimeout(timer);
    const urlIP=q('input').value.trim();
    if(task!=='status')btn.disabled=true;
    if(task==='search')status.textContent='Kompyuter qidirilmoqda…';
    try{
      const r=await api({action:task,id,ip:urlIP,code:current?.code});
      if(!panel.open){
        if(['install','open','revoke'].includes(task))api({action:'close'}).catch(()=>{});
        return;
      }
      if(phone){
        if(task==='search'){
          current=r;action='confirm';compare(r.code);q('details:not([data-checksum])').hidden=true;
          deadline=performance.now()+120000;
          scan.hidden=false;
          info.textContent='Juftlash QR kodini skanerlang yoki ikkala kodni solishtirib, avval kompyuterda tasdiqlang.';
          status.textContent='Kompyuter · '+r.ip;
        }else{
          panel.close();showToast('Wi-Fi ulandi.','success');checkLink();profileSync.libraryPoll();
        }
        return;
      }
      current=r.candidate;
      windowOpen=r.seconds>0;
      action=current?'approve':windowOpen?'close':'open';
      code.hidden=!current;
      pairImage.hidden=!current;
      if(current){
        compare(current.code);
        info.textContent='Telefonda QR kodni skanerlang. Faqat telefoningizda «QR kod mos keldi» chiqsa yoki ikkala kod bir xil bo‘lsa tasdiqlang.';
        if(pairImage.dataset.key!==payload(current)){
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
        task==='approve'?'Ruxsat berildi. Qo‘lda ulayotgan bo‘lsangiz, telefonda ham tasdiqlang.':task==='revoke'?'Ruxsat bekor qilindi.':'';
      const paired=Object.keys(r.devices).length>0, qr=q('[data-install]');
      btn.hidden=paired;
      if(paired)info.textContent='Bitta telefon juftlangan. Boshqasini ulash uchun avval shu telefonni uzing.';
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
      if(JSON.stringify(r.devices)!==deviceList){
        deviceList=JSON.stringify(r.devices);
        q('section').replaceChildren();
        for(const [id,name] of Object.entries(r.devices)){
          const row=document.createElement('div'),remove=document.createElement('button');
          row.textContent=name;
          remove.textContent='Uzish';
          remove.onclick=()=>{
            if(remove.textContent==='Uzish'){remove.textContent='Tasdiqlash';setTimeout(()=>remove.textContent='Uzish',4000);}
            else run('revoke',id);
          };
          row.append(remove);q('section').append(row);
        }
      }
      if(panel.open && (windowOpen || r.download))timer=setTimeout(()=>run('status'),windowOpen?800:3000);
    }catch{
      if(phone && task==='confirm' && scan.hidden && panel.open && performance.now()<deadline){
        timer=setTimeout(()=>run('confirm'),2200);
        return;
      }
      status.textContent=phone?(task==='confirm'?'Avval kompyuterda tasdiqlang. Vaqt tugagan bo‘lsa, oynani qayta oching.':'Kompyuter topilmadi. Juftlashni qayta oching yoki IP manzilini kiriting.'):
        'Serverni va juftlash vaqtini tekshiring. Qayta ulash uchun oynani qayta oching.';
    }finally{busy=false;btn.disabled=false;}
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
  run(phone?'search':'install');
}
document.querySelector('#wifi-link').onclick=openWifi;

function paintLink(connected, network){
  const status=connected?'connected':network?'waiting':'offline';
  const peer=window.androidBase?'Kompyuter':'Telefon';
  const label=connected?peer+' ulangan':network?peer+' kutilmoqda':'Wi-Fi aloqasi yo‘q';
  document.querySelectorAll('#wifi-link,[data-wifi],[data-link-indicator]').forEach(button=>{
    button.dataset.connection=status;
    button.title=label;
    button.setAttribute('aria-label','Wi-Fi orqali ulash · '+label);
  });
  document.querySelectorAll('[data-link-description]').forEach(el=>el.textContent=label);
}
let checkingLink=false;
async function checkLink(){
  if(document.hidden || checkingLink)return;
  checkingLink=true;
  let network=false,connected=false;
  try{
    const signal=AbortSignal.timeout(4500);
    if(window.androidBase){
      const link=JSON.parse(prompt('deutsch-android',JSON.stringify({action:'library'})));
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
    }
  }catch{}
  finally{
    checkingLink=false;
    paintLink(connected,network);
    window.androidLinkStatus?.(connected);
  }
}
document.addEventListener('DOMContentLoaded',checkLink);
document.addEventListener('visibilitychange',checkLink);
for(const event of ['online','offline'])window.addEventListener(event,checkLink);
setInterval(checkLink,5000);
