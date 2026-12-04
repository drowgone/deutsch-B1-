// Touch players share the same orientation and controls lifecycle.
function mobileFullscreen(panel, signal, manageIdle = true) {
  const touch = matchMedia('(pointer:coarse), (hover:none)');
  let active = false, timeout, swallowTap = false, held = false;
  const view = document.createElement('div');
  view.className = 'media-full-view';
  view.append(...panel.childNodes);
  panel.append(view);
  function hide() {
    if (window.phonePlayer && (held || panel.querySelector('dialog[open]') ||
        (CSS.supports('selector(select:open)') && panel.querySelector('select:open')))) return;
    if (manageIdle && !panel.classList.contains('movie-tools-open')) panel.classList.add('movie-idle');
  }
  function reveal() {
    if (!active || !manageIdle) return;
    panel.classList.remove('movie-idle');
    clearTimeout(timeout);
    timeout = setTimeout(hide,2400);
  }
  function sync() {
    const next = (window.androidImmersive || touch.matches) && (document.fullscreenElement === panel || panel.classList.contains('movie-expanded'));
    if (active === next) return;
    active = next; held = false;
    window.androidImmersive?.(active);
    panel.classList.toggle('mobile-full',active);
    clearTimeout(timeout);
    if (active) {
      hide();
      if (document.fullscreenElement === panel) window.screen.orientation?.lock?.('landscape').catch(() => {});
    } else {
      swallowTap = false;
      if (manageIdle) panel.classList.remove('movie-idle');
      try { window.screen.orientation?.unlock?.(); } catch {}
    }
  }
  panel.addEventListener('pointerdown',e => {
    if (!active || !manageIdle) return;
    held = !!e.target.closest('.movie-desk');
    swallowTap = panel.classList.contains('movie-idle') && !!e.target.closest('.movie-stage');
    reveal();
  },{signal,capture:true});
  panel.addEventListener('click',e => {
    if (active && swallowTap) { swallowTap = false; e.preventDefault(); e.stopImmediatePropagation(); }
  },{signal,capture:true});
  for (const type of ['pointermove','pointerup','keydown']) panel.addEventListener(type,reveal,{signal});
  if (window.phonePlayer && manageIdle) {
    for (const type of ['pointerup','pointercancel']) window.addEventListener(type,()=>{
      if (held) { held=false; reveal(); }
    },{signal});
    panel.addEventListener('change',reveal,{signal});
  }
  document.addEventListener('fullscreenchange',sync,{signal});
  signal.addEventListener('abort',() => {
    clearTimeout(timeout);
    if (active) { window.androidImmersive?.(false); try { window.screen.orientation?.unlock?.(); } catch {} }
  },{once:true});
  return {sync,reveal};
}
