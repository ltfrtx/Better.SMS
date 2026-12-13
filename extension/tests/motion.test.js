const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'motion.js'), 'utf8');

function harness() {
    const dom = new JSDOM('<!doctype html><div id="panel"></div>', { runScripts: 'outside-only' });
    const { window: w } = dom;
    let reduce = false;
    const calls = [], byElement = new WeakMap();
    w.matchMedia = query => {
        assert.equal(query, '(prefers-reduced-motion: reduce)');
        return { matches: reduce };
    };
    w.Element.prototype.getAnimations = function() { return (byElement.get(this) || []).filter(a => !a.canceled); };
    w.Element.prototype.animate = function(frames, timing) {
        const animation = {
            id: '', canceled: false,
            cancel() { this.canceled = true; }
        };
        const prior = byElement.get(this) || [];
        prior.push(animation); byElement.set(this, prior);
        calls.push({ element: this, frames, timing, animation });
        return animation;
    };
    w.eval(source);
    return { dom, w, motion: w.BetterSMSMotion, element: w.document.querySelector('#panel'), calls,
        setReduce(value) { reduce = value; } };
}

test('all three animated styles use each of the three requested speeds', () => {
    const app = harness();
    const { motion, element, calls } = app;
    const durations = { fast: 180, normal: 320, slow: 520 };
    const easings = { book:'cubic-bezier(.3,.08,.25,1)', slide:'cubic-bezier(.22,.61,.36,1)', fade:'cubic-bezier(.2,.7,.25,1)' };
    for (const style of ['book', 'slide', 'fade']) {
        for (const [speed, duration] of Object.entries(durations)) {
            const result = motion.play(element, { style, speed, direction: 1 });
            assert.equal(result.played, true);
            const call = calls.at(-1);
            assert.equal(call.timing.duration, duration);
            assert.equal(call.timing.easing, easings[style]);
            assert.equal(call.animation.id, 'better-sms-tab');
            assert.equal(call.frames.length, 2);
            assert.equal(call.frames[1].opacity, 1);
            if (style === 'book') assert.match(call.frames[0].transform, /perspective\(900px\) rotateY\(-28deg\)/);
            if (style === 'slide') assert.match(call.frames[0].transform, /translateX\(22px\)/);
            if (style === 'fade') assert.match(call.frames[0].transform, /translateY\(4px\)/);
        }
    }
    assert.equal(calls.length, 9);
    app.dom.window.close();
});

test('book and slide reverse direction for a backwards tab switch', () => {
    const app = harness();
    for (const direction of [1, -1]) {
        app.motion.play(app.element, { style: 'book', direction });
        const frame = app.calls.at(-1).frames[0];
        assert.equal(frame.transformOrigin, direction === 1 ? 'left center' : 'right center');
        assert.match(frame.transform, direction === 1 ? /rotateY\(-28deg\)/ : /rotateY\(28deg\)/);
        app.motion.play(app.element, { style: 'slide', direction });
        assert.match(app.calls.at(-1).frames[0].transform, direction === 1 ? /translateX\(22px\)/ : /translateX\(-22px\)/);
    }
    app.dom.window.close();
});

test('off and reduced-motion cancel an active page transition without playing another', () => {
    const app = harness();
    const { motion, element, calls } = app;
    const first = motion.play(element, { style: 'book', speed: 'slow' }).animation;
    assert.equal(motion.play(element, { style: 'off' }).reason, 'off');
    assert.equal(first.canceled, true);
    assert.equal(calls.length, 1);
    const second = motion.play(element, { style: 'slide', speed: 'fast' }).animation;
    app.setReduce(true);
    assert.equal(motion.play(element, { style: 'fade' }).reason, 'reduced');
    assert.equal(second.canceled, true);
    assert.equal(calls.length, 2);
    app.dom.window.close();
});

test('rapid changes cancel only the controller\'s own animations and preserve another effect', () => {
    const app = harness();
    const { motion, element } = app;
    const unrelated = element.animate([{ opacity: 1 }], { duration: 999 });
    unrelated.id = 'unrelated';
    const first = motion.play(element, { style: 'book' }).animation;
    const second = motion.play(element, { style: 'slide' }).animation;
    assert.equal(first.canceled, true);
    assert.equal(second.canceled, false);
    assert.equal(unrelated.canceled, false);
    motion.cancel(element, 'better-sms-tab');
    assert.equal(second.canceled, true);
    assert.equal(unrelated.canceled, false);
    app.dom.window.close();
});

test('unknown settings fall back to book and normal; unsupported animation is safe', () => {
    const app = harness();
    const { motion, element, calls } = app;
    assert.equal(motion.validStyle('not-an-effect'), 'book');
    assert.equal(motion.validSpeed('__proto__'), 'normal');
    motion.play(element, { style: 'not-an-effect', speed: 'not-a-speed' });
    assert.equal(calls.at(-1).timing.duration, 320);
    assert.match(calls.at(-1).frames[0].transform, /rotateY/);
    element.animate = undefined;
    assert.equal(motion.play(element, { style: 'slide' }).reason, 'unsupported');
    assert.equal(motion.play(null, { style: 'slide' }).reason, 'unsupported');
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
