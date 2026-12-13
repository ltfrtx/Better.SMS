const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const source = fs.readFileSync(path.join(__dirname, '..', 'date-picker.js'), 'utf8');

function setup(values = {}) {
    const dom = new JSDOM(`<!doctype html><html><body>
        <label for="custom-date">指定日期</label><input id="custom-date" type="date">
        <label for="analysis-custom-date">分析日期</label><input id="analysis-custom-date" type="date">
        <label for="fetch-from-date">起始日期</label><input id="fetch-from-date" type="date">
        <label for="calendar-month">月份</label><input id="calendar-month" type="month">
        <button id="outside">Outside</button></body></html>`, { runScripts:'outside-only', pretendToBeVisual:true });
    const w = dom.window, d = w.document, RealDate = w.Date;
    w.Date = class extends RealDate {
        constructor(...args) { super(...(args.length ? args : ['2026-10-29T12:00:00'])); }
        static now() { return new RealDate('2026-10-29T12:00:00').getTime(); }
    };
    w.HTMLElement.prototype.getClientRects = function() { return this.hidden ? [] : [{ x:10, y:10, width:200, height:30 }]; };
    w.HTMLElement.prototype.getBoundingClientRect = function() {
        const popup = this.id === 'better-sms-date-picker';
        return { left:10, top:10, right:popup ? 310 : 210, bottom:popup ? 330 : 40,
            width:popup ? 300 : 200, height:popup ? 320 : 30 };
    };
    for (const [id,value] of Object.entries(values)) d.getElementById(id).value=value;
    w.eval(source); const picker = w.BetterSMSDatePicker.create();
    return { dom,w,d,picker, panel:d.getElementById('better-sms-date-picker') };
}
function key(w, element, key, options = {}) {
    element.dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles:true, cancelable:true, ...options }));
}

test('date and month validation handles leap days and documented year bounds', () => {
    const app=setup(), api=app.w.BetterSMSDatePicker;
    for (const value of ['2024-02-29','2000-02-29','9999-12-31']) assert.equal(api.validDay(value),true,value);
    for (const value of ['2025-02-29','1900-02-29','2024-04-31','0999-12-31','2026-1-01','','not-a-date']) assert.equal(api.validDay(value),false,value);
    assert.equal(api.validMonth('2999-12',2999),true); assert.equal(api.validMonth('3000-01',2999),false);
    assert.deepEqual({...api.shiftMonth(2026,12,1,2999)},{year:2027,month:1});
    assert.deepEqual({...api.shiftMonth(1000,1,-1,2999)},{year:1000,month:1});
    app.picker.destroy();app.dom.window.close();
});

test('the light glass picker retains native values and applies a date only on selection', () => {
    const app=setup({'custom-date':'2024-02-29'}), {d,w,picker,panel}=app;
    const input=d.getElementById('custom-date'), trigger=d.getElementById('custom-date-picker-trigger');
    let changed=0, typed=0;input.addEventListener('change',()=>changed++);input.addEventListener('input',()=>typed++);
    assert.equal(input.hidden,true); assert.equal(d.querySelector('label').htmlFor,trigger.id);
    assert.match(trigger.textContent,/2024年2月29日/); trigger.click();
    assert.equal(picker.isOpen(),true); assert.equal(trigger.getAttribute('aria-expanded'),'true');
    assert.equal(panel.getAttribute('role'),'dialog'); assert.ok(panel.querySelector('[data-date="2024-02-29"].is-selected'));
    assert.equal(input.value,'2024-02-29');
    panel.querySelector('[data-date="2024-03-01"]').click();
    assert.equal(input.value,'2024-03-01');assert.equal(changed,1);assert.equal(typed,1);
    assert.equal(picker.isOpen(),false);assert.equal(panel.hidden,true);assert.equal(d.activeElement,trigger);
    assert.match(trigger.getAttribute('aria-label'),/2024年3月1日/);
    trigger.click();panel.querySelector('[data-date="2024-03-01"]').click();
    assert.equal(changed,1,'selecting an unchanged value should not fire change');
    picker.destroy();assert.equal(input.hidden,false);assert.equal(d.querySelector('label').htmlFor,'custom-date');
    app.dom.window.close();
});

test('today and clear update only the target input with native input/change events', () => {
    const app=setup({'custom-date':'2024-02-29','analysis-custom-date':'2025-05-03'}), {d,picker,panel}=app;
    const one=d.getElementById('custom-date'), other=d.getElementById('analysis-custom-date');let changes=0;
    one.addEventListener('change',()=>changes++);
    d.getElementById('custom-date-picker-trigger').click();panel.querySelector('[data-action="today"]').click();
    assert.equal(one.value,'2026-10-29');assert.equal(other.value,'2025-05-03');assert.equal(changes,1);
    d.getElementById('custom-date-picker-trigger').click();panel.querySelector('[data-action="clear"]').click();
    assert.equal(one.value,'');assert.equal(changes,2);assert.match(d.getElementById('custom-date-picker-trigger').textContent,/選擇日期/);
    picker.destroy();app.dom.window.close();
});

test('year input, month grid and native month change are supported without an extra day choice', () => {
    const app=setup({'calendar-month':'2026-12'}), {d,w,picker,panel}=app;
    const input=d.getElementById('calendar-month'), trigger=d.getElementById('calendar-month-picker-trigger');
    let changes=0;input.addEventListener('change',()=>changes++);trigger.click();
    assert.equal(panel.getAttribute('aria-label'),'選擇月份');assert.equal(panel.querySelectorAll('[data-month]').length,12);
    assert.equal(panel.querySelector('[data-action="clear"]').hidden,true);
    const year=panel.querySelector('.glass-picker-year');year.value='2030';year.dispatchEvent(new w.Event('change',{bubbles:true}));
    panel.querySelector('[data-month="2"]').click();
    assert.equal(input.value,'2030-02');assert.equal(changes,1);assert.match(trigger.textContent,/2030年2月/);
    trigger.click();year.value='3000';year.dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal(year.value,'2030');
    panel.querySelector('[data-action="today"]').click();assert.equal(input.value,'2026-10');
    picker.destroy();app.dom.window.close();
});

test('day grid supports keyboard navigation, month boundaries and Escape without committing', () => {
    const app=setup({'custom-date':'2024-02-29'}), {d,w,picker,panel}=app;
    const input=d.getElementById('custom-date'), trigger=d.getElementById('custom-date-picker-trigger');
    let bubbled=0;d.addEventListener('keydown',()=>bubbled++);
    trigger.click(); assert.equal(d.activeElement.dataset.date,'2024-02-29');
    key(w,d.activeElement,'ArrowRight'); assert.equal(d.activeElement.dataset.date,'2024-03-01');
    key(w,d.activeElement,'PageUp'); assert.equal(d.activeElement.dataset.date,'2024-02-01');
    assert.equal(input.value,'2024-02-29');
    const before=bubbled;key(w,d.activeElement,'Escape');assert.equal(bubbled,before,'Escape must not also close an outer settings dialog');
    assert.equal(picker.isOpen(),false);assert.equal(input.value,'2024-02-29');assert.equal(d.activeElement,trigger);
    picker.destroy();app.dom.window.close();
});

test('date constraints, outside clicks and programmatic refresh remain safe', () => {
    const app=setup({'custom-date':'2024-02-15'}), {d,w,picker,panel}=app;
    const input=d.getElementById('custom-date'), trigger=d.getElementById('custom-date-picker-trigger');
    input.min='2024-02-10';input.max='2024-02-20';trigger.click();
    assert.equal(panel.querySelector('[data-date="2024-02-09"]').disabled,true);
    assert.equal(panel.querySelector('[data-date="2024-02-10"]').disabled,false);
    assert.equal(panel.querySelector('[data-date="2024-02-21"]').disabled,true);
    d.getElementById('outside').dispatchEvent(new w.MouseEvent('pointerdown',{bubbles:true}));
    assert.equal(picker.isOpen(),false);assert.equal(input.value,'2024-02-15');
    input.value='2024-02-20';picker.refresh(input);assert.match(trigger.textContent,/2024年2月20日/);
    picker.focus(input);assert.equal(d.activeElement,trigger);
    picker.destroy();app.dom.window.close();
});

test('a failed enhancement restores every native input and label instead of leaving a broken picker', () => {
    const dom=new JSDOM('<!doctype html><label for="custom-date">First</label><input id="custom-date" type="date"><label for="analysis-custom-date">Second</label><input id="analysis-custom-date" type="date">',{runScripts:'outside-only'});
    const w=dom.window,d=w.document;w.eval(source);
    d.querySelector('#analysis-custom-date').insertAdjacentElement=()=>{throw new Error('simulated unsupported DOM');};
    assert.throws(()=>w.BetterSMSDatePicker.create(),/simulated/);
    assert.equal(d.querySelector('#custom-date').hidden,false);
    assert.equal(d.querySelector('#analysis-custom-date').hidden,false);
    assert.equal(d.querySelector('label').htmlFor,'custom-date');
    assert.equal(d.querySelector('#custom-date-picker-trigger'),null);
    assert.equal(d.querySelector('#better-sms-date-picker'),null);
    dom.window.close();
});
