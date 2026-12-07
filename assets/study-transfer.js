(() => {
  // Desktop alone paints the effect. The server observes completed, authenticated phone transfers.
  if (window.androidBase || location.protocol !== 'http:' ||
      !['localhost','127.0.0.1'].includes(location.hostname)) return;
  const pending = new Set();
  const receivedKinds = new Set();
  const labels = {lesson:'Dars',video:'Video',subtitle:'Subtitr',reading:'O‘qish matni',
    exercise:'Mashq',vocabulary:'Lug‘at'};
  let activeKinds = null, playingVisibility = -1;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let cursor = '', timer = 0, inFlight = false, playing = false, activeDirection = '', visibility = 0;

  const cards = [
    '.motion-card', '[data-layout-card]', '.movie-card', '.movie-study', '.study-chart',
    '.lesson-video', '.pomodoro-island', '.study-footer .footer-grid > *',
    'div.rounded-2xl', 'section.rounded-2xl', 'article.rounded-2xl'
  ].map(selector => selector.startsWith('.study-footer') ? selector : '#app-root ' + selector).join(',');
  const WAVE_LEAD = 30;
  const WAVE_TIME = 1650;
  const WAVE_END = 1.18;

  function waveCards(x,y,radius) {
    const visible = [];
    for (const card of document.querySelectorAll?.(cards) || []) {
      const rect = card.getBoundingClientRect();
      if (rect.width < 85 || rect.height < 45 || rect.right < 0 || rect.bottom < 0 ||
          rect.left > innerWidth || rect.top > innerHeight || !card.animate) continue;
      const dx = Math.max(0,Math.min(innerWidth,rect.left+rect.width/2))-x;
      const dy = Math.max(0,Math.min(innerHeight,rect.top+rect.height/2))-y;
      visible.push([card,dx,dy]);
    }
    return visible.map(([card,dx,dy]) => {
      const d = Math.hypot(dx,dy);
      const arrival = WAVE_LEAD + WAVE_TIME * Math.max(0,Math.min(.98,(d/radius/.87-.012)/(WAVE_END-.012)));
      const ux = d ? dx/d : 0, uy = d ? dy/d : 1;
      return card.animate([
        {transform:'none',offset:0},
        {transform:`translate(${ux*3.4}px,${uy*3.4}px) scale(1.006,1.008)`,offset:.33},
        {transform:`translate(${-ux*1.7}px,${-uy*1.7}px) scale(.998,.997)`,offset:.68},
        {transform:'none',offset:1}
      ],{delay:Math.max(0,arrival-95),duration:460,easing:'cubic-bezier(.26,.42,.33,1)',composite:'add'});
    });
  }

  function paint(direction) {
    const button = document.getElementById('wifi-link');
    if (!button || document.hidden) return Promise.resolve();
    const {left,top,width,height} = button.getBoundingClientRect();
    const incoming = direction === 'receive';
    const anchorX = width ? Math.max(6,Math.min(innerWidth-6,left+width/2)) : innerWidth * .83;
    const anchorY = height ? Math.max(6,Math.min(innerHeight-6,top+height/2)) : 48;
    const radius = Math.hypot(Math.max(anchorX,innerWidth-anchorX),
      Math.max(anchorY,innerHeight-anchorY)) * 1.22;
    const reduce = reducedMotion.matches;
    const startX = innerWidth * .38 - anchorX;
    const startY = innerHeight * .62 - anchorY;
    const layer = document.createElement('div');
    layer.className = 'study-transfer-effect';
    layer.dataset.direction = direction;
    layer.setAttribute('aria-hidden','true');
    // The effect stays above an open Wi-Fi dialog without dismissing it or taking focus.
    if (typeof layer.showPopover === 'function') layer.setAttribute('popover','manual');
    layer.style.setProperty('--transfer-x',anchorX+'px');
    layer.style.setProperty('--transfer-y',anchorY+'px');
    layer.style.setProperty('--transfer-from-x',startX+'px');
    layer.style.setProperty('--transfer-from-y',startY+'px');
    layer.style.setProperty('--transfer-angle',Math.atan2(-startY,-startX)+'rad');
    layer.style.setProperty('--transfer-diameter',radius*2+'px');
    layer.style.setProperty('--transfer-lead',WAVE_LEAD+'ms');
    layer.style.setProperty('--transfer-wave-time',WAVE_TIME+'ms');
    layer.style.setProperty('--transfer-wave-end',WAVE_END);
    const patches = reduce ? ['glint'] :
      incoming ? ['glass-wave','wake','wake','wake'] : ['flow','glint'];
    for (const patch of patches) {
      const part = document.createElement('i');
      part.className = 'study-transfer-'+patch;
      layer.append(part);
    }
    document.body.append(layer);
    try { layer.showPopover?.(); } catch { layer.removeAttribute('popover'); }
    const animations = incoming && !reduce ? waveCards(anchorX,anchorY,radius) : [];
    return new Promise(resolve => setTimeout(() => {
      for (const animation of animations) animation.cancel();
      layer.remove();
      resolve();
    },reduce ? 340 : incoming ? 2220 : 1150));
  }

  async function play() {
    if (playing || document.hidden || !pending.size) return;
    playing = true;
    try {
      while (pending.size && !document.hidden) {
        const direction = pending.values().next().value;
        pending.delete(direction);
        activeDirection = direction;
        playingVisibility = visibility;
        if (direction === 'receive') {
          activeKinds = new Set(receivedKinds);
          receivedKinds.clear();
        }
        await paint(direction);
        if (direction === 'receive' && playingVisibility === visibility && !document.hidden) {
          const names = Object.keys(labels).filter(kind => activeKinds.has(kind)).map(kind => labels[kind]);
          const title = names.length ? names.map((name,index) => index ? name.toLowerCase() : name).join(', ') : 'Ma’lumot';
          if (typeof showToast === 'function') showToast(title + ' qo‘shildi.', 'success');
        }
        activeKinds = null;
        activeDirection = '';
      }
    } finally { activeDirection = ''; activeKinds = null; playing = false; }
  }

  function schedule(delay) {
    clearTimeout(timer);
    if (!document.hidden) timer = setTimeout(check,delay);
  }
  async function check() {
    if (document.hidden || inFlight) return;
    inFlight = true;
    const session = visibility;
    let interval = 900;
    try {
      const response = await fetch('/api/study-transfer'+(cursor?'?since='+encodeURIComponent(cursor):''),
        {cache:'no-store',headers:{'X-Deutsch-Profile':'1'},signal:AbortSignal.timeout(2500)});
      if (!response.ok) throw Error();
      const result = await response.json();
      if (session !== visibility) return;
      if (typeof result.cursor !== 'string' || !Array.isArray(result.directions)) throw Error();
      cursor = result.cursor;
      for (const direction of result.directions) {
        if (direction === 'receive' && ['content-v1','content-v2'].includes(result.receivePolicy)) {
          const active = activeKinds && playingVisibility === visibility;
          const target = active ? activeKinds : receivedKinds;
          for (const kind of Array.isArray(result.received) ? result.received : []) {
            if (Object.hasOwn(labels,kind)) target.add(kind);
          }
          if (!active) pending.add(direction);
        } else if (direction === 'send' && direction !== activeDirection) {
          pending.add(direction);
        }
      }
      play();
    } catch { interval = 3500; }
    finally { inFlight = false; schedule(session === visibility ? interval : 0); }
  }
  document.addEventListener('visibilitychange',() => {
    visibility++;
    pending.clear();
    receivedKinds.clear();
    cursor = '';
    schedule(0);
  });
  schedule(0);
})();
