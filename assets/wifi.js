function openWifi(){
  if(document.querySelector('#wifi-dialog'))return;
  const phone=Boolean(window.androidBase), panel=document.createElement('dialog');
  panel.id='wifi-dialog';
  panel.setAttribute('aria-labelledby','wifi-heading');
  panel.innerHTML=`
    <div><h2 id="wifi-heading">Wi-Fi orqali ulash</h2><button data-close aria-label="Yopish">×</button></div>
    <p data-info></p>
    <details hidden><summary>IP manzilini qo‘lda kiritish</summary><input aria-label="Kompyuter IP manzili" inputmode="decimal" placeholder="192.168.…"></details>
    <strong data-code hidden></strong>
    <p role="status"></p>
    <button data-action-wifi></button>
    <section></section>`;
  document.body.append(panel);
  const q=s=>panel.querySelector(s), btn=q('[data-action-wifi]'), info=q('[data-info]'), status=q('[role=status]'), code=q('[data-code]');
  let action=phone?'search':'open',current,timer,windowOpen=false,busy=false,deviceList='';
  info.textContent=phone?'Kompyuterda Wi-Fi → Telefon ulashni bosing. Ikkala qurilma bir tarmoqda bo‘lsin.':'Kompyuter va telefonni bir Wi-Fi tarmog‘iga ulang.';
  q('details').hidden=!phone;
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
  async function run(task,id){
    if(busy)return;
    busy=true;clearTimeout(timer);
    const urlIP=q('input').value.trim();
    if(task!=='status')btn.disabled=true;
    if(task==='search')status.textContent='Kompyuter qidirilmoqda…';
    try{
      const r=await api({action:task,id,ip:urlIP,code:current?.code});
      if(!panel.open){
        if(task==='open')api({action:'close'}).catch(()=>{});
        return;
      }
      if(phone){
        if(task==='search'){
          current=r;action='confirm';compare(r.code);q('details').hidden=true;
          status.textContent='Kompyuter · '+r.ip;
        }else{
          panel.close();showToast('Wi-Fi ulandi.','success');profileSync.libraryPoll();
        }
        return;
      }
      current=r.candidate;
      windowOpen=r.seconds>0;
      action=current?'approve':windowOpen?'close':'open';
      code.hidden=!current;
      if(current)compare(current.code);
      else{
        btn.textContent=windowOpen?'Bekor qilish':'Telefon ulash';
        info.textContent=windowOpen?'Telefonda ＋ → Wi-Fi orqali ulash → Kompyuterni topish tugmasini bosing.':
          'Kompyuter va telefonni bir Wi-Fi tarmog‘iga ulang.';
      }
      status.textContent=windowOpen?[current?.name||'Telefon kutilmoqda',r.ip,r.seconds+' s'].join(' · '):
        task==='approve'?'Ruxsat berildi. Telefonda ham tasdiqlang.':task==='revoke'?'Ruxsat bekor qilindi.':'';
      if(JSON.stringify(r.devices)!==deviceList){
        deviceList=JSON.stringify(r.devices);
        q('section').replaceChildren();
        for(const [id,name] of Object.entries(r.devices)){
          const row=document.createElement('div'),remove=document.createElement('button');
          row.textContent=name+(id==='legacy'?'':' · '+id.slice(0,4));
          remove.textContent='Uzish';
          remove.onclick=()=>{
            if(remove.textContent==='Uzish'){remove.textContent='Tasdiqlash';setTimeout(()=>remove.textContent='Uzish',4000);}
            else run('revoke',id);
          };
          row.append(remove);q('section').append(row);
        }
      }
      if(windowOpen)timer=setTimeout(()=>run('status'),800);
    }catch{
      status.textContent=phone?(task==='confirm'?'Avval kompyuterda tasdiqlang. Vaqt tugagan bo‘lsa, oynani qayta oching.':'Kompyuter topilmadi. Juftlashni qayta oching yoki IP manzilini kiriting.'):
        'Serverni va juftlash vaqtini tekshiring. Qayta ulash uchun oynani qayta oching.';
    }finally{busy=false;btn.disabled=false;}
  }
  btn.onclick=()=>run(action,current?.id);
  q('[data-close]').onclick=()=>panel.close();
  panel.onclose=()=>{
    clearTimeout(timer);
    if(windowOpen)api({action:'close'}).catch(()=>{});
    panel.remove();
  };
  panel.showModal();
  if(!phone)run('status');
}
document.querySelector('#wifi-link').onclick=openWifi;
