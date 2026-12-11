/* Chrome may clamp an action popup on a small or highly scaled display.
 * After its initial sizing pass, fit the actual available viewport once.
 * Concrete CSS pixel values avoid a viewport-percentage sizing feedback loop.
 */
(() => {
  'use strict';
  if (location.protocol !== 'chrome-extension:') return;
  const root = document.documentElement;
  let timer = null, tinyRetry = null;
  function fit(allowTiny = false) {
    if (root.classList.contains('popup-constrained')) return;
    const w = Math.min(800, window.innerWidth);
    const h = Math.min(600, window.innerHeight, root.clientHeight);
    if (w >= 800 && h >= 600) return;
    // Do not freeze a transient tiny startup viewport before Chrome sizes it.
    // On an actually tiny available screen, remeasure after a further delay so
    // exceptionally high display scaling can still produce a usable popup.
    if (w < 240 || h < 120) {
      const smallScreen = window.screen && window.screen.availHeight > 0 && window.screen.availHeight <= 240;
      if (!smallScreen || w < 240 || h < 40) return;
      if (!allowTiny) {
        if (!tinyRetry) tinyRetry = setTimeout(() => { tinyRetry = null; fit(true); }, 1200);
        return;
      }
    }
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
