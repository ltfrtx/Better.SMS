const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const source = fs.readFileSync(path.join(__dirname, '..', 'motion.js'), 'utf8');

function harness() {
    const dom = new JSDOM('<!doctype html><div id="panel">Fictional sample</div>', {runScripts:'outside-only'});
    const w = dom.window, byElement = new WeakMap(), calls = [];
    let reduce = false, listener;
    w.matchMedia = query => {
        assert.equal(query, '(prefers-reduced-motion: reduce)');
        return {matches:reduce, addEventListener(type, callback) { if (type === 'change') listener = callback; }};
    };
    w.Element.prototype.getAnimations = function() { return (byElement.get(this) || []).filter(a => !a.canceled); };
    w.Element.prototype.animate = function(frames, timing) {
        const animation = {id:'', canceled:false, cancel() { this.canceled = true; }};
        const list = byElement.get(this) || []; list.push(animation); byElement.set(this, list);
        calls.push({element:this, frames, timing, animation});
        return animation;
    };
    w.eval(source);
    return {dom, w, motion:w.BetterSMSMotion, element:w.document.querySelector('#panel'), calls,
        setReduce(value, notify = false) { reduce = value; if (notify && listener) listener({matches:value}); }};
}

test('glass, slide and fade keep all three speeds and their own animation IDs', () => {
    const app = harness();
    const easings = {glass:'cubic-bezier(.22,.8,.24,1)', slide:'cubic-bezier(.22,.61,.36,1)', fade:'cubic-bezier(.2,.7,.25,1)'};
    for (const style of ['glass','slide','fade']) {
        for (const [speed,duration] of Object.entries({fast:180,normal:320,slow:520})) {
            const result = app.motion.play(app.element,{style,speed,direction:1});
            assert.equal(result.played,true);
            const last = app.calls.at(-1);
            assert.equal(last.timing.duration,duration);
            assert.equal(last.timing.easing,easings[style]);
            assert.equal(last.animation.id,'better-sms-tab');
            assert.equal(last.frames.length,2);
            assert.equal(last.frames.at(-1).opacity,1);
            if (style === 'glass') {
                assert.match(last.frames[0].transform,/translateX\(14px\)/);
                assert.doesNotMatch(last.frames[0].transform,/scale|rotate|skew/);
            }
            if (style === 'slide') assert.match(last.frames[0].transform,/translateX\(22px\)/);
            if (style === 'fade') assert.match(last.frames[0].transform,/translateY\(4px\)/);
        }
    }
    assert.equal(app.calls.length,9); app.dom.window.close();
});

test('glass preview deforms the example only, and backward slide directions remain intact', () => {
    const app=harness();
    app.motion.play(app.element,{style:'glass',direction:-1,id:'better-sms-motion-preview'});
    let call=app.calls.at(-1);
    assert.equal(call.frames.length,3);
    assert.match(call.frames[0].transform,/translateX\(-15px\).*scaleX/);
    assert.equal(call.frames.at(-1).transform,'translateX(0) scale(1)');
    app.motion.play(app.element,{style:'slide',direction:-1});
    call=app.calls.at(-1);
    assert.match(call.frames[0].transform,/translateX\(-22px\)/);
    app.dom.window.close();
});

test('removed book preference maps to glass without recreating a page overlay', () => {
    const app=harness();
    assert.deepEqual([...app.motion.STYLES],['glass','slide','fade','off']);
    assert.equal(app.motion.validStyle('book'),'glass');
    assert.equal(app.motion.play(app.element,{style:'book'}).played,true);
    assert.match(app.calls.at(-1).frames[0].transform,/translateX\(14px\)/);
    assert.equal(app.w.document.querySelector('[data-better-sms-book-overlay]'),null);
    app.dom.window.close();
});

test('off and reduced motion cancel only the current matching animation', () => {
    const app=harness();
    const unrelated=app.element.animate([{opacity:1}],{duration:999}); unrelated.id='unrelated';
    const first=app.motion.play(app.element,{style:'glass'}).animation;
    assert.equal(app.motion.play(app.element,{style:'off'}).reason,'off');
    assert.equal(first.canceled,true); assert.equal(unrelated.canceled,false);
    const second=app.motion.play(app.element,{style:'slide'}).animation;
    app.setReduce(true);
    assert.equal(app.motion.play(app.element,{style:'fade'}).reason,'reduced');
    assert.equal(second.canceled,true); assert.equal(unrelated.canceled,false);
    app.dom.window.close();
});

test('unknown settings fall back safely and unsupported Web Animations are nonfatal', () => {
    const app=harness();
    assert.equal(app.motion.validStyle('unknown'),'slide');
    assert.equal(app.motion.validSpeed('__proto__'),'normal');
    assert.equal(app.motion.play(app.element,{style:'invalid',speed:'bad'}).played,true);
    assert.equal(app.calls.at(-1).timing.duration,320);
    assert.match(app.calls.at(-1).frames[0].transform,/translateX/);
    app.element.animate=undefined;
    assert.equal(app.motion.play(app.element,{style:'glass'}).reason,'unsupported');
    assert.equal(app.motion.play(null,{style:'slide'}).reason,'unsupported');
    app.element.animate=() => { throw new Error('unsupported'); };
    assert.equal(app.motion.play(app.element,{style:'fade'}).reason,'unsupported');
    app.dom.window.close();
});

test('turning on reduced motion mid-effect cancels owned animations only', () => {
    const app=harness();
    const animations=['better-sms-tab','better-sms-motion-preview','better-sms-click','better-sms-swipe-return','unrelated']
        .map(id => ({id,canceled:false,cancel(){this.canceled=true;}}));
    app.w.document.getAnimations=() => animations;
    app.setReduce(true,true);
    assert.deepEqual(animations.map(a=>a.canceled),[true,true,true,true,false]);
    app.dom.window.close();
});

test('low performance mode stops new animations and cancels only owned in-flight animations', () => {
    const app=harness();
    const animations=['better-sms-tab','better-sms-motion-preview','better-sms-click','better-sms-swipe-return',
        'better-sms-profile-menu','better-sms-ui-settings','unrelated'].map(id=>({id,canceled:false,cancel(){this.canceled=true;}}));
    app.w.document.getAnimations=()=>animations;
    app.w.document.documentElement.dataset.lowPerformance='true';
    assert.equal(app.motion.reducedMotion(),true);
    assert.equal(app.motion.play(app.element,{style:'glass'}).reason,'reduced');
    assert.equal(app.motion.playUI(app.element,{style:'glass'}).reason,'reduced');
    assert.equal(app.calls.length,0);
    app.motion.cancelOwnedAnimations();
    assert.deepEqual(animations.map(a=>a.canceled),[true,true,true,true,true,true,false]);
    app.w.document.documentElement.dataset.lowPerformance='false';
    assert.equal(app.motion.reducedMotion(),false);
    assert.equal(app.motion.play(app.element,{style:'glass'}).played,true);
    app.setReduce(true);assert.equal(app.motion.reducedMotion(),true);
    app.dom.window.close();
});
