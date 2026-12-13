/* Gentle live-element disclosure transitions; never copies user records. */
(function attachBetterSMSGlobalMotion(root) {
    'use strict';
    function create() {
        const document = root.document, controllers = new Map();
        let destroyed = false;
        function controllerFor(details, summary) {
            let controller = controllers.get(details);
            if (controller) return controller;
            const panel = [...details.children].find(child => child !== summary);
            if (!panel) return null;
            let targetOpen = details.open, animation = null;
            const initialOverflow = panel.style.overflow;
            summary.setAttribute('aria-expanded', String(targetOpen));
            function settle() {
                const previous = animation; animation = null;
                if (previous && typeof previous.cancel === 'function') previous.cancel();
                details.open = targetOpen; details.dataset.uiOpen = String(targetOpen);
                summary.setAttribute('aria-expanded', String(targetOpen));
                panel.style.overflow = initialOverflow;
                panel.removeAttribute('inert'); panel.removeAttribute('aria-hidden');
            }
            function request(open) {
                const wasVisible = details.open;
                let current = null;
                if (animation && wasVisible) {
                    const css = root.getComputedStyle(panel);
                    current = { height:`${panel.getBoundingClientRect().height}px`, opacity:css.opacity,
                        paddingTop:css.paddingTop, paddingBottom:css.paddingBottom, borderTopWidth:css.borderTopWidth };
                }
                const previous = animation; animation = null;
                if (previous && typeof previous.cancel === 'function') previous.cancel();
                targetOpen = open; details.dataset.uiOpen = String(open);
                summary.setAttribute('aria-expanded', String(open));
                if (open) {
                    details.open = true; panel.removeAttribute('inert'); panel.removeAttribute('aria-hidden');
                } else {
                    if (panel.contains(document.activeElement)) summary.focus({ preventScroll:true });
                    panel.setAttribute('inert', ''); panel.setAttribute('aria-hidden', 'true');
                }
                const motion = root.BetterSMSMotion;
                if ((!wasVisible && !open) || !motion || !details.isConnected) { settle(); return; }
                const css = root.getComputedStyle(panel);
                const full = { height:`${panel.scrollHeight + (parseFloat(css.borderTopWidth) || 0) + (parseFloat(css.borderBottomWidth) || 0)}px`,
                    opacity:'1', paddingTop:css.paddingTop, paddingBottom:css.paddingBottom, borderTopWidth:css.borderTopWidth };
                const collapsed = { height:'0px', opacity:'0', paddingTop:'0px', paddingBottom:'0px', borderTopWidth:'0px' };
                panel.style.overflow = 'hidden';
                const result = motion.playUI(panel, { id:'disclosure', frames:[current || (open ? collapsed : full), open ? full : collapsed], fill:'both' });
                if (!result.played || !result.animation || typeof result.animation.addEventListener !== 'function') { settle(); return; }
                animation = result.animation;
                const completed = () => { if (animation === result.animation) settle(); };
                animation.addEventListener('finish', completed, { once:true });
                animation.addEventListener('cancel', completed, { once:true });
            }
            function toggleListener() {
                if (animation) return;
                targetOpen = details.open; details.dataset.uiOpen = String(targetOpen);
                summary.setAttribute('aria-expanded', String(targetOpen));
            }
            details.addEventListener('toggle', toggleListener);
            controller = { request, settle, destroy() { settle(); details.removeEventListener('toggle', toggleListener); } };
            controllers.set(details, controller); return controller;
        }
        function onClick(event) {
            const source = event.target instanceof root.Element ? event.target : null;
            const summary = source && source.closest('summary');
            const details = summary && summary.parentElement;
            if (!details || details.tagName !== 'DETAILS' || !details.matches('#date-accordion, #analysis-date-accordion, #developer-tools, details.analysis-day')) return;
            for (const [element, controller] of controllers) if (!element.isConnected) { controller.destroy(); controllers.delete(element); }
            const controller = controllerFor(details, summary); if (!controller) return;
            event.preventDefault();
            const open = details.dataset.uiOpen == null ? details.open : details.dataset.uiOpen === 'true';
            controller.request(!open);
        }
        document.addEventListener('click', onClick);
        return {
            close(details) {
                if (!details) return;
                const controller = controllers.get(details);
                if (controller) controller.request(false);
                else { details.open = false; details.dataset.uiOpen = 'false'; const summary = details.querySelector('summary'); if (summary) summary.setAttribute('aria-expanded', 'false'); }
            },
            settle() { for (const controller of controllers.values()) controller.settle(); },
            destroy() { if (destroyed) return; destroyed = true; document.removeEventListener('click', onClick);
                for (const controller of controllers.values()) controller.destroy(); controllers.clear(); }
        };
    }
    root.BetterSMSGlobalMotion = { create };
})(globalThis);
