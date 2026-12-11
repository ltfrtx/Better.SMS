/* Chrome may clamp an action popup on a small or highly scaled display.
 * After its initial sizing pass, fit the actual available viewport once.
 * Concrete CSS pixel values avoid a viewport-percentage sizing feedback loop.
 */
(() => {
  'use strict';
  if (location.protocol !== 'chrome-extension:') return;
  const root = document.documentElement;
  let timer = null;
  function fit() {
    if (root.classList.contains('popup-constrained')) return;
    const w = Math.min(800, window.innerWidth);
    const h = Math.min(600, window.innerHeight, root.clientHeight);
    if (w >= 800 && h >= 600) return;
    // Do not freeze a transient tiny startup viewport before Chrome sizes it.
    if (w < 240 || h < 120) return;
    root.style.setProperty('--popup-width', w + 'px');
    root.style.setProperty('--popup-height', h + 'px');
    root.classList.add('popup-constrained');
    const availableHeight = Math.min(600, window.innerHeight);
    if (availableHeight > h) setTimeout(() => root.style.setProperty('--popup-height', availableHeight + 'px'), 120);
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(fit, 200);
  }
  window.addEventListener('load', schedule, { once: true });
  window.addEventListener('resize', schedule);
})();
