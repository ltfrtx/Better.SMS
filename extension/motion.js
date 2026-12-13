/* Isolated page/preview animations. Never reads or writes records or settings. */
(function attachBetterSMSMotion(root) {
    'use strict';

    const STYLES = Object.freeze(['book', 'slide', 'fade', 'off']);
    const SPEEDS = Object.freeze({ fast: 180, normal: 320, slow: 520 });
    const EASINGS = Object.freeze({
        book: 'cubic-bezier(.3,.08,.25,1)',
        slide: 'cubic-bezier(.22,.61,.36,1)',
        fade: 'cubic-bezier(.2,.7,.25,1)'
    });
    const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

    // If the system preference changes while an effect is in progress, stop
    // only our own animations immediately; unrelated animations are untouched.
    if (typeof root.matchMedia === 'function') {
        const preference = root.matchMedia(REDUCED_QUERY);
        if (preference && typeof preference.addEventListener === 'function') {
            preference.addEventListener('change', event => {
                if (!event.matches || !root.document || typeof root.document.getAnimations !== 'function') return;
                const ids = ['better-sms-tab', 'better-sms-motion-preview', 'better-sms-click'];
                root.document.getAnimations().filter(animation => ids.includes(animation.id)).forEach(animation => animation.cancel());
            });
        }
    }

    function validStyle(value) { return STYLES.includes(value) ? value : 'book'; }
    function validSpeed(value) { return Object.prototype.hasOwnProperty.call(SPEEDS, value) ? value : 'normal'; }
    function reducedMotion() {
        return typeof root.matchMedia === 'function' && root.matchMedia(REDUCED_QUERY).matches;
    }
    function cancel(element, id) {
        if (!element || typeof element.getAnimations !== 'function') return;
        element.getAnimations().filter(animation => animation.id === id).forEach(animation => animation.cancel());
    }
    function framesFor(style, direction) {
        const sign = direction < 0 ? -1 : 1;
        if (style === 'book') {
            const origin = sign > 0 ? 'left center' : 'right center';
            return [
                { opacity: .62, transformOrigin: origin, transform: `perspective(900px) rotateY(${sign * -28}deg) translateX(${sign * 8}px)` },
                { opacity: 1, transformOrigin: origin, transform: 'perspective(900px) rotateY(0deg) translateX(0)' }
            ];
        }
        if (style === 'slide') return [
            { opacity: .72, transform: `translateX(${sign * 22}px)` },
            { opacity: 1, transform: 'translateX(0)' }
        ];
        return [
            { opacity: .55, transform: 'translateY(4px)' },
            { opacity: 1, transform: 'translateY(0)' }
        ];
    }
    function play(element, options = {}) {
        const id = options.id || 'better-sms-tab';
        cancel(element, id);
        const style = validStyle(options.style);
        if (style === 'off') return { played: false, reason: 'off' };
        if (reducedMotion()) return { played: false, reason: 'reduced' };
        if (!element || typeof element.animate !== 'function') return { played: false, reason: 'unsupported' };
        try {
            const animation = element.animate(framesFor(style, options.direction), {
                duration: SPEEDS[validSpeed(options.speed)], easing: EASINGS[style]
            });
            animation.id = id;
            return { played: true, animation };
        } catch (_error) {
            return { played: false, reason: 'unsupported' };
        }
    }

    root.BetterSMSMotion = { STYLES, SPEEDS, validStyle, validSpeed, reducedMotion, cancel, play };
})(globalThis);
