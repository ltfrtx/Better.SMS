const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const root = path.join(__dirname, '..');

function setup(style='slide', speed='normal') {
    const dom = new JSDOM(`<!doctype html><html data-motion-style="${style}" data-motion-speed="${speed}"><body>
        <details id="date-accordion"><summary>日期篩選</summary><div class="date-content" style="padding:10px;border-top:1px solid"><button>Sample</button></div></details>
        <details id="profile-accordion"><summary>選科設定</summary><div>Existing menu</div></details>
        <div id="target">Sample</div></body></html>`, { runScripts:'outside-only', pretendToBeVisual:true });
    const w=dom.window,d=w.document,calls=[];let reduce=false, listener;
    w.matchMedia=()=>({matches:reduce,addEventListener(type,fn){if(type==='change')listener=fn;}});
    Object.defineProperty(w.HTMLElement.prototype,'scrollHeight',{configurable:true,get(){return 120;}});
    w.HTMLElement.prototype.getBoundingClientRect=function(){return {height:120,left:0,top:0,right:100,bottom:120,width:100};};
    const byElement=new WeakMap();
    w.Element.prototype.getAnimations=function(){return (byElement.get(this)||[]).filter(a=>!a.canceled);};
    w.Element.prototype.animate=function(frames,timing){
        const handlers={};
        const animation={id:'',canceled:false, addEventListener(type,fn){(handlers[type]||=[]).push(fn);},
            cancel(){if(this.canceled)return;this.canceled=true;(handlers.cancel||[]).forEach(fn=>fn());},
            finish(){(handlers.finish||[]).forEach(fn=>fn());}};
        const list=byElement.get(this)||[];list.push(animation);byElement.set(this,list);
        calls.push({element:this,frames,timing,animation});return animation;
    };
    for(const name of ['motion.js','global-motion.js'])w.eval(fs.readFileSync(path.join(root,name),'utf8'));
    const global=w.BetterSMSGlobalMotion.create();
    return {dom,w,d,global,calls,setReduce(value,notify=false){reduce=value;if(notify&&listener)listener({matches:value});}};
}

test('global UI motion follows speed and off independently of the tab transition style', () => {
    const app=setup(),{w,d,calls}=app,target=d.querySelector('#target');
    for(const style of ['slide','glass','fade']) for(const [speed,duration] of [['slow',520],['normal',320],['fast',180]]) {
        d.documentElement.dataset.motionStyle=style;d.documentElement.dataset.motionSpeed=speed;
        const result=w.BetterSMSMotion.playUI(target,{id:'sample'});
        assert.equal(result.played,true);assert.equal(calls.at(-1).timing.duration,duration);
        assert.equal(calls.at(-1).animation.id,'better-sms-ui-sample');
    }
    d.documentElement.dataset.motionStyle='off';assert.equal(w.BetterSMSMotion.playUI(target,{id:'sample'}).reason,'off');
    app.global.destroy();app.dom.window.close();
});

test('disclosure animates open and closed, remains interactive only when appropriate', () => {
    const app=setup('slide','slow'),{d,calls}=app, details=d.querySelector('#date-accordion'),summary=details.querySelector('summary'),panel=details.querySelector('.date-content');
    summary.click();assert.equal(details.open,true);assert.equal(summary.getAttribute('aria-expanded'),'true');
    assert.equal(calls.at(-1).timing.duration,520);assert.equal(calls.at(-1).animation.id,'better-sms-ui-disclosure');
    calls.at(-1).animation.finish();assert.equal(details.open,true);assert.equal(panel.hasAttribute('inert'),false);
    summary.click();assert.equal(details.dataset.uiOpen,'false');assert.equal(summary.getAttribute('aria-expanded'),'false');
    assert.equal(details.open,true);assert.equal(panel.hasAttribute('inert'),true);
    calls.at(-1).animation.finish();assert.equal(details.open,false);assert.equal(panel.hasAttribute('inert'),false);
    app.global.destroy();app.dom.window.close();
});

test('rapid reversals and preference changes settle without trapping a disclosure', () => {
    const app=setup(),{w,d,calls}=app,details=d.querySelector('#date-accordion'),summary=details.querySelector('summary');
    summary.click();const first=calls.at(-1).animation;
    summary.click();assert.equal(first.canceled,true);assert.equal(details.dataset.uiOpen,'false');
    const second=calls.at(-1).animation;summary.click();assert.equal(second.canceled,true);assert.equal(details.dataset.uiOpen,'true');
    calls.at(-1).animation.finish();assert.equal(details.open,true);
    summary.click();assert.equal(details.dataset.uiOpen,'false');
    d.documentElement.dataset.motionStyle='off';app.global.settle();assert.equal(details.open,false);
    const count=calls.length;summary.click();assert.equal(details.open,true);assert.equal(calls.length,count);
    app.setReduce(true);d.documentElement.dataset.motionStyle='slide';summary.click();assert.equal(details.open,false);assert.equal(calls.length,count);
    app.global.destroy();app.dom.window.close();
});

test('the existing subject menu is not intercepted by the generic disclosure controller', () => {
    const app=setup(),{d,calls}=app,summary=d.querySelector('#profile-accordion summary');
    summary.click();assert.equal(calls.length,0);assert.equal(d.querySelector('#profile-accordion').open,true);
    app.global.destroy();app.dom.window.close();
});

test('enabling reduced motion cancels new owned UI animations, not unrelated animations', () => {
    const app=setup(),{w,d}=app;
    const ui=w.BetterSMSMotion.playUI(d.querySelector('#target'),{id:'example'}).animation;
    const unrelated={id:'other',canceled:false,cancel(){this.canceled=true;}};
    d.getAnimations=()=>[ui,unrelated];app.setReduce(true,true);
    assert.equal(ui.canceled,true);assert.equal(unrelated.canceled,false);
    app.global.destroy();app.dom.window.close();
});

test('turning motion off cancels new glass feedback but not the old button feedback', () => {
    const app=setup(),{w,d}=app;
    const newer=d.createElement('button');newer.className='glass-subject-trigger';d.body.append(newer);
    const older=d.createElement('button');d.body.append(older);
    const make=(id,target)=>({id,effect:{target},canceled:false,cancel(){this.canceled=true;}});
    const one=make('better-sms-ui-subject-picker',newer),two=make('better-sms-click',newer),three=make('better-sms-click',older);
    d.getAnimations=()=>[one,two,three];w.BetterSMSMotion.cancelUIAnimations();
    assert.equal(one.canceled,true);assert.equal(two.canceled,true);assert.equal(three.canceled,false);
    app.global.destroy();app.dom.window.close();
});
