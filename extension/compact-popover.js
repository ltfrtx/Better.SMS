/* Small, accessible disclosure panels for status and calendar warnings.
 * These panels contain only the existing live elements; no records are copied. */
(function attachBetterSMSCompactPopover(root) {
    'use strict';
    const doc = root.document;
    function attach(anchor, trigger, panel) {
        if (!anchor || !trigger || !panel) throw new Error('Missing popover element');
        let hovering = false, focused = false, pinned = false, suppressed = false, destroyed = false;
        function update() {
            const open = !suppressed && (hovering || focused || pinned);
            panel.hidden = !open;
            trigger.setAttribute('aria-expanded', String(open));
        }
        function enter(event) {
            if (event.pointerType === 'touch') return;
            hovering = true;
            if (!focused && !pinned) suppressed = false;
            update();
        }
        function leave(event) {
            if (event.pointerType === 'touch') return;
            hovering = false;
            if (!focused && !pinned) suppressed = false;
            update();
        }
        function focusin(event) {
            const fromOutside = !event.relatedTarget || !anchor.contains(event.relatedTarget);
            focused = true;
            if (fromOutside && !pinned) suppressed = false;
            update();
        }
        function focusout(event) {
            if (event.relatedTarget && anchor.contains(event.relatedTarget)) return;
            focused = false;
            pinned = false;
            if (!hovering) suppressed = false;
            update();
        }
        function click() {
            if (pinned) { pinned = false; suppressed = true; }
            else { pinned = true; suppressed = false; }
            update();
        }
        function outside(event) {
            if (anchor.contains(event.target)) return;
            pinned = false; hovering = false; focused = false; suppressed = true;
            update();
        }
        function keydown(event) {
            const hadFocus = anchor.contains(doc.activeElement);
            // A hover-only popover must also be dismissible with Escape, but
            // should never steal focus from an unrelated control when it closes.
            if (event.key !== 'Escape' || panel.hidden || (!hadFocus && !hovering && !pinned)) return;
            pinned = false; hovering = false; focused = hadFocus; suppressed = true;
            update();
            if (hadFocus && trigger.isConnected) trigger.focus({ preventScroll:true });
            event.preventDefault(); event.stopImmediatePropagation();
        }
        anchor.addEventListener('pointerenter', enter);
        anchor.addEventListener('pointerleave', leave);
        anchor.addEventListener('focusin', focusin);
        anchor.addEventListener('focusout', focusout);
        trigger.addEventListener('click', click);
        doc.addEventListener('pointerdown', outside, true);
        doc.addEventListener('keydown', keydown, true);
        update();
        return {
            close() { pinned = false; hovering = false; focused = false; suppressed = true; update(); },
            destroy() {
                if (destroyed) return;
                destroyed = true;
                anchor.removeEventListener('pointerenter', enter);
                anchor.removeEventListener('pointerleave', leave);
                anchor.removeEventListener('focusin', focusin);
                anchor.removeEventListener('focusout', focusout);
                trigger.removeEventListener('click', click);
                doc.removeEventListener('pointerdown', outside, true);
                doc.removeEventListener('keydown', keydown, true);
            }
        };
    }
    root.BetterSMSCompactPopover = { attach };
})(globalThis);
