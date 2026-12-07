(() => {
  // Desktop alone paints the effect. The server observes completed, authenticated phone transfers.
  if (window.androidBase || location.protocol !== 'http:' ||
      !['localhost','127.0.0.1'].includes(location.hostname)) return;
  const pending = new Set();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let cursor = '', timer = 0, inFlight = false, playing = false, activeDirection = '', visibility = 0;

  function paint(direction) {
    const button = document.getElementById('wifi-link');
    if (!button || document.hidden) return Promise.resolve();
    const {left,top,width,height} = button.getBoundingClientRect();
    const anchorX = width ? left + width / 2 : innerWidth * .83;
    const anchorY = height ? top + height / 2 : 48;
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
    // No per-frame script, blur filters, layout shifts, or interactive overlay.
    const patches = reducedMotion.matches ? ['glint'] :
      direction === 'receive' ? ['water','drop','ring','ring','ring'] : ['flow','glint'];
    for (const patch of patches) {
      const part = document.createElement('i');
      part.className = 'study-transfer-'+patch;
      layer.append(part);
    }
    document.body.append(layer);
    layer.showPopover?.();
    return new Promise(resolve => setTimeout(() => {
      layer.remove();
      resolve();
    },reducedMotion.matches ? 340 : direction === 'receive' ? 1580 : 1150));
  }

  async function play() {
    if (playing || document.hidden || !pending.size) return;
    playing = true;
    try {
      while (pending.size && !document.hidden) {
        const direction = pending.values().next().value;
        pending.delete(direction);
        activeDirection = direction;
        await paint(direction);
        activeDirection = '';
      }
    } finally { activeDirection = ''; playing = false; }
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
        if ((direction === 'receive' || direction === 'send') && direction !== activeDirection)
          pending.add(direction);
      }
      play();
    } catch { interval = 3500; }
    finally { inFlight = false; schedule(session === visibility ? interval : 0); }
  }
  document.addEventListener('visibilitychange',() => {
    visibility++;
    pending.clear();
    cursor = '';
    schedule(0);
  });
  schedule(0);
})();
