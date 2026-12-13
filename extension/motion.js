/* Isolated visual animations. Never accesses stored records/settings or makes requests. */
(function attachBetterSMSMotion(root) {
    'use strict';

    const STYLES = Object.freeze(['book', 'slide', 'fade', 'off']);
    const SPEEDS = Object.freeze({ fast: 180, normal: 320, slow: 520 });
    const EASINGS = Object.freeze({
        book: 'cubic-bezier(.42,0,.58,1)',
        slide: 'cubic-bezier(.22,.61,.36,1)',
        fade: 'cubic-bezier(.2,.7,.25,1)'
    });
    const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';
    // A book overlay exists only for the lifetime of its owning animation.
    const activeBooks = new Map();
    let cachedSnapshotCSS = '';

    // If the system preference changes while an effect is in progress, stop
    // only our own animations immediately; unrelated animations are untouched.
    if (typeof root.matchMedia === 'function') {
        const preference = root.matchMedia(REDUCED_QUERY);
        if (preference && typeof preference.addEventListener === 'function') {
            preference.addEventListener('change', event => {
                if (!event.matches) return;
                const ids = ['better-sms-tab', 'better-sms-motion-preview', 'better-sms-click'];
                for (const active of [...activeBooks.values()]) { active.dispose(); active.animation.cancel(); }
                if (root.document && typeof root.document.getAnimations === 'function') {
                    root.document.getAnimations().filter(animation => ids.includes(animation.id)).forEach(animation => animation.cancel());
                }
            });
        }
    }

    function validStyle(value) { return STYLES.includes(value) ? value : 'slide'; }
    function validSpeed(value) { return Object.prototype.hasOwnProperty.call(SPEEDS, value) ? value : 'normal'; }
    function reducedMotion() {
        return typeof root.matchMedia === 'function' && root.matchMedia(REDUCED_QUERY).matches;
    }
    function cancel(element, id) {
        if (!element) return;
        const active = activeBooks.get(element);
        if (active && active.id === id) active.dispose();
        if (typeof element.getAnimations !== 'function') return;
        element.getAnimations().filter(animation => animation.id === id).forEach(animation => animation.cancel());
    }
    function framesFor(style, direction) {
        const sign = direction < 0 ? -1 : 1;
        if (style === 'slide') return [
            { opacity: .72, transform: `translateX(${sign * 22}px)` },
            { opacity: 1, transform: 'translateX(0)' }
        ];
        return [
            { opacity: .55, transform: 'translateY(4px)' },
            { opacity: 1, transform: 'translateY(0)' }
        ];
    }

    // Capture a local, short-lived visual copy before the selected tab changes.
    // It stays inside an isolated shadow root: IDs and controls cannot interfere
    // with the live interface. No screenshot, storage or network is involved.
    function capture(element, options = {}) {
        if (!element || !root.document || !element.isConnected || typeof element.getBoundingClientRect !== 'function') return null;
        if (typeof element.animate !== 'function' || reducedMotion()) return null;
        const rect = element.getBoundingClientRect();
        const guard = options.clipBelow && options.clipBelow.getBoundingClientRect();
        const header = options.clipBelow && root.document.querySelector('.header');
        const headerRect = header && header.getBoundingClientRect();
        const left = Math.max(0, rect.left);
        const right = Math.min(root.innerWidth, rect.right);
        const top = Math.max(0, rect.top, guard ? guard.bottom : 0, headerRect ? headerRect.bottom : 0);
        const bottom = Math.min(root.innerHeight, options.clipToElement ? rect.bottom : root.innerHeight);
        if (!(right - left > 1 && bottom - top > 1)) return null;
        try {
            const clone = element.cloneNode(true);
            clone.hidden = false;
            clone.inert = true;
            // A dialog in the original is never recreated as an interactive or
            // top-layer element in the visual copy.
            clone.querySelectorAll('dialog, script, iframe, object, embed, img, image, video, audio, source, track, link').forEach(node => node.remove());
            return {
                clone, left, top, width:right - left, height:bottom - top,
                x:rect.left - left, y:rect.top - top, sourceWidth:rect.width,
                theme:root.document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
                isPreview:Boolean(options.clipToElement),
                background:root.getComputedStyle(root.document.body).backgroundColor,
                font:root.getComputedStyle(element).font,
                color:root.getComputedStyle(element).color
            };
        } catch (_error) { return null; }
    }

    // A tall old tab can shrink after the switch and make Chrome clamp the
    // scroll position. Re-align the copy to the new page and re-check the
    // current tab bar before mounting, rather than trusting stale coordinates.
    function alignToPage(snapshot, element, clipBelow) {
        if (!snapshot || !clipBelow || snapshot.isPreview) return snapshot;
        const rect = element.getBoundingClientRect(), guard = clipBelow.getBoundingClientRect();
        const header = root.document.querySelector('.header');
        const headerRect = header && header.getBoundingClientRect();
        const left = Math.max(0, rect.left), right = Math.min(root.innerWidth, rect.right);
        const top = Math.max(0, rect.top, guard.bottom, headerRect ? headerRect.bottom : 0);
        const height = root.innerHeight - top;
        if (!(right - left > 1 && height > 1)) return null;
        return {...snapshot, left, top, width:right - left, height,
            x:rect.left - left, y:rect.top - top, sourceWidth:rect.width};
    }

    function snapshotCSS() {
        if (!cachedSnapshotCSS) {
            cachedSnapshotCSS = [...root.document.querySelectorAll('head > style')].map(style => style.textContent).join('\n')
                .replace(/html\[data-theme="dark"\]/g, ':host([data-theme="dark"])');
        }
        return cachedSnapshotCSS;
    }

    function svgElement(name, attrs = {}) {
        const node = root.document.createElementNS('http://www.w3.org/2000/svg', name);
        for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
        return node;
    }

    // The old page remains flat and is revealed away along a curved edge.
    // A narrow shaded reverse side creates a paper curl, all clipped to a
    // rectangle below the tabs. The live page is never rotated or skewed.
    function mountBook(element, snapshot, animation, direction, id, clipBelow) {
        let { width, height } = snapshot;
        const sign = direction < 0 ? -1 : 1;
        const host = root.document.createElement('div');
        host.dataset.betterSmsBookOverlay = '';
        host.dataset.theme = snapshot.theme;
        host.dataset.direction = sign > 0 ? 'forward' : 'backward';
        host.dataset.animationId = id;
        host.setAttribute('aria-hidden', 'true');
        Object.assign(host.style, {
            position:'fixed', left:`${snapshot.left}px`, top:`${snapshot.top}px`,
            width:`${width}px`, height:`${height}px`, overflow:'hidden',
            zIndex:snapshot.isPreview ? '7' : '3', pointerEvents:'none', contain:'strict', background:'transparent',
            font:snapshot.font, color:snapshot.color
        });
        try {
            const shadow = host.attachShadow({mode:'open'});
            const style = root.document.createElement('style');
            style.textContent = snapshotCSS();
            shadow.appendChild(style);

            const sheet = root.document.createElement('div');
            sheet.setAttribute('part', 'page-front');
            Object.assign(sheet.style, {
                position:'absolute', inset:'0', overflow:'hidden',
                background:snapshot.background, pointerEvents:'none'
            });
            const clone = snapshot.clone;
            Object.assign(clone.style, {
                position:'relative', left:`${snapshot.x}px`, top:`${snapshot.y}px`,
                width:`${snapshot.sourceWidth}px`, maxWidth:'none', margin:'0'
            });
            sheet.appendChild(clone);
            shadow.appendChild(sheet);

            const svg = svgElement('svg', {viewBox:`0 0 ${width} ${height}`, width, height, 'aria-hidden':'true', 'data-better-sms-curl':''});
            Object.assign(svg.style, {position:'absolute', inset:'0', pointerEvents:'none', overflow:'hidden'});
            const defs = svgElement('defs');
            const paperGradient = svgElement('linearGradient', {id:'better-sms-book-paper', gradientUnits:'userSpaceOnUse'});
            const shadowGradient = svgElement('linearGradient', {id:'better-sms-book-shade', gradientUnits:'userSpaceOnUse'});
            const paperStops = snapshot.theme === 'dark' ?
                [['0%','#263c51'], ['30%','#3c556b'], ['62%','#324b60'], ['100%','#1a2c3f']] :
                [['0%','#dbe8f1'], ['30%','#ffffff'], ['62%','#f7fbfe'], ['100%','#c9dce9']];
            for (const [offset, color] of paperStops) paperGradient.appendChild(svgElement('stop', {offset, 'stop-color':color}));
            const shadowColor = snapshot.theme === 'dark' ? '#02060c' : '#49677c';
            shadowGradient.appendChild(svgElement('stop', {offset:'0%', 'stop-color':shadowColor, 'stop-opacity':'.18'}));
            shadowGradient.appendChild(svgElement('stop', {offset:'100%', 'stop-color':shadowColor, 'stop-opacity':'0'}));
            defs.append(paperGradient, shadowGradient); svg.appendChild(defs);
            const castShadow = svgElement('path', {fill:'url(#better-sms-book-shade)'});
            const paper = svgElement('path', {fill:'url(#better-sms-book-paper)', stroke:snapshot.theme === 'dark' ? '#577186' : '#b8ccda', 'stroke-opacity':'.48', 'stroke-width':'.8'});
            const crease = svgElement('path', {fill:'none', stroke:snapshot.theme === 'dark' ? '#99b6c8' : '#ffffff', 'stroke-opacity':'.58', 'stroke-width':'.9'});
            svg.append(castShadow, paper, crease);
            shadow.appendChild(svg);
            root.document.body.appendChild(host);

            let frame = 0, disposed = false;
            const mirror = x => sign > 0 ? x : width - x;
            const fmt = value => Number(value.toFixed(2));
            const path = points => points.map((point, i) => `${i ? 'L' : 'M'} ${fmt(point.x)} ${fmt(point.y)}`).join(' ');
            const header = clipBelow && root.document.querySelector('.header');
            // Asynchronously loaded calendar content can add a scrollbar or
            // shift the tab bar. Follow the current geometry on each frame;
            // the curl always remains below the current navigation boundary.
            function syncGeometry() {
                if (!clipBelow || snapshot.isPreview) return true;
                const rect = element.getBoundingClientRect(), guard = clipBelow.getBoundingClientRect();
                const headerRect = header && header.getBoundingClientRect();
                const left = Math.max(0, rect.left), right = Math.min(root.innerWidth, rect.right);
                const top = Math.max(0, rect.top, guard.bottom, headerRect ? headerRect.bottom : 0);
                const newWidth = right - left, newHeight = root.innerHeight - top;
                if (!(newWidth > 1 && newHeight > 1)) return false;
                const box = host.getBoundingClientRect();
                if (Math.abs(box.left-left) > .25 || Math.abs(box.top-top) > .25 ||
                    Math.abs(width-newWidth) > .25 || Math.abs(height-newHeight) > .25) {
                    width = newWidth; height = newHeight;
                    Object.assign(host.style, {left:`${left}px`, top:`${top}px`, width:`${width}px`, height:`${height}px`});
                    Object.assign(clone.style, {left:`${rect.left-left}px`, top:`${rect.top-top}px`, width:`${rect.width}px`});
                    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
                    svg.setAttribute('width', width); svg.setAttribute('height', height);
                }
                return true;
            }
            function paint(progress) {
                const p = Math.max(0, Math.min(1, Number(progress) || 0));
                const amount = Math.sin(Math.PI * p);
                const flap = Math.min(width * .155, 105) * Math.pow(amount, .65);
                const shadeWidth = Math.min(width * .085, 52) * Math.pow(amount, .55);
                const edgeTop = width * (1.02 - 1.34 * p);
                const edgeBottom = width * (1.30 - 1.34 * p);
                const seam = [], outer = [], shadeOuter = [];
                const steps = 24;
                for (let i = 0; i <= steps; i++) {
                    const ratio = i / steps, y = height * ratio;
                    const bend = width * .065 * amount * Math.sin(Math.PI * ratio);
                    const x = edgeTop + (edgeBottom - edgeTop) * ratio + bend;
                    const curvedWidth = flap * (.72 + .28 * Math.sin(Math.PI * ratio));
                    seam.push({x:mirror(x), y});
                    outer.push({x:mirror(x - curvedWidth), y});
                    shadeOuter.push({x:mirror(x + shadeWidth), y});
                }
                const fixedSide = sign > 0 ? 0 : width;
                const clip = [{x:fixedSide,y:0}, ...seam, {x:fixedSide,y:height}]
                    .map(point => `${fmt(point.x)}px ${fmt(point.y)}px`).join(',');
                sheet.style.clipPath = `polygon(${clip})`;
                paper.setAttribute('d', `${path(seam)} ${path([...outer].reverse()).replace(/^M/, 'L')} Z`);
                castShadow.setAttribute('d', `${path(seam)} ${path([...shadeOuter].reverse()).replace(/^M/, 'L')} Z`);
                crease.setAttribute('d', path(seam));
                const mid = seam[Math.floor(steps / 2)];
                const dy = height, dx = sign * (edgeBottom - edgeTop), length = Math.hypot(dx, dy) || 1;
                const nx = sign * dy / length, ny = -sign * dx / length;
                const gradient = (node, start, end) => {
                    node.setAttribute('x1', fmt(mid.x + nx * start)); node.setAttribute('y1', fmt(mid.y + ny * start));
                    node.setAttribute('x2', fmt(mid.x + nx * end)); node.setAttribute('y2', fmt(mid.y + ny * end));
                };
                gradient(paperGradient, -Math.max(flap, .01), 0);
                gradient(shadowGradient, 0, Math.max(shadeWidth, .01));
                host.dataset.progress = p.toFixed(3);
            }
            function dispose() {
                if (disposed) return;
                disposed = true;
                if (frame) root.cancelAnimationFrame(frame);
                root.removeEventListener('resize', interrupted);
                root.document.removeEventListener('scroll', interrupted, true);
                root.document.removeEventListener('pointerdown', interactive, true);
                root.document.removeEventListener('focusin', interactive, true);
                if (activeBooks.get(element)?.animation === animation) activeBooks.delete(element);
                host.remove();
            }
            function interrupted() { dispose(); if (animation.playState !== 'idle') animation.cancel(); }
            // Do not swallow a quick interaction with the selected page. Reveal it
            // immediately before the original event reaches the real control.
            function interactive(event) { if (element.contains(event.target)) interrupted(); }
            function tick() {
                if (disposed) return;
                if (!element.isConnected || !element.getClientRects().length || !syncGeometry()) { interrupted(); return; }
                const timing = animation.effect && animation.effect.getComputedTiming();
                paint(timing && timing.progress != null ? timing.progress : 0);
                if (animation.playState === 'finished' || animation.playState === 'idle') { dispose(); return; }
                frame = root.requestAnimationFrame(tick);
            }
            paint(0);
            activeBooks.set(element, {id, animation, dispose});
            animation.addEventListener('finish', dispose, {once:true});
            animation.addEventListener('cancel', dispose, {once:true});
            root.addEventListener('resize', interrupted, {once:true});
            root.document.addEventListener('scroll', interrupted, true);
            root.document.addEventListener('pointerdown', interactive, true);
            root.document.addEventListener('focusin', interactive, true);
            frame = root.requestAnimationFrame(tick);
        } catch (error) {
            const active = activeBooks.get(element);
            if (active && active.animation === animation) active.dispose();
            host.remove();
            throw error;
        }
    }

    function play(element, options = {}) {
        const id = options.id || 'better-sms-tab';
        cancel(element, id);
        const style = validStyle(options.style);
        if (style === 'off') return { played: false, reason: 'off' };
        if (reducedMotion()) return { played: false, reason: 'reduced' };
        if (!element || typeof element.animate !== 'function') return { played: false, reason: 'unsupported' };
        let animation;
        try {
            if (style === 'book') {
                const captured = Object.prototype.hasOwnProperty.call(options, 'snapshot') ? options.snapshot : capture(element, {clipToElement:true});
                const snapshot = alignToPage(captured, element, options.clipBelow);
                if (!snapshot || !root.Element || typeof root.Element.prototype.attachShadow !== 'function' || typeof root.requestAnimationFrame !== 'function') {
                    return { played:false, reason:'unsupported' };
                }
                // Timeline only: it never transforms or fades the real panel.
                animation = element.animate([
                    {'--better-sms-book-progress':'0'}, {'--better-sms-book-progress':'1'}
                ], {duration:SPEEDS[validSpeed(options.speed)], easing:EASINGS.book});
                animation.id = id;
                mountBook(element, snapshot, animation, options.direction, id, options.clipBelow);
            } else {
                animation = element.animate(framesFor(style, options.direction), {
                    duration: SPEEDS[validSpeed(options.speed)], easing: EASINGS[style]
                });
                animation.id = id;
            }
            return { played: true, animation };
        } catch (_error) {
            if (animation) animation.cancel();
            const active = activeBooks.get(element); if (active && active.id === id) active.dispose();
            return { played: false, reason: 'unsupported' };
        }
    }

    root.BetterSMSMotion = { STYLES, SPEEDS, validStyle, validSpeed, reducedMotion, cancel, capture, play };
})(globalThis);
