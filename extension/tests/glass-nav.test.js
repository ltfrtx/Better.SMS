const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const source = fs.readFileSync(path.join(__dirname,'..','glass-nav.js'),'utf8');

function setup(initial = {}) {
    const dom = new JSDOM(`<!doctype html><html><body>
      <div id="tabs"><span id="pill"></span>
        <button class="list-tab" id="tab-homework" aria-selected="true">Homework</button>
        <button class="list-tab" id="tab-reminders" aria-selected="false">Reminders</button>
        <button class="list-tab" id="tab-analysis" aria-selected="false">Analysis</button>
        <button class="list-tab" id="tab-calendar" aria-selected="false">Calendar</button>
      </div>
      <section id="panel"><div id="blank"></div><div id="words">Fictional text</div><button id="control">Control</button>
        <div id="scroller" style="overflow-x:auto"><span id="scroll-child">More</span></div></section>
      <section id="analysis-section"></section><section id="calendar-section"></section>
      </body></html>`,{runScripts:'outside-only',pretendToBeVisual:true});
    const w=dom.window,d=w.document,bar=d.querySelector('#tabs'),panel=d.querySelector('#panel'),pill=d.querySelector('#pill');
    const s={activeTab:'homework',viewMode:'tabs',motionStyle:'glass',motionSpeed:'normal',...initial};
    let reduce=false, listener=null, nextFrame=0, clock=0;
    const frames=new Map(), choices=[];
    w.matchMedia = () => ({matches:reduce,addEventListener(type,fn){if(type==='change')listener=fn;},removeEventListener(){}});
    w.requestAnimationFrame=fn => {const id=++nextFrame;frames.set(id,fn);return id;};
    w.cancelAnimationFrame=id=>frames.delete(id);
    bar.getBoundingClientRect=()=>({left:0,right:400,top:0,bottom:40,width:400,height:40});
    panel.getBoundingClientRect=()=>({left:0,right:400,top:50,bottom:350,width:400,height:300});
    d.querySelectorAll('.list-tab').forEach((button,index) => {
        button.getBoundingClientRect=()=>({left:index*100,right:(index+1)*100,top:2,bottom:38,width:100,height:36});
    });
    const scroller=d.querySelector('#scroller');
    Object.defineProperty(scroller,'scrollWidth',{value:300}); Object.defineProperty(scroller,'clientWidth',{value:100});
    w.eval(source);
    let nav;
    nav=w.BetterSMSGlassNavigation.create({tablist:bar,indicator:pill,contentRoots:[panel,d.querySelector('#analysis-section'),d.querySelector('#calendar-section')],
        getState:()=>s, choose:(name,focus)=>{
            choices.push({name,focus}); s.activeTab=name;
            d.querySelectorAll('.list-tab').forEach(button=>button.setAttribute('aria-selected',String(button.id===`tab-${name}`)));
            nav.refresh();
        }});
    function pointer(target,type,x,y,id=1) {
        const event=new w.MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,buttons:type==='pointerup'?0:1});
        Object.defineProperties(event,{pointerId:{value:id},pointerType:{value:'mouse'},isPrimary:{value:true}});
        target.dispatchEvent(event); return event;
    }
    function touch(target,type,x,y,id=9,count=1) {
        const event=new w.Event(type,{bubbles:true,cancelable:true});
        const touch={identifier:id,clientX:x,clientY:y};
        const active=type==='touchend'||type==='touchcancel'?[]:Array.from({length:count},(_,i)=>({...touch,identifier:id+i}));
        Object.defineProperties(event,{touches:{value:active},changedTouches:{value:[touch]}});
        target.dispatchEvent(event); return event;
    }
    return {dom,w,d,bar,panel,pill,s,nav,choices,pointer,touch,
        advance(n=1){for(let i=0;i<n;i++){clock+=16;const batch=[...frames.values()];frames.clear();batch.forEach(fn=>fn(clock));}},
        setReduce(value){reduce=value;if(listener)listener({matches:value});}};
}

test('glass follows a selected tab drag and snaps once to the target while suppressing the trailing click', () => {
    const app=setup(); const {d,w,bar,pill,pointer,choices}=app;
    assert.equal(pill.dataset.ready,'true');
    const start=pill.style.transform;
    let clicked=0; d.querySelector('#tab-homework').addEventListener('click',()=>clicked++);
    pointer(d.querySelector('#tab-homework'),'pointerdown',50,20);
    pointer(w,'pointermove',250,21);
    assert.equal(bar.dataset.dragging,'true');
    app.advance(8);
    assert.notEqual(pill.style.transform,start);
    assert.match(pill.style.transform,/scale\(1\./);
    pointer(w,'pointerup',250,21);
    assert.deepEqual(choices,[{name:'analysis',focus:true}]);
    assert.equal(bar.dataset.dragging,undefined);
    d.querySelector('#tab-homework').dispatchEvent(new w.MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
    assert.equal(clicked,0);
    app.advance(120);
    assert.match(pill.style.transform,/200\.00px/);
    app.nav.destroy(); app.dom.window.close();
});

test('ordinary clicks, vertical movements and canceled drags do not change selection', () => {
    const app=setup(); const {d,w,pointer,choices}=app;
    let clicked=0; d.querySelector('#tab-homework').addEventListener('click',()=>clicked++);
    pointer(d.querySelector('#tab-homework'),'pointerdown',50,20); pointer(w,'pointerup',50,20);
    d.querySelector('#tab-homework').dispatchEvent(new w.MouseEvent('click',{bubbles:true,detail:1}));
    assert.equal(clicked,1);
    pointer(d.querySelector('#tab-homework'),'pointerdown',50,20); pointer(w,'pointermove',52,55); pointer(w,'pointerup',52,55);
    assert.equal(choices.length,0);
    pointer(d.querySelector('#tab-homework'),'pointerdown',50,20); pointer(w,'pointermove',155,20); pointer(w,'pointercancel',155,20);
    assert.equal(choices.length,0);
    app.nav.destroy(); app.dom.window.close();
});

test('content supports mouse and touch swipes, respects threshold and skips hidden stacked tabs', () => {
    const app=setup(); const {d,w,pointer,touch,choices,s}=app;
    const blank=d.querySelector('#blank');
    pointer(blank,'pointerdown',300,100); pointer(w,'pointermove',190,102); pointer(w,'pointerup',190,102);
    assert.deepEqual(choices.at(-1),{name:'reminders',focus:true});
    s.activeTab='homework'; d.querySelector('#tab-homework').setAttribute('aria-selected','true');
    d.querySelector('#tab-reminders').setAttribute('aria-selected','false'); d.querySelector('#tab-reminders').hidden=true;
    s.viewMode='stacked'; app.nav.refresh({immediate:true});
    touch(blank,'touchstart',300,100); const moving=touch(blank,'touchmove',180,102); touch(blank,'touchend',180,102);
    assert.equal(moving.defaultPrevented,true);
    assert.deepEqual(choices.at(-1),{name:'analysis',focus:true});
    const count=choices.length;
    touch(blank,'touchstart',200,100); touch(blank,'touchmove',230,101); touch(blank,'touchend',230,101);
    assert.equal(choices.length,count);
    app.nav.destroy(); app.dom.window.close();
});

test('vertical scrolling, controls, text selection, nested horizontal scrollers and multitouch remain undisturbed', () => {
    const app=setup(); const {d,w,pointer,touch,choices}=app;
    const blank=d.querySelector('#blank'),button=d.querySelector('#control');
    touch(blank,'touchstart',200,100); const vertical=touch(blank,'touchmove',202,190); touch(blank,'touchend',202,190);
    assert.equal(vertical.defaultPrevented,false);
    let clicked=0; button.addEventListener('click',()=>clicked++);
    pointer(button,'pointerdown',200,100); pointer(w,'pointermove',80,100); pointer(w,'pointerup',80,100);
    button.dispatchEvent(new w.MouseEvent('click',{bubbles:true,detail:1})); assert.equal(clicked,1);
    pointer(d.querySelector('#scroll-child'),'pointerdown',200,100); pointer(w,'pointermove',80,100); pointer(w,'pointerup',80,100);
    pointer(d.querySelector('#words'),'pointerdown',200,100);
    w.getSelection=()=>({isCollapsed:false,toString(){return 'Fictional';}});
    pointer(w,'pointermove',80,100); pointer(w,'pointerup',80,100);
    touch(blank,'touchstart',200,100,9,2); touch(blank,'touchmove',70,100,9,2); touch(blank,'touchend',70,100);
    assert.equal(choices.length,0);
    app.nav.destroy(); app.dom.window.close();
});

test('horizontal trackpad gestures switch once and do not hijack a nested horizontal scroller', () => {
    const app=setup(); const {d,w,choices}=app;
    d.querySelector('#scroll-child').dispatchEvent(new w.WheelEvent('wheel',{bubbles:true,cancelable:true,deltaX:90}));
    assert.equal(choices.length,0);
    const event=new w.WheelEvent('wheel',{bubbles:true,cancelable:true,deltaX:70,deltaY:1});
    d.querySelector('#blank').dispatchEvent(event);
    assert.equal(event.defaultPrevented,true);
    assert.deepEqual(choices,[{name:'reminders',focus:true}]);
    d.querySelector('#blank').dispatchEvent(new w.WheelEvent('wheel',{bubbles:true,cancelable:true,deltaX:100}));
    assert.equal(choices.length,1);
    app.nav.destroy(); app.dom.window.close();
});

test('reduced motion removes spring deformation while gestures still work, and off has no glass layer', () => {
    const app=setup(); const {d,w,pointer,pill,s,choices}=app;
    app.setReduce(true);
    pointer(d.querySelector('#tab-homework'),'pointerdown',50,20); pointer(w,'pointermove',150,20);
    assert.match(pill.style.transform,/scale\(1\.0000, 1\.0000\)/);
    pointer(w,'pointerup',150,20);
    assert.equal(choices.at(-1).name,'reminders');
    s.motionStyle='off'; app.nav.refresh(); assert.equal(pill.dataset.ready,undefined);
    app.nav.destroy(); app.dom.window.close();
});


test('capsule measurements use the unscaled button size while a press animation is active', () => {
    const app=setup();
    const button=app.d.querySelector('#tab-homework');
    button.style.width='100px';button.style.height='36px';
    button.getBoundingClientRect=()=>({left:1.5,right:98.5,top:2.54,bottom:37.46,width:97,height:34.92});
    app.nav.refresh({immediate:true});
    assert.equal(parseFloat(app.pill.style.width),100);
    assert.equal(parseFloat(app.pill.style.height),36);
    assert.match(app.pill.style.transform,/translate3d\(0\.00px, 2\.00px/);
    app.nav.destroy();app.dom.window.close();
});

test('mouse starts on selectable text leave the drag to native text selection', () => {
    const app=setup();const {d,w,pointer,choices}=app;
    const text=d.querySelector('#words'),node=text.firstChild;
    d.caretPositionFromPoint=()=>({offsetNode:node,offset:0});
    const realCreateRange=d.createRange.bind(d);
    d.createRange=()=>{const range=realCreateRange();range.getClientRects=()=>[{left:20,right:200,top:80,bottom:110}];return range;};
    pointer(text,'pointerdown',40,95);pointer(w,'pointermove',170,95);pointer(w,'pointerup',170,95);
    assert.equal(choices.length,0);assert.equal(app.panel.dataset.swiping,undefined);
    app.nav.destroy();app.dom.window.close();
});

test('low performance keeps glass static during drags but gestures still switch tabs', () => {
    const app=setup();const {d,w,pointer,pill,choices}=app;
    d.documentElement.dataset.lowPerformance='true';app.nav.refresh({immediate:true});
    const initial=pill.style.transform;
    pointer(d.querySelector('#tab-homework'),'pointerdown',50,20);
    pointer(w,'pointermove',150,20);app.advance(12);
    assert.equal(pill.style.transform,initial,'indicator must not follow pointer frame by frame');
    pointer(w,'pointerup',150,20);
    assert.equal(choices.at(-1).name,'reminders');
    assert.match(pill.style.transform,/100\.00px/);
    app.nav.destroy();app.dom.window.close();
});
