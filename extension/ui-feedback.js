/* Small, data-free feedback on a real click, including keyboard activation. */
(function bindBetterSMSFeedback() {
    'use strict';

    document.addEventListener('click', event => {
        const target = event.target instanceof Element ? event.target.closest('button, summary') : null;
        if (!target || target.matches(':disabled') || typeof target.animate !== 'function') return;
        if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

        // Cancel only our own prior click animation, never the app's transitions.
        if (typeof target.getAnimations === 'function') {
            target.getAnimations().filter(animation => animation.id === 'better-sms-click').forEach(animation => animation.cancel());
        }
        const feedback = target.animate([
            { transform: 'scale(.97)' },
            { transform: 'scale(1)' }
        ], { duration: 200, easing: 'cubic-bezier(.2,.7,.3,1)' });
        feedback.id = 'better-sms-click';
    }, { passive: true });
})();
