/* Local visual transitions only: never reads records or makes requests. */
(function attachBetterSMSMotion(root) {
    'use strict';

    const STYLES = Object.freeze(['glass', 'slide', 'fade', 'off']);
    const SPEEDS = Object.freeze({ fast: 180, normal: 320, slow: 520 });
    const EASINGS = Object.freeze({
        glass: 'cubic-bezier(.22,.8,.24,1)',
        slide: 'cubic-bezier(.22,.61,.36,1)',
        fade: 'cubic-bezier(.2,.7,.25,1)'
    });
    const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';
    const OWN_ANIMATION_IDS = Object.freeze([
        'better-sms-tab', 'better-sms-motion-preview', 'better-sms-click', 'better-sms-swipe-return',
        'better-sms-profile-menu'
    ]);

    // The removed book effect maps to glass for existing settings. Other stored
    // styles, speeds, profile data and completed records are not changed.
    function validStyle(value) {
        if (value === 'book') return 'glass';
        return STYLES.includes(value) ? value : 'slide';
    }
    function validSpeed(value) {
        return Object.prototype.hasOwnProperty.call(SPEEDS, value) ? value : 'normal';
    }
    function reducedMotion() {
        const data = root.document && root.document.documentElement && root.document.documentElement.dataset;
        return Boolean(data && data.lowPerformance === 'true') ||
            (typeof root.matchMedia === 'function' && root.matchMedia(REDUCED_QUERY).matches);
    }
    function cancelOwnedAnimations() {
        if (!root.document || typeof root.document.getAnimations !== 'function') return;
        root.document.getAnimations().filter(animation => OWN_ANIMATION_IDS.includes(animation.id) ||
            (typeof animation.id === 'string' && animation.id.startsWith('better-sms-ui-')))
            .forEach(animation => animation.cancel());
    }
    function cancel(element, id) {
        if (!element || typeof element.getAnimations !== 'function') return;
        element.getAnimations().filter(animation => animation.id === id).forEach(animation => animation.cancel());
    }
    function framesFor(style, direction, preview) {
        const sign = direction < 0 ? -1 : 1;
        if (style === 'glass') {
            // Only the little preview stretches. The real content stays flat;
            // the liquid deformation belongs to the navigation indicator.
            if (preview) return [
                { opacity: .72, transform: `translateX(${sign * 15}px) scaleX(.94) scaleY(1.04)` },
                { opacity: 1, transform: `translateX(${-sign * 2}px) scaleX(1.025) scaleY(.985)`, offset: .74 },
                { opacity: 1, transform: 'translateX(0) scale(1)' }
            ];
            return [
                { opacity: .78, transform: `translateX(${sign * 14}px)` },
                { opacity: 1, transform: 'translateX(0)' }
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
    // Small UI transitions share the existing speed and off switch without
    // changing the chosen page-transition style. They operate on the live UI,
    // never on a cloned copy of homework, calendar content or user data.
    function playUI(element, options = {}) {
        const id = `better-sms-ui-${options.id || 'general'}`;
        cancel(element, id);
        const data = root.document && root.document.documentElement ? root.document.documentElement.dataset : {};
        const style = validStyle(options.style == null ? data.motionStyle : options.style);
        if (style === 'off') return { played:false, reason:'off' };
        if (reducedMotion()) return { played:false, reason:'reduced' };
        if (!element || typeof element.animate !== 'function') return { played:false, reason:'unsupported' };
        const speed = validSpeed(options.speed == null ? data.motionSpeed : options.speed);
        const factor = Number.isFinite(options.factor) ? Math.max(.1, Math.min(1, options.factor)) : 1;
        const distance = options.direction < 0 ? -8 : 8;
        const frames = options.frames || [
            { opacity:.74, transform:`translateX(${distance}px)` },
            { opacity:1, transform:'translateX(0)' }
        ];
        try {
            const animation = element.animate(frames, {
                duration:Math.round(SPEEDS[speed] * factor), easing:'cubic-bezier(.22,.61,.36,1)',
                fill:options.fill || 'none'
            });
            animation.id = id;
            return { played:true, animation };
        } catch (_error) { return { played:false, reason:'unsupported' }; }
    }
    function cancelUIAnimations() {
        if (!root.document || typeof root.document.getAnimations !== 'function') return;
        root.document.getAnimations().filter(animation => {
            if (typeof animation.id === 'string' && animation.id.startsWith('better-sms-ui-')) return true;
            const target = animation.effect && animation.effect.target;
            return animation.id === 'better-sms-click' && target && typeof target.matches === 'function' &&
                target.matches('.glass-subject-trigger, .glass-subject-option, .glass-date-trigger, #better-sms-date-picker button');
        }).forEach(animation => animation.cancel());
    }
    function play(element, options = {}) {
        const id = options.id || 'better-sms-tab';
        cancel(element, id);
        const style = validStyle(options.style);
        if (style === 'off') return { played:false, reason:'off' };
        if (reducedMotion()) return { played:false, reason:'reduced' };
        if (!element || typeof element.animate !== 'function') return { played:false, reason:'unsupported' };
        try {
            const animation = element.animate(framesFor(style, options.direction, id === 'better-sms-motion-preview'), {
                duration:SPEEDS[validSpeed(options.speed)], easing:EASINGS[style]
            });
            animation.id = id;
            return { played:true, animation };
        } catch (_error) {
            return { played:false, reason:'unsupported' };
        }
    }

    if (typeof root.matchMedia === 'function') {
        const preference = root.matchMedia(REDUCED_QUERY);
        if (preference && typeof preference.addEventListener === 'function') {
            preference.addEventListener('change', event => {
                if (event.matches) cancelOwnedAnimations();
            });
        }
    }

    root.BetterSMSMotion = { STYLES, SPEEDS, validStyle, validSpeed, reducedMotion, cancel, play, playUI, cancelUIAnimations, cancelOwnedAnimations };
})(globalThis);
