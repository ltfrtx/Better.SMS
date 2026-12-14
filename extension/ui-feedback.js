/* Small, data-free feedback on a real click, including keyboard activation. */
(function bindBetterSMSFeedback() {
    'use strict';

    document.addEventListener('click', event => {
        const target = event.target instanceof Element ? event.target.closest('button') : null;
        if (!target || target.matches(':disabled') || typeof target.animate !== 'function') return;
        if (globalThis.BetterSMSMotion ? globalThis.BetterSMSMotion.reducedMotion() :
            (document.documentElement.dataset.lowPerformance === 'true' ||
                (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches))) return;
        // The old buttons keep their original feedback when page transitions
        // are off; newly added glass picker controls must not add motion then.
        if (document.documentElement.dataset.motionStyle === 'off' &&
            target.matches('.glass-subject-trigger, .glass-subject-option, .glass-date-trigger, #better-sms-date-picker button, #settings-button, #settings-close, #settings-view-warnings, #sync-setup button')) return;

        // Cancel only our own prior click animation, never the app's transitions.
        if (typeof target.getAnimations === 'function') {
            target.getAnimations().filter(animation => animation.id === 'better-sms-click').forEach(animation => animation.cancel());
        }
        const speeds = { slow:320, normal:200, fast:120 };
        const speed = document.documentElement.dataset.motionSpeed;
        const feedback = target.animate([
            { transform: 'scale(.97)' },
            { transform: 'scale(1)' }
        ], { duration: Object.prototype.hasOwnProperty.call(speeds, speed) ? speeds[speed] : speeds.normal,
            easing: 'cubic-bezier(.2,.7,.3,1)' });
        feedback.id = 'better-sms-click';
    }, { passive: true });
})();
