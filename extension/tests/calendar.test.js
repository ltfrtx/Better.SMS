const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const Parser = require('../calendar-parser.js');
const Filter = require('../subject-filter.js');
const fixtures = require('./fixtures/calendar-synthetic.js');
const root = path.join(__dirname, '..');
const doc = html => new JSDOM(html).window.document;
function uiWindow() {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: 'https://extension.invalid' });
    for (const name of ['subject-filter.js', 'calendar-parser.js', 'calendar-client.js', 'calendar-ui.js']) dom.window.eval(fs.readFileSync(path.join(root, name), 'utf8'));
    return dom;
}
const profile = { mathGroup: 'Gp6', x1: 'PHY', x2: 'TH', x3: 'ICT' };
const month = '2026-12';

test('validates month and date keys including leap years', () => {
    assert.equal(Parser.validMonth('2024-02'), true);
    assert.equal(Parser.daysInMonth('2024-02'), 29);
    assert.equal(Parser.validDate('2024-02-29'), true);
    for (const d of ['2025-02-29', '2024-02-30', '2026-00-01', '2026-13-01', '2026-12-00', '2026-12-1', '2026-1-01']) assert.equal(Parser.validDate(d), false, d);
    for (const x of ['0000-01', '2026-13', '2026-1', 'https://evil.test', '', null]) assert.equal(Parser.validMonth(x), false, String(x));
});

test('extracts fictional detention dates, school-day marks, holidays, summary and status legend', () => {
    const data = Parser.parseDocument(doc(fixtures.detention(month)), 'detention', month);
    assert.equal(data.days.length, 31);
    assert.equal(data.days.find(x => x.date === month + '-01').schoolDay, 'Day 1');
    assert.equal(data.days.find(x => x.date === month + '-12').closure, 'Fictional holiday');
    assert.equal(data.statedTotal, 0);
    assert.equal(data.parsedTotal, 0);
    assert.equal(data.incomplete, false);
    assert.equal(data.legend.length, 6);
    assert.deepEqual(data.legend.map(x => x.status), ['scheduled','attended','absent','postponed','cancelled','exempted']);
});

test('detention uses a conservative warning if the count or structure is not understood', () => {
    // This fabricated class is a CSS-based hypothesis, not a real sample.
    let data = Parser.parseDocument(doc(fixtures.detention(month, { statedTotal: 1, cells: { 3: '<div class="student-detention-event"><span class="status-scheduled">留堂</span><small>Fictional reason</small></div>' } })), 'detention', month);
    assert.equal(data.parsedTotal, 1);
    assert.equal(data.incomplete, false);
    assert.equal(data.days[2].events[0].status, 'scheduled');
    data = Parser.parseDocument(doc(fixtures.detention(month, { statedTotal: 1, cells: { 3: '<div class="new-unrecognized-format">Fictional event</div>' } })), 'detention', month);
    assert.equal(data.statedTotal, 1);
    assert.equal(data.parsedTotal, 0);
    assert.equal(data.incomplete, true);
    data = Parser.parseDocument(doc(fixtures.detention(month, { cells: { 3: '<span class="status-attended">Unrecognized placement</span>' } })), 'detention', month);
    assert.equal(data.incomplete, true);
    const missingSummary = fixtures.detention(month).replace('<dt>本月總數</dt>', '<dt>unknown count</dt>');
    assert.equal(Parser.parseDocument(doc(missingSummary), 'detention', month).incomplete, true);
});

test('rejects absent, incomplete, duplicate or wrong-month detention grids', () => {
    const html = fixtures.detention(month);
    assert.throws(() => Parser.parseDocument(doc('<html>Login</html>'), 'detention', month), /辨識/);
    assert.throws(() => Parser.parseDocument(doc(html), 'detention', '2026-11'), /不完整|月份不符/);
    assert.throws(() => Parser.parseDocument(doc(html.replace('datetime="2026-12-10"','datetime="2026-12-09"')), 'detention', month), /不完整/);
    assert.throws(() => Parser.parseDocument(doc(html), 'other', month), /類別/);
});

test('reads agenda once despite grid and mobile duplicates, and preserves fictional details', () => {
    const data = Parser.parseDocument(doc(fixtures.quiz(month)), 'quiz', month);
    assert.equal(data.days.length, 31);
    assert.equal(data.events.length, fixtures.quizzes.length);
    const ict = data.events.find(e => e.subject === 'ICT');
    assert.equal(ict.date, '2026-12-06');
    assert.equal(ict.title, 'Fictional ICT');
    assert.equal(ict.notes, 'Fake chapter 3');
    assert.equal(ict.category, 'Quiz · X3');
    assert.equal(ict.author, 'Added by YMT');
});

test('rejects missing quiz entries, broken references, wrong month and malformed agendas', () => {
    const html = fixtures.quiz(month);
    const brokenLink = html.replace('<a class="exam-chip is-quiz" data-exam-event="fake-event-0"', '<a class="exam-chip is-quiz" data-exam-event="does-not-exist"');
    assert.throws(() => Parser.parseDocument(doc(brokenLink), 'quiz', month), /不一致/);
    const missingRow = html.replace(/<article id="fake-event-0"[\s\S]*?<\/article>/, '');
    assert.throws(() => Parser.parseDocument(doc(missingRow), 'quiz', month), /不一致/);
    const mismatch = html.replace('value="2026-12"', 'value="2026-11"');
    assert.throws(() => Parser.parseDocument(doc(mismatch), 'quiz', month), /月份不符/);
    const malformed = html.replace('<h3>Chinese · Fictional Chinese quiz</h3>', '<h3></h3>');
    assert.throws(() => Parser.parseDocument(doc(malformed), 'quiz', month), /不完整/);
    const noEmptyMessage = fixtures.quiz(month, { events: [] }).replace('本月沒有小測', 'Something unexpected');
    assert.throws(() => Parser.parseDocument(doc(noEmptyMessage), 'quiz', month), /未能確認/);
    assert.equal(Parser.parseDocument(doc(fixtures.quiz(month, { events: [] })), 'quiz', month).events.length, 0);
});

test('quiz respects X groups, shared subjects, Math Group, M1/M2 and old TH storage', () => {
    const dom = uiWindow(), w = dom.window, decision = w.BetterSMSCalendarUI.quizDecision;
    const events = Parser.parseDocument(doc(fixtures.quiz(month)), 'quiz', month).events;
    const get = title => events.find(e => e.title === title);
    for (const title of ['Fictional Chinese quiz', 'Fictional English quiz', 'Fictional STEAM quiz']) assert.equal(decision(get(title), profile).visible, true, title);
    assert.equal(decision(get('Fictional X1 Physics'), profile).visible, true);
    assert.equal(decision(get('Fictional X3 Physics'), profile).visible, false);
    const both = {subject:'Physics',title:'Multi-group quiz',category:'Quiz · X1/X3',author:'Added by FHM'};
    assert.equal(decision(both, profile).visible, true);
    assert.equal(decision(both, {...profile, x1:'HIST', x3:'PHY'}).visible, true);
    assert.equal(decision(both, {...profile, x1:'HIST', x3:'ICT'}).visible, false);
    assert.equal(decision(get('Fictional ICT'), profile).visible, true);
    assert.equal(decision(get('Fictional Tourism'), profile).visible, true);
    assert.equal(decision(get('Fictional Tourism'), { ...profile, x2: 'CHEM' }).visible, false);
    assert.equal(decision(get('Gp1 fictional group'), profile).visible, false);
    assert.equal(decision(get('Gp1 fictional group'), { ...profile, mathGroup: 'Gp1' }).visible, true);
    assert.equal(decision(get('M2 fictional module'), profile).visible, false);
    assert.equal(decision(get('M2 fictional module'), { ...profile, mathGroup: 'Gp2' }).visible, true);
    assert.equal(decision({subject:'Other', title:'M1 fictional test', notes:'', category:'Quiz · Core'}, { ...profile, mathGroup:'Gp1' }).visible, true);
    assert.equal(decision({subject:'Other', title:'M1 fictional test', notes:'', category:'Quiz · Core'}, { ...profile, mathGroup:'Gp6' }).visible, false);
    assert.deepEqual(JSON.parse(JSON.stringify(decision(get('Fictional uncertain subject'), profile))), {visible:true,warning:''});
    assert.equal(Filter.electiveSubject('旅款'), 'TH');
    assert.equal(Filter.electiveSubject('THS'), 'TH');
    assert.equal(Filter.evaluate({subject:'旅款',teacher:'CLY'},profile).visible,true);
    dom.window.close();
});

test('does not claim that Added by is the teacher; conflicting classes stay visible with a warning', () => {
    const dom = uiWindow(), decision = dom.window.BetterSMSCalendarUI.quizDecision;
    const event = { subject:'Physics', title:'Hypothetical', category:'Quiz · X3', author:'Added by LWY', notes:'' };
    const x1 = decision(event, { ...profile, x1:'PHY', x3:'ICT' });
    const x3 = decision(event, { ...profile, x1:'HIST', x3:'PHY' });
    const neither = decision(event, { ...profile, x1:'HIST', x3:'ICT' });
    assert.equal(x1.visible, true); assert.equal(x3.visible, true); assert.equal(neither.visible, false);
    assert.match(x1.warning, /新增者.*未必是授課老師/);
    const math = decision({subject:'Mathematics', title:'Chapter Test', category:'Quiz · Core', author:'Added by SYT', notes:''}, profile);
    assert.equal(math.visible, true);
    assert.match(math.warning, /組別未能確認/);
    dom.window.close();
});

test('calendar URL and network behavior are restricted to known same-origin read-only endpoints', async () => {
    const dom = uiWindow(), w = dom.window, C = w.BetterSMSCalendarClient;
    const call = [];
    w.fetch = async (url, options) => { call.push({url, options}); return { ok:true, status:200, url, text:async () => fixtures.quiz(month) }; };
    const result = await C.fetchCalendar('quiz', month);
    assert.equal(result.events.length, fixtures.quizzes.length);
    assert.equal(call.length, 1);
    assert.equal(call[0].options.method, 'GET');
    assert.equal(call[0].options.credentials, 'include');
    assert.equal(call[0].options.cache, 'no-store');
    assert.equal(new URL(call[0].url).origin, 'https://sms.twghlkss.edu.hk');
    assert.equal(new URL(call[0].url).pathname, '/student/exam-calendar.php');
    assert.equal(new URL(call[0].url).searchParams.get('month'), month);
    assert.throws(() => C.buildUrl('https://example.invalid', month));
    assert.throws(() => C.buildUrl('quiz', '../../secret'));
    w.fetch = async () => ({ok:true,status:200,url:'https://example.invalid/student/exam-calendar.php',text:async()=>''});
    await assert.rejects(C.fetchCalendar('quiz',month), /登入|其他頁面/);
    w.fetch = async () => ({ok:true,status:200,url:'https://sms.twghlkss.edu.hk/login.php',text:async()=>''});
    await assert.rejects(C.fetchCalendar('quiz',month), /登入|其他頁面/);
    w.fetch = async url => ({ok:false,status:403,url,text:async()=>''});
    await assert.rejects(C.fetchCalendar('quiz',month), /403/);
    const clean = C.withoutResources('<script>alert(1)</script><img src="https://evil.invalid/a"><svg><image href="https://evil.invalid/b"/></svg><p>Safe text</p>');
    assert.doesNotMatch(clean, /<script|<img|<svg|evil\.invalid/);
    assert.match(clean, /Safe text/);
    dom.window.close();
});

test('month navigation and six-week calendars work across year boundaries', () => {
    const dom = uiWindow(), UI = dom.window.BetterSMSCalendarUI;
    assert.equal(UI.moveMonth('2026-12',1),'2027-01');
    assert.equal(UI.moveMonth('2026-01',-1),'2025-12');
    const dates = Array.from(UI.gridDates('2026-08'));
    assert.equal(dates.length, 42);
    assert.equal(dates[0], '2026-07-26');
    assert.equal(dates.at(-1), '2026-09-05');
    dom.window.close();
});

test('visible HTML contains a compact accessible subject icon, calendar and non-beta analysis', () => {
    const d = doc(fs.readFileSync(path.join(root,'popup.html'),'utf8'));
    assert.match(d.querySelector('#date-accordion summary').textContent, /日期及選科/);
    assert.equal(d.querySelector('#date-accordion summary').getAttribute('aria-controls'), 'quick-filter-panel');
    assert.equal(d.querySelector('#profile-x2 option[value="TH"]').textContent, 'THS (CLY)');
    for (const id of ['tab-calendar','calendar-detention','calendar-quiz','calendar-month','calendar-dialog']) assert.ok(d.getElementById(id));
    assert.ok(d.querySelector('#settings-button svg'));
    assert.doesNotMatch(d.querySelector('#analysis-section .analysis-title').textContent, /測試版|beta|β/i);
    assert.doesNotMatch(d.querySelector('#tab-analysis').textContent, /測試版|beta|β/i);
});

test('subject menu shows Group labels and all complete names with the correct teacher codes', () => {
    const d = doc(fs.readFileSync(path.join(root,'popup.html'),'utf8'));
    for (let n = 1; n <= 6; n++) {
        const option = d.querySelector(`#profile-math option[value="Gp${n}"]`);
        assert.equal(option.textContent, `Group ${n}`);
    }
    const expected = {
        x1: {PHY:'Physics (LWY)',CHEM:'Chemistry (LCO)',HIST:'History (TKY)',CHIS:'Chinese History (HKC)',JAP:'Japanese (ATH)',ECON:'Economics (TYN)'},
        x2: {BAFS:'BAFS (TPY)',BIO:'Biology (YSL)',CHEM:'Chemistry (PTW)',CHIS:'Chinese History (WCL)',TH:'THS (CLY)',VA:'Visual Arts (LNF)'},
        x3: {BIO:'Biology (NWK)',ECON:'Economics (LYK)',GEOG:'Geography (LHH)',HIST:'History (ATH)',ICT:'ICT (YMT)',PHY:'Physics (FHM)'}
    };
    for (const [group,subjects] of Object.entries(expected)) {
        assert.equal(d.querySelectorAll(`#profile-${group} option:not([value="ALL"])`).length,Object.keys(subjects).length);
        for (const [value,label] of Object.entries(subjects)) {
            const item = d.querySelector(`#profile-${group} option[value="${value}"]`);
            assert.equal(item.textContent,label);
            assert.equal(label.match(/\(([A-Z]+)\)$/)[1],Filter.ELECTIVES[group][value]);
        }
    }
    assert.equal(d.querySelector('#profile-menu .profile-help'),null);
    assert.doesNotMatch(d.querySelector('#profile-menu').textContent,/自動包含|不修讀 M1|一律顯示|無法辨識/);
});

test('calendar has no obsolete status labels and its controls remain present', () => {
    const d = doc(fs.readFileSync(path.join(root,'popup.html'),'utf8'));
    assert.match(d.querySelector('#tab-calendar').textContent,/月曆/);
    assert.equal(d.querySelector('.calendar-beta-note'), null);
    for (const section of ['#tab-calendar','#calendar-section','#tab-analysis','#analysis-section .analysis-title']) {
        assert.doesNotMatch(d.querySelector(section).textContent,/Beta|β|測試版|正在適配/i);
    }
    for (const id of ['calendar-detention','calendar-quiz','calendar-month','calendar-previous','calendar-next','calendar-refresh']) {
        assert.ok(d.getElementById(id), `missing ${id}`);
    }
    assert.doesNotMatch(fs.readFileSync(path.join(root,'tutorial.js'),'utf8'),/月曆\s*Beta|正在適配/i);
});

test('MCED and IAE quizzes remain visible independently of group, X labels and quiz creator', () => {
    const dom=uiWindow(), decide=dom.window.BetterSMSCalendarUI.quizDecision;
    for(const subject of ['MCED','IAE']) for(const mathGroup of ['ALL','Gp1','Gp2','Gp6']) {
        const result=decide({subject,title:'Gp1 M1 fictional quiz',notes:'M2',category:'Quiz · X3',author:'Added by fictional'},
            {mathGroup,x1:'HIST',x2:'BIO',x3:'ICT'});
        assert.equal(result.visible,true);assert.equal(result.warning,'');
    }
    dom.window.close();
});

test('fictional Others quiz is always shown without false timetable warning; API uncertainty remains', () => {
    const dom=uiWindow(),decision=dom.window.BetterSMSCalendarUI.quizDecision;
    for(const mathGroup of ['ALL','Gp1','Gp2','Gp3','Gp4','Gp5','Gp6']) {
        const p={mathGroup,x1:'HIST',x2:'CHEM',x3:'ICT'};
        for(const title of ['Fictional general quiz','M1: fictional quiz','M2: fictional quiz']) {
            for(const category of ['', 'Quiz · X1','Quiz · X3']) {
                const event={subject:'Others',title,category,notes:'M2',author:'fictional'};
                const normal=decision(event,p);assert.equal(normal.visible,true);assert.equal(normal.warning,'');
                const api=decision({...event,apiSource:true},p);assert.equal(api.visible,true);
                assert.match(api.warning,/尚未核實/);assert.doesNotMatch(api.warning,/未列於選科表/);
            }
        }
        assert.equal(decision({subject:'Other',title:'M1 fictional',notes:'',category:'Quiz · Core'},p).visible,['ALL','Gp1'].includes(mathGroup));
    }
    dom.window.close();
});
