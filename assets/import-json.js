(() => {
  'use strict';
  const mib=1024*1024;
  const limits={lesson:8*mib,words:8*mib,backup:64*mib};
  const blocked=new Set(['__proto__','prototype','constructor']);
  const isRecord=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const bad=(path,note)=>{throw Error(path+' — '+note);};
  const sizeLimit=kind=>limits[kind]??limits.lesson;
  function checkSize(text,kind='lesson'){
    const max=sizeLimit(kind);
    if(typeof text!=='string'||text.length>max||new Blob([text]).size>max)
      throw Error('Import hajmi '+(max/mib)+' MB dan oshmasligi kerak.');
  }
  function checkTree(root,kind='lesson'){
    const stack=[[root,0]];
    const maxNodes=kind==='backup'?850000:300000;
    let nodes=0;
    while(stack.length){
      const [value,depth]=stack.pop();
      if(++nodes>maxNodes||depth>24)throw Error('JSON tuzilmasi juda katta yoki juda chuqur.');
      if(typeof value==='number'&&!Number.isFinite(value))throw Error('JSON ichida yaroqsiz son bor.');
      if(typeof value==='string'&&value.includes(String.fromCharCode(0)))throw Error('JSON ichida yaroqsiz nazorat belgisi bor.');
      if(value===null||typeof value!=='object')continue;
      const keys=Object.keys(value);
      if(nodes+stack.length+keys.length>maxNodes)throw Error('JSON tarkibidagi elementlar soni juda ko‘p.');
      for(const key of keys){
        if(blocked.has(key))throw Error('JSON ichida import qilishga ruxsat berilmagan maydon bor.');
        if(key.length>512)throw Error('JSON ichida haddan tashqari uzun maydon nomi bor.');
        stack.push([value[key],depth+1]);
      }
    }
    return root;
  }
  function parse(text,kind='lesson'){
    checkSize(text,kind);
    let value;
    try {value=JSON.parse(text.replace(/^\uFEFF/,''));}
    catch {throw Error('JSON formati noto‘g‘ri. Fayl yoki matnni tekshiring.');}
    return checkTree(value,kind);
  }
  async function read(file,kind='lesson'){
    if(file.size>sizeLimit(kind))throw Error('Import hajmi '+(sizeLimit(kind)/mib)+' MB dan oshmasligi kerak.');
    let raw;
    try {raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());}
    catch {throw Error('Fayl UTF-8 formatidagi JSON matni bo‘lishi kerak.');}
    return {raw,value:parse(raw,kind)};
  }
  function candidate(raw){
    const trimmed=raw.replace(/^\uFEFF/,'').trim();
    return trimmed.match(/\x60{3}(?:json)?\s*([\s\S]*?)\x60{3}/i)?.[1].trim()??trimmed;
  }
  function plain(value,path){
    if(typeof value!=='string'||value.length>64000)bad(path,'oddiy matn kutilgan yoki matn juda uzun.');
    if(/[<]\s*(?:\/?[a-z][^>]*>|!\s*(?:--|doctype))/i.test(value))
      bad(path,'HTML belgilari emas, oddiy matn kiriting.');
    return value;
  }
  function integer(value,path){
    if(!Number.isSafeInteger(value))bad(path,'butun son kutilgan.');
    return value;
  }
  function id(value,path){
    if(Number.isSafeInteger(value))return value;
    if(typeof value!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value.trim()))
      bad(path,'ID formati noto‘g‘ri.');
    return value;
  }
  function bool(value,path){if(typeof value!=='boolean')bad(path,'true yoki false qiymati kutilgan.');return value;}
  const arr=(accept,max=500)=> (value,path)=>{
    if(!Array.isArray(value)||value.length>max)bad(path,'ko‘pi bilan '+max+' ta elementli ro‘yxat kutilgan.');
    return value.map((x,i)=>accept(x,path+'['+(i+1)+']'));
  };
  function shape(value,path,spec){
    if(!isRecord(value))bad(path,'JSON obyekti kutilgan.');
    const result={};
    for(const [key,accept] of Object.entries(spec)){
      if(Object.hasOwn(value,key)&&value[key]!=null)result[key]=accept(value[key],path+'.'+key);
    }
    return result;
  }
  function setOf(fields,accept=plain){return Object.fromEntries(fields.split(' ').map(k=>[k,accept]));}
  const pair=(v,p)=>shape(v,p,setOf('de uz'));
  const form=(v,p)=>shape(v,p,setOf('plural genitive comparative superlative present past perfect accusative dative governs ordinal example'));
  function word(value,path,translation=false){
    const item=shape(value,path,{...setOf('art de uz plural pron meaningDe difficulty level'),id,forms:form,textForms:arr(pair,100),lessonId:id});
    if(!item.de?.trim())bad(path+'.de','nemischa so‘z kiritilishi kerak.');
    if(translation&&!item.uz?.trim())bad(path+'.uz','o‘zbekcha tarjima kiritilishi kerak.');
    return item;
  }
  const heading=(v,p)=>typeof v==='string'?plain(v,p):shape(v,p,setOf('heading text'));
  const exercise=(v,p)=>typeof v==='string'?plain(v,p):shape(v,p,{
    ...setOf('type prompt hint sampleAnswer flexiblePrefix'),id,answers:arr(plain,100),options:arr(plain,100)
  });
  function reading(v,p){
    return shape(v,p,{...setOf('level title de uz'),id,lessonDay:integer,vocab:arr(plain),
      questions:arr((q,where)=>shape(q,where,{q:plain,ans:bool}))});
  }
  function goethe(v,p){
    const shared={...setOf('title part prompt'),id};
    return shape(v,p,{
      level:plain,
      writing:(t,where)=>shape(t,where,{...shared,sample:plain,targetWords:integer,points:arr(plain)}),
      listening:(t,where)=>shape(t,where,{...shared,transcript:plain,questions:arr((q,qpath)=>{
        const item=shape(q,qpath,{q:plain,options:arr(plain,50),ans:integer});
        if(!item.q?.trim()||!item.options?.length||item.ans===undefined||item.ans<0||item.ans>=item.options.length)
          bad(qpath,'savol, variantlar yoki to‘g‘ri javob raqami noto‘g‘ri.');
        return item;
      })}),
      speaking:(t,where)=>shape(t,where,{...shared,durationSec:integer,redemittel:arr(pair)})
    });
  }
  function video(v,p){
    const item=shape(v,p,setOf('url title channel description'));
    if(!item.url?.trim())return item;
    let address;
    try{address=new URL(item.url.trim());}catch{bad(p+'.url','YouTube video havolasi kutilgan.');}
    const hosts=['youtu.be','youtube.com','www.youtube.com','m.youtube.com','youtube-nocookie.com','www.youtube-nocookie.com'];
    if(!['https:','http:'].includes(address.protocol)||address.username||address.password||address.port||!hosts.includes(address.hostname))
      bad(p+'.url','faqat YouTube video havolasi qabul qilinadi.');
    const [first,second]=address.pathname.split('/').filter(Boolean);
    const clip=address.hostname==='youtu.be'?first:first==='watch'?address.searchParams.get('v'):
      ['embed','shorts','live'].includes(first)?second:null;
    if(!/^[A-Za-z0-9_-]{11}$/.test(clip||''))bad(p+'.url','YouTube video havolasi yaroqsiz.');
    item.url='https://www.youtube.com/watch?v='+clip;
    return item;
  }
  function lesson(value,path='Dars',required=false){
    const item=shape(value,path,{
      id,...setOf('title level summary memoryTip'),grammarPoints:arr(heading),
      table:(v,p)=>shape(v,p,{headers:arr(plain,60),rows:arr(arr(plain,60),1000)}),
      commonMistakes:arr((v,p)=>shape(v,p,setOf('wrong right correct note'))),
      dialogue:arr((v,p)=>shape(v,p,setOf('speaker de uz'))),
      examples:arr(pair),exercises:arr(exercise),
      words:arr((v,p)=>word(v,p),5000),readingText:reading,goetheTasks:goethe,video
    });
    if(item.table&&(!item.table.headers?.length||!item.table.rows||
       item.table.rows.some(row=>row.length!==item.table.headers.length)))bad(path+'.table','ustunlar va qatorlar mos emas.');
    if(required&&!item.title?.trim())bad(path+'.title','dars nomi kiritilishi kerak.');
    if(required&&![item.words,item.grammarPoints,item.exercises,item.examples,item.dialogue,item.commonMistakes].some(x=>x?.length)
        &&!item.readingText?.de&&!item.goetheTasks?.writing&&!item.goetheTasks?.listening&&!item.goetheTasks?.speaking&&
        !item.table&&!item.video?.url&&!item.summary?.trim())bad(path,'dars mazmuni topilmadi.');
    return item;
  }
  function lessons(value){
    const list=Array.isArray(value)?value:Array.isArray(value?.lessons)?value.lessons:[value];
    if(list.some(item=>isRecord(item)&&Object.hasOwn(item,'de')&&!Object.hasOwn(item,'words')))
      throw Error('Bu so‘zlar ro‘yxati. «Ommaviy so‘zlar» bo‘limidan yuklang.');
    if(!list.length||list.length>1000)throw Error('JSON ichida 1 dan 1000 tagacha dars bo‘lishi kerak.');
    const items=list.map((item,i)=>lesson(item,'Dars '+(i+1),true));
    const ids=items.map(x=>Number(x.id)).filter(n=>Number.isSafeInteger(n)&&n>0);
    if(new Set(ids).size!==ids.length)throw Error('Dars raqamlari takrorlangan.');
    return items;
  }
  function words(value){
    if(!Array.isArray(value)||!value.length||value.length>20000)
      throw Error('Ommaviy import uchun 1 dan 20 000 tagacha so‘zdan iborat JSON ro‘yxati kerak.');
    return value.map((item,i)=>word(item,'So‘z '+(i+1),true));
  }
  Object.defineProperty(globalThis,'DeutschImportGuard',{value:Object.freeze({
    candidate,checkSize,parse,read,lesson,lessons,word,words,reading,goethe
  })});
})();
