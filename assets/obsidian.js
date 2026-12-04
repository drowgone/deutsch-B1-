// A new note per export: handwritten notes are never replaced.
function obsidianStudyNote() {
  const plain = s => String(s ?? '').replace(/[\r\n]+/g,' ').replace(/([\\`*_\[\]<>#|])/g,'\\$1');
  const lines = ['# Deutsch B1 · O‘quv daftari','', '[Platformani ochish](http://127.0.0.1:8743/)',''];
  function vocab(rows) {
    for (const w of rows) lines.push('- **'+plain(fullGermanWord(w))+'** — '+plain(w.uz)+(w.meaningDe?' · '+plain(w.meaningDe):''));
  }
  for (const l of getAllLessons()) {
    lines.push('## '+plain(l.id)+'-dars · '+plain(l.title),'',plain(l.summary),'');
    for(const e of l.examples || []) if(e.de) lines.push('> '+plain(e.de)+' — '+plain(e.uz),'');
    vocab(l.words || []);lines.push('');
  }
  lines.push('## Shaxsiy lug‘at','');vocab(state.customWords || []);
  return lines.join('\n')+'\n';
}
document.getElementById('obsidian-export').addEventListener('click',async()=>{
  const name='Deutsch B1 '+new Date().toISOString().replace(/[:.]/g,'-')+' '+crypto.randomUUID().slice(0,8)+'.md';
  try{
    if(window.showDirectoryPicker){
      const dir=await showDirectoryPicker({id:'deutsch-obsidian',mode:'readwrite'});
      const f=await dir.getFileHandle(name,{create:true}),out=await f.createWritable();
      await out.write(obsidianStudyNote());await out.close();
      showToast('Obsidian papkasiga yangi qayd saqlandi.','success');
    }else{
      const url=URL.createObjectURL(new Blob([obsidianStudyNote()],{type:'text/markdown;charset=utf-8'}));
      const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      showToast('Markdown faylini Obsidian vault papkasiga joylang.','info');
    }
  }catch(e){if(e.name!=='AbortError')showToast('Qayd saqlanmadi. Yozish mumkin bo‘lgan vault papkasini tanlang.','warn');}
});
