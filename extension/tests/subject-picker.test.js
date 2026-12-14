const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'subject-picker.js'), 'utf8');

function markup() {
    const rows = [
        ['profile-math','分組'], ['profile-x1','欄位一'], ['profile-x2','欄位二'], ['profile-x3','欄位三'], ['motion-style','分頁效果'], ['sync-preference','優先來源']
    ];
    return `<!doctype html><html><body>${rows.map(([id,label]) => `<div class="profile-field"><label for="${id}">${label}</label><select id="${id}">
        <option value="all">全部</option><option value="fiction-a">虛構選項甲</option><option value="skip" disabled>不可選</option>
        <option value="fiction-b">虛構選項乙</option><option value="fiction-c">Other fictional choice</option>
    </select></div>`).join('')}<button id="outside">外部</button></body></html>`;
}
function setup(withMotion = false) {
    const dom = new JSDOM(markup(), { runScripts:'outside-only', pretendToBeVisual:true });
    const w = dom.window, d = w.document, calls = []; let reduce = false;
    w.matchMedia = () => ({ matches:reduce, addEventListener() {} });
    w.HTMLElement.prototype.getClientRects = function() { return this.hidden ? [] : [{x:10,y:20,width:160,height:36}]; };
    w.HTMLElement.prototype.getBoundingClientRect = function() {
        return this.id === 'better-sms-subject-picker' || this.id === 'better-sms-subject-options'
            ? {left:10,top:50,right:270,bottom:270,width:260,height:220}
            : {left:10,top:20,right:170,bottom:56,width:160,height:36};
    };
    if (withMotion) {
        const stored = new WeakMap();
        w.Element.prototype.getAnimations = function() { return (stored.get(this) || []).filter(a => !a.canceled); };
        w.Element.prototype.animate = function(frames,timing) {
            const handlers = {};
            const animation = {id:'',canceled:false, addEventListener(type,fn){(handlers[type] ||= []).push(fn);},
                cancel(){if(this.canceled)return;this.canceled=true;(handlers.cancel||[]).forEach(fn=>fn());},
                finish(){(handlers.finish||[]).forEach(fn=>fn());}};
            const list=stored.get(this)||[];list.push(animation);stored.set(this,list);calls.push({animation,frames,timing});return animation;
        };
        w.eval(fs.readFileSync(path.join(root,'motion.js'),'utf8'));
    }
    w.eval(source);
    return {dom,w,d,calls,setReduce(value){reduce=value;},picker:w.BetterSMSSubjectPicker.create()};
}
function key(w,target,name,extra={}) {
    target.dispatchEvent(new w.KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true,...extra}));
}

test('enhancement preserves all native option values and restores fields and labels on destroy', () => {
    const app=setup(),{d,picker}=app, ids=['profile-math','profile-x1','profile-x2','profile-x3','motion-style','sync-preference'];
    for(const id of ids) {
        const select=d.getElementById(id),trigger=d.getElementById(`${id}-glass-trigger`);
        assert.equal(select.hidden,true);assert.equal(trigger.getAttribute('role'),'combobox');
        assert.equal(trigger.getAttribute('aria-haspopup'),'listbox');assert.equal(trigger.getAttribute('aria-expanded'),'false');
        assert.equal(d.querySelector(`label[for="${trigger.id}"]`) !== null,true);
        assert.deepEqual([...select.options].map(o=>o.value),['all','fiction-a','skip','fiction-b','fiction-c']);
    }
    assert.equal(d.querySelector('#better-sms-subject-options').getAttribute('role'),'listbox');
    picker.destroy();
    for(const id of ids) {
        assert.equal(d.getElementById(id).hidden,false);
        assert.ok(d.querySelector(`label[for="${id}"]`));assert.equal(d.getElementById(`${id}-glass-trigger`),null);
    }
    assert.equal(d.getElementById('better-sms-subject-picker'),null);app.dom.window.close();
});

test('scrolling a short subject list never clears its max-height while repositioning', () => {
    const app=setup(),{d,w,picker}=app;
    d.querySelector('#profile-x1-glass-trigger').click();
    const panel=d.querySelector('#better-sms-subject-picker'),list=d.querySelector('#better-sms-subject-options');
    let proto=panel.style,descriptor;
    while(proto && !(descriptor=Object.getOwnPropertyDescriptor(proto,'maxHeight'))) proto=Object.getPrototypeOf(proto);
    assert.ok(descriptor && descriptor.get && descriptor.set);
    const writes=[];
    Object.defineProperty(panel.style,'maxHeight',{
        configurable:true,
        get(){return descriptor.get.call(this);},
        set(value){writes.push(value);if(value==='')list.scrollTop=0;descriptor.set.call(this,value);}
    });
    list.scrollTop=42;list.dispatchEvent(new w.Event('scroll'));
    assert.equal(writes.includes(''),false);
    assert.equal(list.scrollTop,42);
    picker.destroy();app.dom.window.close();
});

test('pointer selection dispatches native events once and leaves other fields untouched', () => {
    const app=setup(),{d,picker}=app,select=d.querySelector('#profile-x2'),other=d.querySelector('#profile-x1');
    const trigger=d.querySelector('#profile-x2-glass-trigger');let input=0,change=0;
    select.addEventListener('input',()=>input++);select.addEventListener('change',()=>change++);
    trigger.click();assert.equal(picker.isOpen(),true);assert.equal(trigger.getAttribute('aria-expanded'),'true');
    const list=d.querySelector('#better-sms-subject-options');assert.equal(list.querySelectorAll('[role="option"]').length,5);
    assert.equal(list.querySelector('[data-index="2"]').disabled,true);
    assert.equal(list.querySelector('[data-index="0"]').getAttribute('aria-selected'),'true');
    list.querySelector('[data-index="3"]').click();
    assert.equal(select.value,'fiction-b');assert.equal(other.value,'all');assert.equal(input,1);assert.equal(change,1);
    assert.equal(picker.isOpen(),false);assert.equal(d.activeElement,trigger);assert.match(trigger.textContent,/虛構選項乙/);
    trigger.click();list.querySelector('[data-index="3"]').click();assert.equal(input,1);assert.equal(change,1);
    picker.destroy();app.dom.window.close();
});

test('keyboard navigation skips disabled options, supports typeahead, and Escape does not commit', () => {
    const app=setup(),{d,w,picker}=app,trigger=d.querySelector('#profile-x1-glass-trigger'),select=d.querySelector('#profile-x1');
    trigger.focus();key(w,trigger,'ArrowDown');assert.equal(picker.isOpen(),true);
    assert.equal(trigger.getAttribute('aria-activedescendant'),'better-sms-subject-option-0');
    key(w,trigger,'ArrowDown');assert.equal(trigger.getAttribute('aria-activedescendant'),'better-sms-subject-option-1');
    key(w,trigger,'ArrowDown');assert.equal(trigger.getAttribute('aria-activedescendant'),'better-sms-subject-option-3');
    assert.equal(select.value,'all');key(w,trigger,'Enter');assert.equal(select.value,'fiction-b');
    trigger.click();key(w,trigger,'Home');assert.equal(trigger.getAttribute('aria-activedescendant'),'better-sms-subject-option-0');
    key(w,trigger,'o');key(w,trigger,'t');assert.equal(trigger.getAttribute('aria-activedescendant'),'better-sms-subject-option-4');
    let outer=0;d.addEventListener('keydown',()=>outer++);const before=outer;key(w,trigger,'Escape');
    assert.equal(outer,before);assert.equal(select.value,'fiction-b');assert.equal(picker.isOpen(),false);assert.equal(d.activeElement,trigger);
    picker.destroy();app.dom.window.close();
});

test('outside, Tab and switching controls close without changing a choice', () => {
    const app=setup(),{d,w,picker}=app,one=d.querySelector('#profile-x1-glass-trigger'),two=d.querySelector('#profile-x2-glass-trigger');
    one.click();key(w,one,'ArrowDown');key(w,one,'Tab');assert.equal(picker.isOpen(),false);
    assert.equal(d.querySelector('#profile-x1').value,'all');
    one.click();two.click();assert.equal(one.getAttribute('aria-expanded'),'false');assert.equal(two.getAttribute('aria-expanded'),'true');
    d.querySelector('#outside').dispatchEvent(new w.MouseEvent('pointerdown',{bubbles:true}));
    assert.equal(picker.isOpen(),false);assert.equal(d.querySelector('#profile-x2').value,'all');
    picker.destroy();app.dom.window.close();
});

test('refresh follows programmatic values and disabled status without changing stored choices', () => {
    const app=setup(),{d,w,picker}=app,select=d.querySelector('#profile-x3'),trigger=d.querySelector('#profile-x3-glass-trigger');
    select.value='fiction-c';picker.refresh(select);assert.match(trigger.textContent,/Other fictional choice/);
    select.value='fiction-a';select.dispatchEvent(new w.Event('change',{bubbles:true}));assert.match(trigger.textContent,/虛構選項甲/);
    select.disabled=true;picker.refreshAll();assert.equal(trigger.disabled,true);trigger.click();assert.equal(picker.isOpen(),false);
    select.disabled=false;picker.refreshAll();assert.equal(trigger.disabled,false);
    picker.destroy();app.dom.window.close();
});

test('speed, off and reduced-motion use the shared animation preference', () => {
    const app=setup(true),{d,picker,calls}=app,trigger=d.querySelector('#profile-x1-glass-trigger'),panel=d.querySelector('#better-sms-subject-picker');
    d.documentElement.dataset.motionStyle='slide';d.documentElement.dataset.motionSpeed='slow';
    trigger.click();assert.equal(calls.at(-1).timing.duration,406);assert.equal(calls.at(-1).animation.id,'better-sms-ui-subject-picker');
    picker.close();const closing=calls.at(-1).animation;assert.equal(panel.hidden,false);
    trigger.click();assert.equal(closing.canceled,true);assert.equal(picker.isOpen(),true);assert.equal(panel.hidden,false);
    d.documentElement.dataset.motionStyle='off';picker.close();assert.equal(panel.hidden,true);
    const count=calls.length;trigger.click();assert.equal(calls.length,count);picker.close();assert.equal(panel.hidden,true);
    d.documentElement.dataset.motionStyle='glass';app.setReduce(true);trigger.click();assert.equal(calls.length,count);picker.close();assert.equal(panel.hidden,true);
    picker.destroy();app.dom.window.close();
});

test('a partial enhancement failure restores every native select and label', () => {
    const dom=new JSDOM(markup(),{runScripts:'outside-only'}),w=dom.window,d=w.document;w.eval(source);
    d.querySelector('#profile-x1').insertAdjacentElement=()=>{throw new Error('simulated unavailable enhancement');};
    assert.throws(()=>w.BetterSMSSubjectPicker.create(),/simulated/);
    for(const id of ['profile-math','profile-x1','profile-x2','profile-x3','motion-style','sync-preference']) {
        assert.equal(d.getElementById(id).hidden,false);assert.ok(d.querySelector(`label[for="${id}"]`));
        assert.equal(d.getElementById(`${id}-glass-trigger`),null);
    }
    assert.equal(d.getElementById('better-sms-subject-picker'),null);dom.window.close();
});

test('subject-list animation follows slow, normal and fast shared speed settings', () => {
    const app=setup(true),{d,picker,calls}=app,trigger=d.querySelector('#profile-x1-glass-trigger');
    d.documentElement.dataset.motionStyle='glass';
    for(const [speed,duration] of [['slow',406],['normal',250],['fast',140]]) {
        d.documentElement.dataset.motionSpeed=speed;trigger.click();
        assert.equal(calls.at(-1).timing.duration,duration);
        picker.close(false,true);
    }
    picker.destroy();app.dom.window.close();
});
