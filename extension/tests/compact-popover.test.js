const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const code=fs.readFileSync(path.join(__dirname,'..','compact-popover.js'),'utf8');
function make(options) {
    const dom=new JSDOM('<div id="anchor"><button id="trigger" aria-controls="panel">詳情</button><div id="panel"><a href="#">SMS</a></div></div><button id="outside">Outside</button>',{runScripts:'outside-only',pretendToBeVisual:true});
    const w=dom.window,d=w.document;w.eval(code);
    const anchor=d.querySelector('#anchor'), trigger=d.querySelector('#trigger'),panel=d.querySelector('#panel');
    const popover=w.BetterSMSCompactPopover.attach(anchor,trigger,panel,options);
    return {dom,w,d,anchor,trigger,panel,popover};
}

test('details open on pointer hover and close on leave, without treating touch as hover',()=>{
    const p=make();assert.equal(p.panel.hidden,true);assert.equal(p.trigger.getAttribute('aria-expanded'),'false');
    p.anchor.dispatchEvent(new p.w.Event('pointerenter'));assert.equal(p.panel.hidden,false);
    p.anchor.dispatchEvent(new p.w.Event('pointerleave'));assert.equal(p.panel.hidden,true);
    const touch=new p.w.Event('pointerenter');Object.defineProperty(touch,'pointerType',{value:'touch'});
    p.anchor.dispatchEvent(touch);assert.equal(p.panel.hidden,true);
    p.popover.destroy();p.dom.window.close();
});

test('focus, links, click, Escape and outside pointer work without losing keyboard access',()=>{
    const p=make();p.trigger.focus();assert.equal(p.panel.hidden,false);
    p.panel.querySelector('a').focus();assert.equal(p.panel.hidden,false);
    p.d.activeElement.dispatchEvent(new p.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    assert.equal(p.panel.hidden,true);assert.equal(p.d.activeElement,p.trigger);assert.equal(p.trigger.getAttribute('aria-expanded'),'false');
    p.trigger.click();assert.equal(p.panel.hidden,false);assert.equal(p.trigger.getAttribute('aria-expanded'),'true');
    p.trigger.click();assert.equal(p.panel.hidden,true);
    p.trigger.click();assert.equal(p.panel.hidden,false);
    p.d.querySelector('#outside').dispatchEvent(new p.w.MouseEvent('pointerdown',{bubbles:true}));assert.equal(p.panel.hidden,true);
    p.popover.destroy();p.dom.window.close();
});

test('destroy removes all document and element listeners',()=>{
    const p=make();p.popover.destroy();p.anchor.dispatchEvent(new p.w.Event('pointerenter'));
    assert.equal(p.panel.hidden,true);p.trigger.click();assert.equal(p.panel.hidden,true);p.dom.window.close();
});

test('Escape dismisses a hover-only panel without moving unrelated keyboard focus, and re-enter reopens it',()=>{
    const p=make(),outside=p.d.querySelector('#outside');outside.focus();
    p.anchor.dispatchEvent(new p.w.Event('pointerenter'));assert.equal(p.panel.hidden,false);
    outside.dispatchEvent(new p.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    assert.equal(p.panel.hidden,true);assert.equal(p.d.activeElement,outside);
    p.anchor.dispatchEvent(new p.w.Event('pointerleave'));
    p.anchor.dispatchEvent(new p.w.Event('pointerenter'));assert.equal(p.panel.hidden,false);
    p.popover.destroy();p.dom.window.close();
});

test('touch pointer does not hover; touch click opens, toggles and dismisses on an outside pointer',()=>{
    const p=make(),touch=new p.w.Event('pointerenter');Object.defineProperty(touch,'pointerType',{value:'touch'});
    p.anchor.dispatchEvent(touch);assert.equal(p.panel.hidden,true);
    p.trigger.click();assert.equal(p.panel.hidden,false);p.trigger.click();assert.equal(p.panel.hidden,true);
    p.trigger.click();p.d.querySelector('#outside').dispatchEvent(new p.w.MouseEvent('pointerdown',{bubbles:true}));
    assert.equal(p.panel.hidden,true);p.popover.destroy();p.dom.window.close();
});


test('transient brand line closes on mouse leave even after a mouse click, but remains keyboard accessible',()=>{
    const p=make({transient:true});
    p.anchor.dispatchEvent(new p.w.Event('pointerenter'));assert.equal(p.panel.hidden,false);
    p.trigger.dispatchEvent(new p.w.MouseEvent('pointerdown',{bubbles:true,detail:1}));p.trigger.focus();
    p.trigger.dispatchEvent(new p.w.MouseEvent('click',{bubbles:true,detail:1}));
    p.anchor.dispatchEvent(new p.w.Event('pointerleave'));assert.equal(p.panel.hidden,true);
    assert.equal(p.d.activeElement,p.trigger);
    p.d.querySelector('#outside').focus();p.trigger.focus();assert.equal(p.panel.hidden,false);
    p.trigger.dispatchEvent(new p.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert.equal(p.panel.hidden,true);
    p.trigger.click();assert.equal(p.panel.hidden,false);p.popover.destroy();p.dom.window.close();
});

test('transient brand line supports touch toggle and outside dismissal independently of hover',()=>{
    const p=make({transient:true});
    function touch(type){const e=new p.w.MouseEvent(type,{bubbles:true,detail:1});Object.defineProperty(e,'pointerType',{value:'touch'});p.trigger.dispatchEvent(e);}
    touch('pointerdown');p.trigger.focus();touch('click');assert.equal(p.panel.hidden,false);
    touch('pointerdown');touch('click');assert.equal(p.panel.hidden,true);
    touch('pointerdown');touch('click');assert.equal(p.panel.hidden,false);
    p.d.querySelector('#outside').dispatchEvent(new p.w.MouseEvent('pointerdown',{bubbles:true,detail:1}));
    assert.equal(p.panel.hidden,true);p.popover.destroy();p.dom.window.close();
});

test('a reported action error can open the status panel without moving keyboard focus',()=>{
    const p=make(),outside=p.d.querySelector('#outside');outside.focus();
    p.popover.open();assert.equal(p.panel.hidden,false);assert.equal(p.d.activeElement,outside);
    assert.equal(p.trigger.getAttribute('aria-expanded'),'true');
    p.popover.close();assert.equal(p.panel.hidden,true);assert.equal(p.d.activeElement,outside);
    p.popover.destroy();p.dom.window.close();
});
