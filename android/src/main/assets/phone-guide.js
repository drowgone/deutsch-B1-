(() => {
  'use strict';
  const seenKey='deutsch-b1.android-guide.v1';
  const topics=[
    ['welcome','compass','Deutsch B1 ga xush kelibsiz!',
      'Men sizga ilovaning asosiy qismlarini ko‘rsataman. Har bir bosqichdagi kartada qaysi tugmaga bosish yozilgan. Xohlasangiz, hozir o‘tkazib yuboring va keyin “Qo‘llanma”dan qayting.',
      ['Asosiy','Darslar','Lug‘at','Kartalar','Media','Aloqa']],
    ['link','qr-code','Kompyuterga QR orqali ulaning',
      'Ikkala qurilmani bir Wi‑Fi tarmog‘iga yoki telefon hotspotiga ulang. Kompyuterda Wi‑Fi belgisi → “Telefon ulash”ni bosing. Telefonda kompyuterni toping, QR kodni kamera bilan skanerlang va kompyuterda tasdiqlang. Darslar yuklanishi tugashini kuting.',
      ['Kompyuterni topish','QR kodni skanerlash','Kompyuterda tasdiqlash']],
    ['link-status','monitor','Aloqa belgisini tushuning',
      'Pastdagi “Aloqa” yashil bo‘lsa, bosib ulangan qurilmalarni ko‘ring. Sariq bo‘lsa, ulanish kutilmoqda. Oq bo‘lsa, “Kompyuterni topish” ochiladi. Faqat o‘zingiz ochgan QR kodni skanerlang.',
      ['Ulangan','Kutish','Topish']],
    ['today','house','Asosiy sahifa: bugun va faollik',
      '“Bugun”da oxirgi darsni davom ettiring, kun so‘zi va qoidalarni ko‘ring. “Faollik”da kun, hafta yoki oyni tanlab, o‘qish vaqtingiz va mashq natijalarini tekshiring.',
      ['Bugun','Faollik','Davom etish'],'dashboard'],
    ['timer','timer','Taymer va Pomodoro',
      'Asosiy sahifada taymer kartasini oching. Oddiy taymerda vaqtni, Pomodoroda ish va tanaffus sikllarini tanlang. Boshqa sahifaga o‘tsangiz ham u davom etadi. Tanaffus eslatmasi uchun bildirishnomaga ruxsat bering.',
      ['Taymer','Pomodoro','Boshlash'],'dashboard'],
    ['lessons','book-open','Darsni tanlang va mustahkamlang',
      'Pastdagi “Darslar”ga kiring. “Dars tanlash”dan mavzu yoki raqam bo‘yicha qidiring. “Qoida”, “Mashq”, “Matn”, “Goethe” va “So‘zlar”ni navbat bilan ko‘ring. “Test” orqali darsni qanchalik o‘zlashtirganingizni tekshiring.',
      ['Dars tanlash','Qoida','Mashq','Matn','Test'],'lessons'],
    ['grammar','book-marked','Grammatika jadvallari',
      '“Darslar” ichidan “Grammatika”ni tanlang. Kelishiklar, fe’llar, artikllar, gap tartibi va inkorni solishtiring. Jadvalni kichik ekranda satrma-satr o‘qish mumkin.',
      ['Kelishik','Fe’llar','Artikl','Gap','Inkor'],'grammar'],
    ['goethe','award','Goethe imtihoniga tayyorlaning',
      '“Goethe”da “Matnlar” va “Imtihon” bor. Darajangizga mos matnni o‘qing, topshiriq bo‘yicha yozing, audio tinglang yoki ovoz chiqarib gapiring. Notanish so‘zga tegib tursangiz, mavjud tarjimasi ko‘rinadi.',
      ['Matnlar','Imtihon','Yozish','Tinglash','Gapirish'],'goethe'],
    ['vocab','languages','Lug‘atni qidiring va tartiblang',
      'Nemischa so‘z yoki o‘zbekcha tarjimani yozing. Ovoz belgisidan talaffuzni eshiting. So‘zni sevimliga qo‘shing yoki yodlangan deb belgilang. Filtr tugmasi orqali dars va so‘z turini tanlang yoki ro‘yxatni eksport qiling.',
      ['So‘z yoki tarjima','Filtrlar','Sevimli','Yodlangan'],'vocab'],
    ['practice','layers','Kartalar, o‘yinlar va SRS',
      'Kartani aylantirishdan oldin javobni eslang. Qiyinlikni baholasangiz, SRS so‘zni keyin yana taklif qiladi. Artikl, juftlik, imlo, test va gap tuzish rejimlarini ham shu yerda sinang.',
      ['Karta','Artikl','Juft','Yozish','Test','SRS','Gap'],'practice'],
    ['widgets','layout-grid','Bosh ekranga vidjet qo‘shing',
      'Kartalar bo‘limidagi “Vidjetlar”ni oching. Kun so‘zi, kartalar yoki mashqlardan birini tanlang. Telefon ruxsat bersa, vidjetni asosiy ekranga mahkamlang.',
      ['Kartalar','Vidjetlar'],'practice'],
    ['video','clapperboard','Film va subtitr bilan mashq qiling',
      '“Media” → “Movie”da film va subtitr yo‘lini tanlang. Jumlani qayta tinglab, ovoz chiqarib takrorlang. To‘liq ekran tugmasi video maydonini kengaytiradi. Mahalliy film kutubxonasi kompyuter orqali keladi.',
      ['Media','Movie','Subtitr','To‘liq ekran'],'movie'],
    ['tv','tv','Jonli TV va yozuvlar',
      '“Media” → “TV”dan efir tanlang. Mavjud bo‘lsa, yozish tugmasi orqali parchani saqlang. Yozuv tugaganda, kompyuter bilan aloqa bo‘lsa, u platformaga yuboriladi.',
      ['Media','TV','Yozish'],'movie'],
    ['import','file-up','Dars yoki so‘z qo‘shing',
      'Yuqoridagi “+” orqali darsning JSON faylini tanlang yoki matnini qo‘ying. Ilova avval tekshiradi, keyin siz tasdiqlaysiz. Lug‘at sahifasidagi “+” esa bitta so‘zni qo‘shadi.',
      ['Dars qo‘shish','JSON fayl tanlash','Qo‘shish']],
    ['toolbar','settings','Qidiruv, ovoz va rang rejimi',
      'Yuqoridagi lupa orqali dars yoki so‘zni toping. Ovoz belgisidan nemischa ovoz va tezlikni tanlang. Quyosh-oy belgisi rang rejimini almashtiradi. Pastki panellar scroll paytida yashirinadi; orqaga scroll qilsangiz, qaytadi.',
      ['Qidiruv','Ovoz','Rang rejimi','Qo‘llanma']],
    ['backup','archive','Sinxronlash va zaxira',
      'Telefon platformaga ulanganda saqlangan dars, lug‘at va natijalar almashadi. To‘liq zaxira, jumladan media fayllari uchun, kompyuterdagi platformada “Zaxira nusxalari”dan “Butun loyiha (.tar)”ni tanlang. Avval sinxronlash tugashini kuting.',
      ['Aloqa','Zaxira nusxalari','Butun loyiha']],
    ['done','check','Tayyor, boshlash mumkin!',
      'Qo‘llanmani istalgan payt tepadagi “?” belgisidan qayta ochishingiz mumkin. Birinchi ochilishda yakunlaganingiz yoki o‘tkazib yuborganingizdan keyin odatiy QR ulash oynasi ochiladi.',
      ['Yakunlash','? Qo‘llanma']]
  ];
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const portrait='assets/avatar/pixel-qahramon/portrait.png';
  let dialog,index=0,resolveOpen,originalFocus,mode='replay',actorRun,seenInMemory=false;
  const q=selector=>dialog.querySelector(selector);
  function seen(){
    try{return seenInMemory || localStorage.getItem(seenKey)==='1';}
    catch{return seenInMemory;}
  }
  function saveSeen(){
    seenInMemory=true;
    try{localStorage.setItem(seenKey,'1');}catch{}
  }
  function setActor(){
    const actor=q('[data-guide-actor]');
    const frames=typeof avatarFrames!=='undefined' ? avatarFrames['point:right'] : null;
    cancelAnimationFrame(actorRun);
    actor.src=frames?.[Math.min(2,frames.length-1)] || portrait;
    if(reduced.matches || !frames?.length)return;
    const started=performance.now();
    const tick=now=>{
      if(!dialog.open || reduced.matches)return;
      const frame=Math.min(frames.length-1,Math.floor((now-started)/65));
      if(actor.getAttribute('src')!==frames[frame])actor.src=frames[frame];
      if(frame<frames.length-1)actorRun=requestAnimationFrame(tick);
    };
    actorRun=requestAnimationFrame(tick);
  }
  function showStep(){
    const [id,icon,title,copy,chips,tab]=topics[index];
    const step=q('[data-guide-step]');
    step.dataset.topic=id;
    q('#phone-guide-title').textContent=title;
    q('#phone-guide-description').textContent=copy;
    q('[data-guide-count]').textContent=(index+1)+' / '+topics.length;
    q('progress').max=topics.length;
    q('progress').value=index+1;
    const picker=q('select');
    picker.value=String(index);
    const view=q('[data-guide-chips]');
    view.replaceChildren(...chips.map((text,i)=>{
      const chip=document.createElement('span');
      if(!i)chip.className='phone-guide-key';
      chip.textContent=text;
      return chip;
    }));
    q('[data-guide-icon]').innerHTML='<i data-lucide="'+icon+'"></i>';
    q('[data-guide-back]').hidden=index===0;
    q('[data-guide-next]').textContent=index===topics.length-1?'Yakunlash':index===0?'Boshlash':'Keyingi';
    q('[data-guide-open]').hidden=mode!=='replay' || !tab || document.querySelector('#app-root')?.getAttribute('aria-busy')!=='false';
    const scene=q('[data-guide-scene]');
    scene.classList.remove('phone-guide-arrive');
    void scene.offsetWidth;
    scene.classList.add('phone-guide-arrive');
    setActor();
    window.lucide?.createIcons();
  }
  function init(){
    if(dialog)return;
    dialog=document.createElement('dialog');
    dialog.id='phone-guide';
    dialog.setAttribute('aria-labelledby','phone-guide-title');
    dialog.setAttribute('aria-describedby','phone-guide-description');
    dialog.innerHTML=`
      <article class="phone-guide-card">
        <div class="phone-guide-top">
          <span class="phone-guide-brand">DE · QO‘LLANMA</span>
          <span data-guide-count></span>
        </div>
        <progress aria-label="Qo‘llanma jarayoni"></progress>
        <div data-guide-body>
          <div data-guide-scene aria-hidden="true">
            <img data-guide-actor alt="" draggable="false" src="${portrait}">
            <div class="phone-guide-demo"><span data-guide-icon></span><div data-guide-chips></div></div>
          </div>
          <div data-guide-step aria-live="polite" aria-atomic="true">
            <h2 id="phone-guide-title"></h2>
            <p id="phone-guide-description"></p>
          </div>
          <label class="phone-guide-topics">Mavzuni tanlash <select aria-label="Qo‘llanma mavzusi"></select></label>
          <button class="phone-guide-open" type="button" data-guide-open hidden>Bo‘limga o‘tish</button>
        </div>
        <div class="phone-guide-actions">
          <button type="button" data-guide-skip>O‘tkazib yuborish</button>
          <button type="button" data-guide-back>Orqaga</button>
          <button type="button" data-guide-next autofocus>Keyingi</button>
        </div>
      </article>`;
    const picker=q('select');
    topics.forEach((row,i)=>picker.add(new Option(row[2],i)));
    picker.onchange=()=>{index=Number(picker.value);showStep();};
    q('[data-guide-next]').onclick=()=>{
      if(index===topics.length-1)close();
      else{index++;showStep();q('[data-guide-body]').scrollTop=0;}
    };
    q('[data-guide-back]').onclick=()=>{
      if(index>0){index--;showStep();q('[data-guide-body]').scrollTop=0;
        if(index===0)q('[data-guide-next]').focus({preventScroll:true});}
    };
    q('[data-guide-skip]').onclick=close;
    q('[data-guide-open]').onclick=()=>{
      const tab=topics[index][5];
      close();
      if(tab)requestAnimationFrame(()=>window.androidNavigate?.(tab));
    };
    dialog.oncancel=e=>{e.preventDefault();close();};
    dialog.onclose=()=>{
      cancelAnimationFrame(actorRun);
      saveSeen();
      const fn=resolveOpen;resolveOpen=null;
      fn?.();
      const welcome=document.querySelector('#phone-welcome[open]');
      if(mode==='replay' || welcome)originalFocus?.focus?.({preventScroll:true});
    };
    document.body.append(dialog);
  }
  function close(){
    if(!dialog?.open)return false;
    saveSeen();
    dialog.close();
    return true;
  }
  function open(kind='replay'){
    const blockers=[...document.querySelectorAll('dialog[open]')];
    if(blockers.some(d=>!(kind==='welcome' && d.id==='phone-welcome')))return Promise.resolve();
    init();
    originalFocus=document.activeElement;
    mode=kind;
    index=0;
    q('[data-guide-skip]').textContent=kind==='first'?'O‘tkazib yuborish':'Yopish';
    return new Promise(resolve=>{
      resolveOpen=resolve;
      try{
        dialog.showModal();
        showStep();
        q('[data-guide-body]').scrollTop=0;
        q('[data-guide-next]').focus({preventScroll:true});
      }catch{
        if(dialog.open)dialog.close();
        resolveOpen=null;
        resolve();
      }
    });
  }
  window.phoneGuide={
    firstOpen:()=>seen()?Promise.resolve():open('first'),
    replay:()=>open('replay'),
    fromWelcome:()=>open('welcome'),
    close
  };
})();
