function mediaTransport(prefix,icon,rates) {
  const live=prefix==='tv';
  return `<div class="movie-desk">
            <div class="movie-time"><output id="${prefix}-now">0:00</output><input id="${prefix}-seek" type="range" min="0" max="1" step="0.1" value="0" aria-label="${live ? 'Efir vaqti' : 'Film vaqti'}"><span id="${prefix}-end">0:00</span></div>
            <div class="movie-transport">
              <button class="movie-primary" type="button" id="${prefix}-play">${icon('play')}<span>Ijro etish</span></button>
              <button type="button" id="${prefix}-back" aria-label="10 soniya orqaga" title="10 soniya orqaga · ←">${icon('rotate-ccw')}<span>10</span></button>
              <button type="button" id="${prefix}-forward" aria-label="10 soniya oldinga" title="10 soniya oldinga · →">${icon('rotate-cw')}<span>10</span></button>
              ${live ? '<button type="button" data-tv-record aria-pressed="false">Yozib olish</button>' : ''}
              <span class="movie-spacer"></span>
              <button type="button" id="${prefix}-mute" aria-label="Ovozni o‘chirish" title="Ovozni o‘chirish · M">${icon('volume-2')}</button>
              <input id="${prefix}-volume" type="range" min="0" max="1" step=".05" value="1" aria-label="Ovoz balandligi">
              <label class="movie-speed"><select id="${prefix}-rate" aria-label="Ijro tezligi">${rates.map(n=>`<option value="${n}">${n}×</option>`).join('')}</select></label>
              <button type="button" id="${prefix}-cc" aria-label="Subtitr" title="Subtitr · C" aria-pressed="true">${icon('captions')}</button>
              ${live ? '<select data-tv-captions aria-label="Subtitr ko‘rinishi"><option value="flow">Ibora + urg‘u</option><option value="line">Faqat ibora</option><option value="word">Bitta so‘z</option></select>' : `<button type="button" id="${prefix}-tools-toggle" aria-label="Shadowing paneli" title="Shadowing paneli" aria-controls="movie-study" aria-expanded="false">${icon('panel-right')}</button>`}

              <button type="button" id="${prefix}-full" aria-label="To‘liq ekran" aria-keyshortcuts="F" title="To‘liq ekran · F">${icon('maximize')}</button>
            </div>
          </div>`;
}
