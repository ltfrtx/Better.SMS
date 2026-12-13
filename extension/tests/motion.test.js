const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'motion.js'), 'utf8');

function harness() {
    const dom = new JSDOM('<!doctype html><html data-theme="light"><head><style>#panel{color:#123456}</style></head><body><div id="panel"><span id="sample">fictional</span></div></body></html>', { runScripts: 'outside-only' });
    const { window: w } = dom;
    let reduce = false, nextFrame = 0, reducedListener;
    const calls = [], byElement = new WeakMap(), frames = new Map();
    w.matchMedia = query => {
        assert.equal(query, '(prefers-reduced-motion: reduce)');
        return { matches: reduce, addEventListener(type, callback) { if (type === 'change') reducedListener = callback; } };
    };
    w.requestAnimationFrame = callback => { const id = ++nextFrame; frames.set(id, callback); return id; };
    w.cancelAnimationFrame = id => frames.delete(id);
    w.Element.prototype.getAnimations = function() { return (byElement.get(this) || []).filter(a => !a.canceled && a.playState !== 'finished'); };
    w.Element.prototype.animate = function(keyframes, timing) {
        const listeners = {};
        const animation = {
            id:'', canceled:false, playState:'running', progress:0,
            effect:{ getComputedTiming() { return {progress:animation.progress}; }, getTiming() { return timing; } },
            addEventListener(type, callback) { (listeners[type] ||= []).push(callback); },
            cancel() { this.canceled = true; this.playState = 'idle'; (listeners.cancel || []).forEach(fn => fn()); },
            finish() { this.playState = 'finished'; (listeners.finish || []).forEach(fn => fn()); }
        };
        const prior = byElement.get(this) || [];
        prior.push(animation); byElement.set(this, prior);
        calls.push({ element:this, frames:keyframes, timing, animation });
        return animation;
    };
    const element = w.document.querySelector('#panel');
    const rect = {left:18, right:718, top:210, bottom:600, width:700, height:390};
    element.getBoundingClientRect = () => rect;
    element.getClientRects = () => [rect];
    w.eval(source);
    return { dom, w, motion:w.BetterSMSMotion, element, calls,
        setReduce(value, emit = false) { reduce = value; if (emit && reducedListener) reducedListener({matches:value}); },
        frame(progress, animation) {
            animation.progress = progress;
            const scheduled = [...frames.values()]; frames.clear(); scheduled.forEach(fn => fn());
        }
    };
}

test('all three animated styles retain the three requested speeds; book never transforms its live panel', () => {
    const app = harness();
    const { motion, element, calls } = app;
    const durations = { fast:180, normal:320, slow:520 };
    const easings = { book:'cubic-bezier(.42,0,.58,1)', slide:'cubic-bezier(.22,.61,.36,1)', fade:'cubic-bezier(.2,.7,.25,1)' };
    for (const style of ['book', 'slide', 'fade']) {
        for (const [speed, duration] of Object.entries(durations)) {
            const result = motion.play(element, { style, speed, direction:1 });
            assert.equal(result.played, true);
            const call = calls.at(-1);
            assert.equal(call.timing.duration, duration);
            assert.equal(call.timing.easing, easings[style]);
            assert.equal(call.animation.id, 'better-sms-tab');
            assert.equal(call.frames.length, 2);
            if (style === 'book') {
                assert.equal(call.frames[0]['--better-sms-book-progress'], '0');
                assert.equal(call.frames[1]['--better-sms-book-progress'], '1');
                assert.equal(call.frames[0].transform, undefined);
                assert.equal(call.frames[1].transform, undefined);
                assert.ok(app.w.document.querySelector('[data-better-sms-book-overlay]'));
            } else {
                assert.equal(call.frames[1].opacity, 1);
                if (style === 'slide') assert.match(call.frames[0].transform, /translateX\(22px\)/);
                if (style === 'fade') assert.match(call.frames[0].transform, /translateY\(4px\)/);
            }
        }
    }
    assert.equal(calls.length, 9);
    app.dom.window.close();
});

test('book mirrors the clipping edge backwards without rotating the live content; slide keeps its original directions', () => {
    const app = harness();
    for (const direction of [1, -1]) {
        const book = app.motion.play(app.element, { style:'book', direction }).animation;
        app.frame(.5, book);
        const host = app.w.document.querySelector('[data-better-sms-book-overlay]');
        const clip = host.shadowRoot.querySelector('[part="page-front"]').style.clipPath;
        assert.match(clip, direction === 1 ? /^polygon\(0px 0px,/ : /^polygon\(700px 0px,/);
        assert.equal(host.dataset.progress, '0.500');
        assert.equal(app.element.style.transform, '');
        assert.ok(host.shadowRoot.querySelector('svg[data-better-sms-curl] path').getAttribute('d'));
        app.motion.play(app.element, { style:'slide', direction });
        assert.match(app.calls.at(-1).frames[0].transform, direction === 1 ? /translateX\(22px\)/ : /translateX\(-22px\)/);
        assert.equal(app.w.document.querySelector('[data-better-sms-book-overlay]'), null);
    }
    app.dom.window.close();
});

test('old content is a temporary inert, shadow-isolated copy and cannot duplicate live IDs', () => {
    const app = harness();
    const snapshot = app.motion.capture(app.element, {clipBelow:{getBoundingClientRect:() => ({bottom:230})}});
    assert.equal(snapshot.top, 230);
    const target = app.w.document.createElement('div'); app.w.document.body.append(target);
    target.getBoundingClientRect = app.element.getBoundingClientRect;
    target.getClientRects = app.element.getClientRects;
    const result = app.motion.play(target, {style:'book', snapshot});
    assert.equal(result.played, true);
    const host = app.w.document.querySelector('[data-better-sms-book-overlay]');
    assert.equal(host.getAttribute('aria-hidden'), 'true');
    assert.equal(host.style.top, '230px');
    assert.equal(host.style.zIndex, '3');
    assert.equal(host.shadowRoot.querySelector('#panel').inert, true);
    assert.equal(host.shadowRoot.querySelector('#sample').textContent, 'fictional');
    assert.equal(app.w.document.querySelectorAll('#sample').length, 1);
    assert.equal(target.style.transform, '');
    result.animation.finish();
    assert.equal(app.w.document.querySelector('[data-better-sms-book-overlay]'), null);
    assert.equal(app.w.document.querySelector('#sample').textContent, 'fictional');
    app.dom.window.close();
});

test('scroll or layout reflow realigns the copy below the new tab-bar position', () => {
    const app = harness();
    const guard = {bottom:200};
    const clipBelow = {getBoundingClientRect:() => guard};
    const snapshot = app.motion.capture(app.element, {clipBelow});
    guard.bottom = 300;
    const updated = {left:18,right:718,top:315,bottom:600,width:700,height:285};
    app.element.getBoundingClientRect = () => updated;
    app.element.getClientRects = () => [updated];
    const result = app.motion.play(app.element, {style:'book', snapshot, clipBelow});
    assert.equal(result.played,true);
    assert.equal(app.w.document.querySelector('[data-better-sms-book-overlay]').style.top,'315px');
    assert.equal(app.w.document.querySelector('[data-better-sms-book-overlay]').style.height,'453px');
    result.animation.finish(); app.dom.window.close();
});

test('a live book overlay is removed immediately when reduced motion is enabled', () => {
    const app = harness();
    const unrelated = app.element.animate([{opacity:1}], {duration:900}); unrelated.id = 'unrelated';
    const book = app.motion.play(app.element, {style:'book'}).animation;
    app.setReduce(true, true);
    assert.equal(book.canceled,true); assert.equal(unrelated.canceled,false);
    assert.equal(app.w.document.querySelector('[data-better-sms-book-overlay]'),null);
    app.dom.window.close();
});

test('preview is clipped to the card, appears above settings and disappears on interruption', () => {
    const app = harness();
    const preview = app.motion.play(app.element, {style:'book', id:'better-sms-motion-preview'}).animation;
    let host = app.w.document.querySelector('[data-better-sms-book-overlay]');
    assert.equal(host.style.zIndex, '7');
    assert.equal(host.style.height, '390px');
    app.w.document.dispatchEvent(new app.w.Event('scroll'));
    assert.equal(preview.canceled, true);
    assert.equal(app.w.document.querySelector('[data-better-sms-book-overlay]'), null);
    app.dom.window.close();
});

test('a quick interaction immediately reveals the live page without swallowing the event', () => {
    const app = harness();
    const animation = app.motion.play(app.element, {style:'book'}).animation;
    const child = app.element.querySelector('#sample');
    let received = false;
    child.addEventListener('pointerdown', () => { received = true; });
    child.dispatchEvent(new app.w.Event('pointerdown', {bubbles:true}));
    assert.equal(received, true);
    assert.equal(animation.canceled, true);
    assert.equal(app.w.document.querySelector('[data-better-sms-book-overlay]'), null);
    app.dom.window.close();
});

test('off and reduced-motion cancel an active page transition without playing another', () => {
    const app = harness();
    const { motion, element, calls } = app;
    const first = motion.play(element, { style:'book', speed:'slow' }).animation;
    assert.equal(motion.play(element, { style:'off' }).reason, 'off');
    assert.equal(first.canceled, true);
    assert.equal(app.w.document.querySelector('[data-better-sms-book-overlay]'), null);
    assert.equal(calls.length, 1);
    const second = motion.play(element, { style:'slide', speed:'fast' }).animation;
    app.setReduce(true);
    assert.equal(motion.play(element, { style:'fade' }).reason, 'reduced');
    assert.equal(second.canceled, true);
    assert.equal(calls.length, 2);
    app.dom.window.close();
});

test('rapid changes cancel only the controller\'s own animations and preserve another effect', () => {
    const app = harness();
    const { motion, element } = app;
    const unrelated = element.animate([{ opacity:1 }], { duration:999 });
    unrelated.id = 'unrelated';
    const first = motion.play(element, { style:'book' }).animation;
    const second = motion.play(element, { style:'slide' }).animation;
    assert.equal(first.canceled, true);
    assert.equal(second.canceled, false);
    assert.equal(unrelated.canceled, false);
    motion.cancel(element, 'better-sms-tab');
    assert.equal(second.canceled, true);
    assert.equal(unrelated.canceled, false);
    app.dom.window.close();
});

test('unknown settings fall back to slide and normal; unsupported animation is safe', () => {
    const app = harness();
    const { motion, element, calls } = app;
    assert.equal(motion.validStyle('not-an-effect'), 'slide');
    assert.equal(motion.validSpeed('__proto__'), 'normal');
    assert.equal(motion.play(element, { style:'not-an-effect', speed:'not-a-speed' }).played, true);
    assert.equal(calls.at(-1).timing.duration, 320);
    assert.match(calls.at(-1).frames[0].transform, /translateX/);
    element.animate = undefined;
    assert.equal(motion.play(element, { style:'slide' }).reason, 'unsupported');
    assert.equal(motion.play(null, { style:'slide' }).reason, 'unsupported');
    app.dom.window.close();
});

test('a failed book overlay is removed and the real content remains usable', () => {
    const app = harness();
    const original = app.w.SVGElement.prototype.setAttribute;
    app.w.SVGElement.prototype.setAttribute = function(name, value) {
        if (name === 'd') throw new Error('simulated unsupported SVG');
        return original.call(this, name, value);
    };
    const result = app.motion.play(app.element, {style:'book'});
    assert.equal(result.played, false);
    assert.equal(result.reason, 'unsupported');
    assert.equal(app.w.document.querySelector('[data-better-sms-book-overlay]'), null);
    assert.equal(app.element.querySelector('#sample').textContent, 'fictional');
    assert.equal(app.calls.at(-1).animation.canceled, true);
    app.dom.window.close();
});

test('turning on reduced motion mid-animation stops only our current effects', () => {
    const dom = new JSDOM('<!doctype html>', { runScripts:'outside-only' });
    const { window:w } = dom;
    let onChange;
    const animations = ['better-sms-tab','better-sms-motion-preview','better-sms-click','unrelated']
        .map(id => ({ id, canceled:false, cancel() { this.canceled = true; } }));
    w.matchMedia = () => ({ matches:false, addEventListener(type, callback) { assert.equal(type,'change'); onChange = callback; } });
    w.document.getAnimations = () => animations;
    w.eval(source);
    onChange({matches:false});
    assert.equal(animations.some(a => a.canceled), false);
    onChange({matches:true});
    assert.deepEqual(animations.map(a => a.canceled), [true,true,true,false]);
    dom.window.close();
});
