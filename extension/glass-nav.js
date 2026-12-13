/* Local tab navigation and Liquid Glass visual. Does not read records or use the network. */
(function attachBetterSMSGlassNavigation(root) {
    'use strict';

    const INTERACTIVE = [
        'button', 'a', 'input', 'select', 'textarea', 'summary', 'label', 'dialog',
        '[contenteditable]:not([contenteditable="false"])', '[role="button"]',
        '[role="slider"]', '[role="link"]', '[draggable="true"]', '[data-no-swipe]'
    ].join(',');
    const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';
    const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

    function create(options) {
        const bar = options.tablist;
        const pill = options.indicator;
        const roots = (options.contentRoots || []).filter(Boolean);
        const doc = bar && bar.ownerDocument;
        const win = doc && doc.defaultView;
        if (!bar || !pill || !doc || !win || typeof options.getState !== 'function' || typeof options.choose !== 'function') {
            return { refresh() {}, destroy() {} };
        }
        const mapImage = doc.getElementById('liquid-glass-map');
        const lowPerformance = () => doc.documentElement.dataset.lowPerformance === 'true';
        const reduced = () => lowPerformance() || (typeof win.matchMedia === 'function' && win.matchMedia(REDUCED_QUERY).matches);
        const state = () => options.getState();
        let frame = 0, previousTime = 0, geometry = null, current = null, target = null;
        let tabGesture = null, contentGesture = null, suppressTabClick = false, suppressContentClick = false;
        let lensSize = '', wheelTotal = 0, lastWheel = 0, wheelCooldownUntil = 0, destroyed = false;
        const listeners = [];
        let observer = null;

        function on(node, type, fn, opts) {
            node.addEventListener(type, fn, opts);
            listeners.push(() => node.removeEventListener(type, fn, opts));
        }
        function tabs() {
            return [...bar.querySelectorAll('.list-tab')].filter(button => !button.hidden && !button.disabled);
        }
        function nameOf(button) { return button && button.id.startsWith('tab-') ? button.id.slice(4) : ''; }
        function measure() {
            const bounds = bar.getBoundingClientRect();
            if (!(bounds.width > 0 && bounds.height > 0)) return null;
            const items = tabs().map(button => {
                const r = button.getBoundingClientRect();
                // Press feedback temporarily scales a button. Its visual center
                // is stable, but getBoundingClientRect's width/height shrink;
                // use the untransformed border-box dimensions to avoid leaving
                // the glass capsule permanently too small after a click.
                const css = win.getComputedStyle(button);
                const cssWidth = parseFloat(css.width), cssHeight = parseFloat(css.height);
                const width = cssWidth > 0 ? cssWidth : (button.offsetWidth || r.width);
                const height = cssHeight > 0 ? cssHeight : (button.offsetHeight || r.height);
                return { button, name:nameOf(button), x:r.left - bounds.left + r.width / 2,
                    y:r.top - bounds.top + (r.height - height) / 2, width, height };
            }).filter(item => item.width > 0 && item.height > 0);
            return items.length ? { bounds, items } : null;
        }
        function selectedItem(measurement) {
            return measurement && (measurement.items.find(item => item.name === state().activeTab) || measurement.items[0]);
        }
        function neighbor(direction) {
            const available = tabs();
            const index = available.findIndex(button => nameOf(button) === state().activeTab);
            return available[index + direction] || null; // No wrap at the edges.
        }
        function nearest(x) {
            if (!geometry) geometry = measure();
            return geometry && geometry.items.reduce((best, item) =>
                !best || Math.abs(item.x - x) < Math.abs(best.x - x) ? item : best, null);
        }
        function stopFrame() {
            if (frame && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(frame);
            frame = 0; previousTime = 0;
        }
        function paint(movingVelocity = 0) {
            if (!current || state().motionStyle !== 'glass') return;
            const extra = reduced() ? 0 : clamp(Math.abs(movingVelocity) / 2800, 0, .16);
            const sx = 1 + extra, sy = 1 - extra * .40;
            pill.style.width = `${current.width.toFixed(2)}px`;
            pill.style.height = `${current.height.toFixed(2)}px`;
            pill.style.transform = `translate3d(${(current.x - current.width / 2).toFixed(2)}px, ${current.y.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
            pill.dataset.ready = 'true';
            bar.dataset.glassReady = 'true';
        }
        function jump(item) {
            if (!item) return;
            stopFrame();
            current = {x:item.x, y:item.y, width:item.width, height:item.height, vx:0, vw:0};
            target = {...item};
            paint();
        }
        function tick(now) {
            frame = 0;
            if (destroyed || !current || !target || state().motionStyle !== 'glass') return;
            if (reduced()) { jump(target); return; }
            const dt = previousTime ? clamp((now - previousTime) / 1000, .001, .032) : 1 / 60;
            previousTime = now;
            // During a drag the indicator closely follows the pointer; after
            // release, the user's speed selects a gentle spring response.
            const dragging = Boolean((tabGesture && tabGesture.dragging) || (contentGesture && contentGesture.dragging));
            const rate = dragging ? 29 : ({slow:13, normal:19, fast:25}[state().motionSpeed] || 19);
            const stiffness = rate * rate, damping = rate * 1.72;
            current.vx += ((target.x - current.x) * stiffness - current.vx * damping) * dt;
            current.vw += ((target.width - current.width) * stiffness - current.vw * damping) * dt;
            current.x += current.vx * dt;
            current.width += current.vw * dt;
            current.y += (target.y - current.y) * Math.min(1, dt * rate);
            current.height += (target.height - current.height) * Math.min(1, dt * rate);
            const settled = Math.abs(target.x - current.x) < .15 && Math.abs(current.vx) < 2 &&
                Math.abs(target.width - current.width) < .15 && Math.abs(current.vw) < 2 &&
                Math.abs(target.y - current.y) < .15 && Math.abs(target.height - current.height) < .15;
            if (settled) { jump(target); return; }
            paint(current.vx);
            frame = win.requestAnimationFrame(tick);
        }
        function moveTo(item, immediate = false) {
            if (!item || state().motionStyle !== 'glass') return;
            target = {...item};
            if (immediate || reduced() || !current || typeof win.requestAnimationFrame !== 'function') {
                jump(item); return;
            }
            if (!frame) { previousTime = 0; frame = win.requestAnimationFrame(tick); }
        }

        // This map is generated solely from the capsule's geometry. It never
        // samples or stores the content beneath the glass. Chromium can use it
        // in an SVG backdrop filter; the CSS blur remains a fallback.
        function updateLensMap(item) {
            if (!mapImage || !item) return;
            const width = Math.max(1, Math.round(item.width)), height = Math.max(1, Math.round(item.height));
            const key = `${width}x${height}`;
            if (key === lensSize || width > 1000 || height > 200) return;
            try {
                const canvas = doc.createElement('canvas');
                canvas.width = width; canvas.height = height;
                const context = canvas.getContext('2d');
                if (!context) return;
                const pixels = context.createImageData(width, height);
                const radius = Math.min(width, height) / 2, centerX = width / 2, centerY = height / 2;
                const straightHalf = Math.max(0, centerX - radius);
                for (let y = 0; y < height; y++) {
                    for (let x = 0; x < width; x++) {
                        const dx = x + .5 - centerX, dy = y + .5 - centerY;
                        const capX = Math.max(0, Math.abs(dx) - straightHalf);
                        const distance = Math.hypot(capX, dy);
                        const depth = radius - distance;
                        const edge = depth >= 0 ? Math.pow(clamp(1 - depth / 6, 0, 1), 1.5) : 0;
                        const normalX = distance ? Math.sign(dx) * capX / distance : 0;
                        const normalY = distance ? dy / distance : 0;
                        const index = (y * width + x) * 4;
                        pixels.data[index] = Math.round(128 + normalX * edge * 110);
                        pixels.data[index + 1] = Math.round(128 + normalY * edge * 110);
                        pixels.data[index + 2] = 128;
                        pixels.data[index + 3] = 255;
                    }
                }
                context.putImageData(pixels, 0, 0);
                // A zero-sized SVG definitions host has a zero percentage
                // viewport in Chromium: numeric primitive dimensions keep the
                // center neutral and confine refraction to the capsule edge.
                mapImage.setAttribute('width', String(width));
                mapImage.setAttribute('height', String(height));
                mapImage.setAttribute('href', canvas.toDataURL('image/png'));
                pill.dataset.lens = 'ready';
                lensSize = key;
            } catch (_error) {
                // A renderer without canvas/SVG support still gets frosted glass.
                delete pill.dataset.lens;
            }
        }
        function refresh(config = {}) {
            if (destroyed) return;
            geometry = measure();
            const item = selectedItem(geometry);
            if (state().motionStyle !== 'glass' || !item) {
                stopFrame(); current = target = null; delete pill.dataset.ready; delete bar.dataset.glassReady;
                return;
            }
            updateLensMap(item);
            if ((tabGesture && tabGesture.dragging) || (contentGesture && contentGesture.dragging)) return;
            moveTo(item, Boolean(config.immediate || !current));
        }
        function consumeClick(flag, event) {
            if (!flag || event.detail === 0) return false; // Never block keyboard activation.
            event.preventDefault(); event.stopImmediatePropagation();
            return true;
        }
        function suppressOneTabClick() {
            suppressTabClick = true;
            win.setTimeout(() => { suppressTabClick = false; }, 0);
        }
        function suppressOneContentClick() {
            suppressContentClick = true;
            win.setTimeout(() => { suppressContentClick = false; }, 0);
        }
        on(bar, 'click', event => { if (consumeClick(suppressTabClick, event)) suppressTabClick = false; }, true);
        roots.forEach(node => on(node, 'click', event => {
            if (consumeClick(suppressContentClick, event)) suppressContentClick = false;
        }, true));

        function tabDown(event) {
            if (destroyed || tabGesture || contentGesture || event.isPrimary === false ||
                (event.pointerType !== 'touch' && event.button !== 0)) return;
            const element = event.target && event.target.closest && event.target.closest('.list-tab');
            if (!element || !bar.contains(element) || element.getAttribute('aria-selected') !== 'true') return;
            geometry = measure();
            const item = geometry && geometry.items.find(row => row.button === element);
            if (!item) return;
            tabGesture = {id:event.pointerId, owner:element, x:event.clientX, y:event.clientY,
                offset:event.clientX - geometry.bounds.left - item.x, lastX:event.clientX,
                active:state().activeTab, dragging:false};
        }
        function dragTab(event) {
            const g = tabGesture;
            if (!g || event.pointerId !== g.id) return false;
            const dx = event.clientX - g.x, dy = event.clientY - g.y;
            if (!g.dragging && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { tabGesture = null; return true; }
            if (!g.dragging && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                g.dragging = true; bar.dataset.dragging = 'true';
                try { g.owner.setPointerCapture(event.pointerId); } catch (_error) { /* optional */ }
            }
            if (g.dragging) {
                if (event.cancelable) event.preventDefault();
                g.lastX = event.clientX;
                geometry = measure() || geometry;
                if (geometry && state().motionStyle === 'glass' && !lowPerformance()) {
                    const first = geometry.items[0], last = geometry.items.at(-1), base = selectedItem(geometry);
                    moveTo({...base, x:clamp(event.clientX - geometry.bounds.left - g.offset, first.x, last.x)}, reduced());
                }
            }
            return true;
        }
        function finishTab(event, canceled = false) {
            const g = tabGesture;
            if (!g || (event && event.pointerId !== g.id)) return false;
            tabGesture = null; delete bar.dataset.dragging;
            if (g.dragging) {
                suppressOneTabClick();
                try { if (g.owner.hasPointerCapture(g.id)) g.owner.releasePointerCapture(g.id); } catch (_error) { /* optional */ }
                const x = (event && Number.isFinite(event.clientX) ? event.clientX : g.lastX);
                geometry = measure() || geometry;
                const item = geometry && nearest(x - geometry.bounds.left - g.offset);
                if (!canceled && item && state().activeTab === g.active && item.name !== g.active) options.choose(item.name, true);
                refresh();
            }
            return true;
        }
        on(bar, 'pointerdown', tabDown);

        function elementFor(targetNode) {
            return targetNode && targetNode.nodeType === 1 ? targetNode : targetNode && targetNode.parentElement;
        }
        function isInteractive(targetNode, within) {
            const el = elementFor(targetNode);
            if (!el || !within.contains(el)) return true;
            const hit = el.closest(INTERACTIVE);
            return Boolean(hit && within.contains(hit));
        }
        function hasHorizontalScroller(targetNode, within) {
            let el = elementFor(targetNode);
            while (el && within.contains(el)) {
                const style = win.getComputedStyle(el);
                if (/(auto|scroll)/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 1) return true;
                if (el === within) break;
                el = el.parentElement;
            }
            return false;
        }
        function selectingText() {
            const selection = typeof win.getSelection === 'function' && win.getSelection();
            return Boolean(selection && !selection.isCollapsed && String(selection).length);
        }
        // Mouse users must still be able to select homework text. Only begin a
        // mouse swipe from non-text space; touch and trackpad swipes can start
        // on text. caretRangeFromPoint may return nearby text in blank space,
        // so verify that the actual glyph rectangle contains the pointer.
        function startsOnSelectableText(container, x, y) {
            try {
                const position = typeof doc.caretPositionFromPoint === 'function' ? doc.caretPositionFromPoint(x, y) : null;
                const caret = !position && typeof doc.caretRangeFromPoint === 'function' ? doc.caretRangeFromPoint(x, y) : null;
                const node = position ? position.offsetNode : caret && caret.startContainer;
                if (!node || node.nodeType !== 3 || !node.nodeValue.trim() || !node.parentElement ||
                    !container.contains(node.parentElement) || win.getComputedStyle(node.parentElement).userSelect === 'none') return false;
                const range = doc.createRange(); range.selectNodeContents(node);
                return [...range.getClientRects()].some(r => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1);
            } catch (_error) { return false; }
        }
        function beginContent(kind, id, x, y, targetNode, container) {
            if (destroyed || tabGesture || contentGesture || isInteractive(targetNode, container) ||
                hasHorizontalScroller(targetNode, container) ||
                (kind === 'pointer' && (selectingText() || startsOnSelectableText(container, x, y)))) return;
            contentGesture = {kind, id, x, y, lastX:x, lastY:y, container, active:state().activeTab,
                dragging:false, originalTransform:container.style.transform, originalWillChange:container.style.willChange,
                currentTransform:''};
        }
        function moveContent(x, y, event) {
            const g = contentGesture;
            if (!g) return;
            const dx = x - g.x, dy = y - g.y;
            if (g.kind === 'pointer' && selectingText()) { finishContent(true); return; }
            if (!g.dragging && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { finishContent(true); return; }
            if (!g.dragging && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.3) {
                g.dragging = true;
                g.container.dataset.swiping = 'true';
                if (g.kind === 'pointer') {
                    try { g.container.setPointerCapture(g.id); } catch (_error) { /* optional */ }
                }
                if (root.BetterSMSMotion) {
                    root.BetterSMSMotion.cancel(g.container, 'better-sms-tab');
                    root.BetterSMSMotion.cancel(g.container, 'better-sms-swipe-return');
                }
            }
            if (!g.dragging) return;
            g.lastX = x; g.lastY = y;
            if (event && event.cancelable && g.kind === 'touch') event.preventDefault();
            const adjacent = neighbor(dx < 0 ? 1 : -1);
            if (state().motionStyle === 'glass' && geometry && adjacent && !lowPerformance()) {
                const from = selectedItem(geometry), to = geometry.items.find(item => item.button === adjacent);
                if (from && to) {
                    const fraction = clamp(Math.abs(dx) / Math.max(70, g.container.getBoundingClientRect().width * .36), 0, 1);
                    moveTo({...from, x:from.x + (to.x - from.x) * fraction}, reduced());
                }
            }
            if (state().motionStyle === 'glass' && !reduced()) {
                const amount = clamp(dx * .24, -34, 34);
                g.currentTransform = `translate3d(${amount.toFixed(1)}px,0,0)`;
                g.container.style.transform = g.currentTransform;
                g.container.style.willChange = 'transform';
            }
        }
        function finishContent(canceled = false) {
            const g = contentGesture;
            if (!g) return;
            contentGesture = null; delete g.container.dataset.swiping;
            try { if (g.kind === 'pointer' && g.container.hasPointerCapture(g.id)) g.container.releasePointerCapture(g.id); } catch (_error) { /* optional */ }
            const wasTransform = g.currentTransform;
            g.container.style.transform = g.originalTransform;
            g.container.style.willChange = g.originalWillChange;
            if (!g.dragging) return;
            suppressOneContentClick();
            const dx = g.lastX - g.x;
            const width = g.container.getBoundingClientRect().width || 400;
            const threshold = clamp(width * .14, 48, 88);
            const adjacent = neighbor(dx < 0 ? 1 : -1);
            const canSwitch = !canceled && Math.abs(dx) >= threshold && adjacent && state().activeTab === g.active &&
                !(g.kind === 'pointer' && selectingText());
            if (canSwitch) {
                options.choose(nameOf(adjacent), true);
            } else if (wasTransform && state().motionStyle === 'glass' && !reduced() && typeof g.container.animate === 'function') {
                try {
                    const duration = ({slow:260, normal:180, fast:120}[state().motionSpeed] || 180);
                    const animation = g.container.animate([{transform:wasTransform}, {transform:g.originalTransform || 'translateX(0)'}],
                        {duration, easing:'cubic-bezier(.22,.8,.24,1)'});
                    animation.id = 'better-sms-swipe-return';
                } catch (_error) { /* Instant reset is safe. */ }
            }
            refresh();
        }
        roots.forEach(container => {
            on(container, 'pointerdown', event => {
                if (event.pointerType === 'touch' || event.isPrimary === false || event.button !== 0) return;
                beginContent('pointer', event.pointerId, event.clientX, event.clientY, event.target, container);
            });
            on(container, 'touchstart', event => {
                if (event.touches.length !== 1) { finishContent(true); return; }
                const touch = event.touches[0];
                beginContent('touch', touch.identifier, touch.clientX, touch.clientY, event.target, container);
            }, {passive:true});
            on(container, 'touchmove', event => {
                const g = contentGesture;
                if (!g || g.kind !== 'touch') return;
                if (event.touches.length !== 1) { finishContent(true); return; }
                const touch = [...event.touches].find(item => item.identifier === g.id);
                if (touch) moveContent(touch.clientX, touch.clientY, event);
            }, {passive:false});
            on(container, 'touchend', event => {
                const g = contentGesture;
                if (g && g.kind === 'touch' && [...event.changedTouches].some(item => item.identifier === g.id)) finishContent();
            }, {passive:true});
            on(container, 'touchcancel', () => {
                if (contentGesture && contentGesture.kind === 'touch') finishContent(true);
            }, {passive:true});
            on(container, 'wheel', event => {
                if (tabGesture || contentGesture || event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY) * 1.2 ||
                    isInteractive(event.target, container) || hasHorizontalScroller(event.target, container)) return;
                const now = win.performance.now();
                if (now < wheelCooldownUntil) return;
                const next = neighbor(event.deltaX > 0 ? 1 : -1);
                if (!next) { wheelTotal = 0; return; }
                if (now - lastWheel > 350 || Math.sign(event.deltaX) !== Math.sign(wheelTotal)) wheelTotal = 0;
                lastWheel = now; wheelTotal += event.deltaX;
                if (event.cancelable) event.preventDefault();
                if (Math.abs(wheelTotal) >= 65) {
                    wheelTotal = 0; wheelCooldownUntil = now + 650;
                    options.choose(nameOf(next), true);
                }
            }, {passive:false});
        });
        on(win, 'pointermove', event => {
            if (dragTab(event)) return;
            if (contentGesture && contentGesture.kind === 'pointer' && event.pointerId === contentGesture.id) {
                moveContent(event.clientX, event.clientY, event);
            }
        }, {passive:false});
        on(win, 'pointerup', event => {
            if (finishTab(event)) return;
            if (contentGesture && contentGesture.kind === 'pointer' && event.pointerId === contentGesture.id) {
                contentGesture.lastX = event.clientX; contentGesture.lastY = event.clientY;
                finishContent();
            }
        });
        on(win, 'pointercancel', event => {
            if (finishTab(event, true)) return;
            if (contentGesture && contentGesture.kind === 'pointer' && event.pointerId === contentGesture.id) finishContent(true);
        });
        on(win, 'blur', () => { finishTab(null, true); finishContent(true); });
        on(win, 'resize', () => refresh({immediate:true}));
        if (typeof win.ResizeObserver === 'function') {
            observer = new win.ResizeObserver(() => refresh({immediate:true}));
            observer.observe(bar);
            tabs().forEach(button => observer.observe(button));
        }
        if (typeof win.matchMedia === 'function') {
            const preference = win.matchMedia(REDUCED_QUERY);
            if (preference && typeof preference.addEventListener === 'function') on(preference, 'change', () => refresh({immediate:true}));
        }
        refresh({immediate:true});
        return {
            refresh,
            destroy() {
                if (destroyed) return;
                finishTab(null, true); finishContent(true); destroyed = true;
                stopFrame();
                if (observer) observer.disconnect();
                listeners.splice(0).forEach(remove => remove());
                delete pill.dataset.ready; delete bar.dataset.glassReady;
            }
        };
    }
    root.BetterSMSGlassNavigation = { create };
})(globalThis);
