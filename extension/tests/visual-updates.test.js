const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'popup.html'), 'utf8');

function document() { return new JSDOM(html).window.document; }

test('settings keeps a short useful loading hint without the removed paragraphs', () => {
    const doc = document(), settings = doc.querySelector('#settings-panel');
    assert.ok([...settings.querySelectorAll('.settings-help')].some(node => /較早日期/.test(node.textContent)));
    assert.match(settings.textContent, /非加密密碼庫/);
    for (const removed of ['SMS 只返回這天及之後的資料', '資料及設定儲存在此瀏覽器', '請勿與他人共用']) {
        assert.equal(settings.textContent.includes(removed), false);
    }
    assert.ok(settings.querySelector('#fetch-from-date'));
    assert.ok(settings.querySelector('#tutorial-replay'));
});

test('time-analysis title has a decorative inline icon with an accessible label', () => {
    const doc = document(), title = doc.querySelector('.analysis-title');
    assert.match(title.textContent, /功課時間分析/);
    assert.equal(title.querySelector('.analysis-title-icon').getAttribute('aria-hidden'), 'true');
    assert.ok(title.querySelector('.analysis-title-icon svg circle'));
    assert.notEqual(title.textContent.includes('◉'), true);
});

test('removed calendar explanation stays absent but controls remain intact', () => {
    const doc = document(), section = doc.querySelector('#calendar-section');
    assert.equal(section.querySelector('.calendar-help'), null);
    assert.equal(section.textContent.includes('以所選月份顯示'), false);
    for (const id of ['calendar-detention','calendar-quiz','calendar-month','calendar-previous','calendar-next','calendar-refresh']) {
        assert.ok(section.querySelector(`#${id}`), `missing ${id}`);
    }
});

test('buttons keep feedback but expanding date summaries never shrink on press', () => {
    assert.match(html, /prefers-reduced-motion:\s*no-preference/);
    assert.match(html, /prefers-reduced-motion:\s*reduce/);
    assert.match(html, /button:not\(:disabled\):active\s*\{\s*transform:scale\(\.97\)/);
    assert.match(html, /\.date-summary:active,\s*\.profile-summary:active\s*\{\s*background:/);
    assert.doesNotMatch(html, /\.date-summary:active[^{}]*\{[^}]*transform\s*:/);
    assert.doesNotMatch(html, /@keyframes\s+better-sms-panel-in/);
});

test('analysis scope caption is absent for loaded, empty and unavailable data', () => {
    const dom = new JSDOM('<div id="analysis"></div>', { runScripts: 'outside-only' });
    const {window:w}=dom;
    for (const file of ['date-utils.js','analysis-utils.js','analysis-ui.js']) w.eval(fs.readFileSync(path.join(root,file),'utf8'));
    const target=w.document.getElementById('analysis');
    for (const options of [
        {dataAvailable:false, filterLabel:'下個上學天'},
        {dataAvailable:true, filterLabel:'下個上學天'},
    ]) {
        w.BetterSMSAnalysisUI.render(target, [{subject:'Example',time:'10 分鐘',content:'Synthetic'}], options);
        assert.equal(target.querySelector('.analysis-scope'),null);
        assert.equal(target.textContent.includes('只計未完成功課，不含提醒'),false);
    }
    dom.window.close();
});


test('click feedback works for buttons, leaves summaries unscaled, and respects reduced motion', () => {
    const dom = new JSDOM('<button id="control"><span>按</span></button><button id="disabled" disabled>不可用</button><details><summary id="summary">開啟</summary></details>', {runScripts:'outside-only'});
    const {window:w}=dom, observed=[]; let reduce=false;
    w.matchMedia = () => ({matches:reduce});
    w.Element.prototype.getAnimations = () => [];
    w.Element.prototype.animate = function(frames, settings) {
        observed.push({id:this.id,frames,settings}); return {id:''};
    };
    w.eval(fs.readFileSync(path.join(root,'ui-feedback.js'),'utf8'));
    w.document.querySelector('#control span').click();
    w.document.querySelector('#summary').click();
    w.document.querySelector('#disabled').click();
    assert.deepEqual(observed.map(e=>e.id),['control']);
    assert.equal(observed[0].settings.duration,200);
    reduce=true;w.document.querySelector('#control').click();
    assert.equal(observed.length,1);
    dom.window.close();
});

test('existing button feedback follows the shared speed and still respects reduced motion', () => {
    const dom = new JSDOM('<button id="b">Sample</button>', {runScripts:'outside-only'}),w=dom.window,observed=[];
    let reduce=false;w.matchMedia=()=>({matches:reduce});w.Element.prototype.getAnimations=()=>[];
    w.Element.prototype.animate=function(_frames,settings){observed.push(settings.duration);return {id:''};};
    w.eval(fs.readFileSync(path.join(root,'ui-feedback.js'),'utf8'));
    for(const speed of ['slow','normal','fast']) {w.document.documentElement.dataset.motionSpeed=speed;w.document.querySelector('#b').click();}
    assert.deepEqual(observed,[320,200,120]);
    // Existing click feedback remains when the page-transition setting is off.
    w.document.documentElement.dataset.motionStyle='off';w.document.querySelector('#b').click();assert.equal(observed.at(-1),120);
    reduce=true;w.document.querySelector('#b').click();assert.equal(observed.length,4);
    dom.window.close();
});

test('off disables new glass-control feedback while retaining the original button feedback', () => {
    const dom=new JSDOM('<button id="legacy">Existing</button><button class="glass-subject-trigger">Subject</button><button class="glass-subject-option">Option</button><button class="glass-date-trigger">Date</button><div id="better-sms-date-picker"><button>Day</button></div>',{runScripts:'outside-only'});
    const w=dom.window,observed=[];w.matchMedia=()=>({matches:false});w.Element.prototype.getAnimations=()=>[];
    w.Element.prototype.animate=function(){observed.push(this.id||this.className||'picker-day');return {id:''};};
    w.eval(fs.readFileSync(path.join(root,'ui-feedback.js'),'utf8'));w.document.documentElement.dataset.motionStyle='off';
    w.document.querySelectorAll('button').forEach(button=>button.click());
    assert.deepEqual(observed,['legacy']);
    dom.window.close();
});
