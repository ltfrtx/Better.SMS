const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { parseDocument } = require('../sms-document.js');
const calendarParser = require('../calendar-parser.js');
const calendarFixtures = require('./fixtures/calendar-synthetic.js');

const root = path.join(__dirname, '..');
const popupHTML = fs.readFileSync(path.join(root, 'popup.html'), 'utf8');
const fixture = fs.readFileSync(path.join(__dirname, 'fixtures/sms-synthetic.html'), 'utf8');
const scripts = ['date-utils.js', 'homework-parser.js', 'sms-document.js', 'sms-client.js', 'subject-filter.js', 'analysis-utils.js', 'analysis-ui.js', 'calendar-parser.js', 'calendar-client.js', 'compact-popover.js', 'calendar-ui.js', 'motion.js', 'glass-nav.js', 'date-picker.js', 'subject-picker.js', 'global-motion.js', 'api-client.js', 'completion-bridge.js', 'token-vault.js', 'sync-service.js', 'popup.js'];
const clone = value => JSON.parse(JSON.stringify(value));
const sampleProfile = { x1: 'PHY', x2: 'CHEM', x3: 'ICT', mathGroup: 'Gp6', modules: 'NONE', dateFilter: 'ALL' };

function fixtureFor(date, html = fixture) { return html.replace('value="2026-10-29"', `value="${date}"`); }
function snapshot(date) {
    const dom = new JSDOM(fixtureFor(date));
    const result = parseDocument(dom.window.document, date);
    dom.window.close();
    return result;
}
function makePopup(options = {}) {
    const errors = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', e => errors.push(e));
    const dom = new JSDOM(popupHTML, { url: 'https://extension.test/popup.html', runScripts: 'outside-only', virtualConsole });
    const { window } = dom;
    // The default is now Glass; JSDOM has no canvas. Real Chromium tests cover
    // the actual displacement lens, while this exercises the safe fallback.
    window.HTMLCanvasElement.prototype.getContext = () => null;
    if (options.pickerLayout) {
        window.HTMLElement.prototype.getClientRects = function() { return this.hidden ? [] : [{left:10,top:10,width:200,height:30}]; };
        window.HTMLElement.prototype.getBoundingClientRect = function() {
            const popup = this.id === 'better-sms-date-picker';
            return {left:10,top:10,right:popup ? 310 : 210,bottom:popup ? 330 : 40,width:popup ? 300 : 200,height:popup ? 320 : 30};
        };
    }
    if (options.now) {
        const OriginalDate = window.Date;
        window.__fakeNow = new OriginalDate(options.now).getTime();
        window.Date = class FrozenDate extends OriginalDate {
            constructor(...args) { super(...(args.length ? args : [window.__fakeNow])); }
            static now() { return window.__fakeNow; }
        };
    }
    const intervals = [];
    if (options.captureIntervals) {
        window.setInterval = (fn, milliseconds) => { intervals.push({ fn, milliseconds }); return intervals.length; };
        window.clearInterval = () => {};
    }
    // Historical popup tests exercise an already configured installation.
    // Dedicated 1.20 tests cover the new unconfigured first-run gate.
    const store = { betterSmsSyncPreference119:'html', betterSmsTutorialV1:'done', ...clone(options.store || {}) };
    const changeListeners = [];
    const requests = [];
    const tabMessages = [];
    window.chrome = {
        runtime: { lastError: null },
        storage: {
            local: {
                get(keys, callback) {
                    const value = {};
                    keys.forEach(key => { if (Object.hasOwn(store, key)) value[key] = clone(store[key]); });
                    queueMicrotask(() => callback(value));
                },
                set(values, callback) {
                    const changes = {};
                    for (const [key, value] of Object.entries(values)) {
                        changes[key] = { oldValue: store[key], newValue: clone(value) };
                        store[key] = clone(value);
                    }
                    queueMicrotask(() => {
                        // A real popup is destroyed with its listeners; JSDOM
                        // clears document on close but leaves this mock alive.
                        if (!window.document) return;
                        changeListeners.forEach(listener => listener(changes, 'local'));
                        if (callback) callback();
                    });
                }
            },
            onChanged: { addListener(fn) { changeListeners.push(fn); } }
        },
        tabs: {
            query(_query, callback) { queueMicrotask(() => callback(options.tab ? [{ id: 12, active: true }] : [])); },
            sendMessage(_id, message, callback) {
                tabMessages.push(message);
                queueMicrotask(() => {
                    if (!options.tab) return callback(null);
                    if (message.type === 'BETTER_SMS_FETCH_CALENDAR') {
                        const html = message.kind === 'detention' ? calendarFixtures.detention(message.month) : calendarFixtures.quiz(message.month);
                        const d = new JSDOM(html);
                        const data = calendarParser.parseDocument(d.window.document, message.kind, message.month);
                        d.window.close(); return callback({ ok:true, data });
                    }
                    callback({ ok:true, data:snapshot(message.fromDate) });
                });
            }
        }
    };
    window.fetch = async (url, init) => {
        requests.push({ url: String(url), init });
        if (options.fetchOverride) {
            const override = await options.fetchOverride(String(url), init);
            if (override) return override;
        }
        if (options.networkFailure) throw new TypeError('Failed to fetch');
        if (options.deferFirst && requests.length === 1) {
            await new Promise((resolve, reject) => {
                init.signal.addEventListener('abort', () => {
                    const error = new Error('aborted'); error.name = 'AbortError'; reject(error);
                }, { once: true });
            });
        }
        const parsed = new URL(url);
        const from = parsed.searchParams.get('date');
        const month = parsed.searchParams.get('month');
        let body = fixtureFor(from, options.html || fixture);
        if (parsed.pathname.endsWith('/detention-calendar.php')) body = calendarFixtures.detention(month);
        if (parsed.pathname.endsWith('/exam-calendar.php')) body = calendarFixtures.quiz(month);
        return {
            ok: true, status: 200,
            url: options.redirectToLogin ? 'https://sms.twghlkss.edu.hk/login.php?portal=student' : String(url),
            text: async () => body
        };
    };
    for (const script of scripts) {
        if (script === 'compact-popover.js' && options.failCompactPopover) continue;
        if (script === 'popup.js' && options.failDatePicker) window.BetterSMSDatePicker.create = () => { throw new Error('simulated enhancement failure'); };
        if (script === 'popup.js' && options.failSubjectPicker) window.BetterSMSSubjectPicker.create = () => { throw new Error('simulated enhancement failure'); };
        window.eval(fs.readFileSync(path.join(root, script), 'utf8'));
    }
    return { dom, window, doc: window.document, store, requests, tabMessages, errors, intervals };
}
async function waitFor(condition, timeout = 3000) {
    const start = Date.now();
    while (!condition()) {
        if (Date.now() - start > timeout) throw new Error('Timed out waiting for popup state');
        await new Promise(resolve => setTimeout(resolve, 10));
    }
}
function change(window, el, value) {
    el.value = value;
    el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

test('popup fetches both sections, applies one profile, persists view preference and supports a historical date', async t => {
    const app = makePopup({ store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    const { window, doc, store, requests, errors } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(requests[0].init.credentials, 'include');
    assert.equal(new URL(requests[0].url).pathname, '/student/records.php');
    assert.equal(new URL(requests[0].url).searchParams.get('feature'), 'homework');
    assert.equal(doc.querySelectorAll('#hw-list .hw-card').length, 3);
    assert.equal(doc.querySelectorAll('#reminder-list .hw-card').length, 3);
    assert.equal(doc.querySelector('#reminders-section').hidden, true);
    doc.querySelector('#tab-reminders').click();
    assert.equal(doc.querySelector('#homework-section').hidden, true);
    assert.equal(doc.querySelector('#reminders-section').hidden, false);
    assert.equal(doc.querySelector('#tab-reminders').getAttribute('aria-selected'), 'true');
    doc.querySelector('#settings-button').click();
    const stacked = doc.querySelector('input[name="view-mode"][value="stacked"]');
    stacked.checked = true; stacked.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(doc.querySelector('#homework-section').hidden, false);
    assert.equal(doc.querySelector('#reminders-section').hidden, false);
    assert.equal(doc.querySelector('#list-tabs').hidden, false);
    assert.equal(doc.querySelector('#tab-reminders').hidden, true);
    assert.equal(doc.querySelector('#tab-homework').textContent.includes('功課＋提醒'), true);
    assert.equal(doc.querySelector('#lists-panel').getAttribute('role'), 'tabpanel');
    await waitFor(() => store.savedState.viewMode === 'stacked');
    const checkbox = doc.querySelector('#hw-list .hw-checkbox');
    checkbox.click();
    await waitFor(() => Object.values(store.completedHomeworkMap || {}).includes(true));
    doc.querySelector('#settings-close').click();
    doc.querySelector('#custom-date').value = '2020-01-01';
    doc.querySelector('#apply-custom-date').click();
    await waitFor(() => requests.length > 1 && store.sourceStartDate === '2020-01-01');
    assert.equal(new URL(requests.at(-1).url).searchParams.get('date'), '2020-01-01');
    assert.equal(store.savedState.fromDate, '2020-01-01');
    assert.equal(store.savedState.dateFilter, 'CUSTOM');
    assert.equal(doc.querySelector('#source-date').textContent.includes('2020-01-01'), true);
    assert.deepEqual(errors, []);
});

test('rapid changes to several profile selectors do not revert to older saved state', async t => {
    const app = makePopup({ store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    await waitFor(() => app.doc.querySelector('#sync-status').classList.contains('synced'));
    change(app.window, app.doc.querySelector('#profile-x1'), 'ECON');
    change(app.window, app.doc.querySelector('#profile-x2'), 'BIO');
    change(app.window, app.doc.querySelector('#profile-x3'), 'PHY');
    await waitFor(() => app.store.savedState.x1 === 'ECON' && app.store.savedState.x2 === 'BIO' && app.store.savedState.x3 === 'PHY');
    assert.equal(app.doc.querySelector('#profile-x1').value, 'ECON');
    assert.equal(app.doc.querySelector('#profile-x2').value, 'BIO');
    assert.equal(app.doc.querySelector('#profile-x3').value, 'PHY');
});

test('redirected login preserves the previously successful cache and shows an error', async t => {
    const data = snapshot('2020-01-01');
    const app = makePopup({ redirectToLogin: true, store: {
        savedState: { ...sampleProfile, fromDate: '2020-01-01' }, recordsSchemaVersion: 2,
        homeworkList: data.homeworkList, reminderList: data.reminderList,
        sourceStartDate: '2020-01-01', lastUpdated: '11/2 09:00', isSynced: true
    } });
    t.after(() => app.dom.window.close());
    await waitFor(() => app.doc.querySelector('#sync-status').classList.contains('error'));
    assert.equal(app.store.homeworkList.length, 6);
    assert.equal(app.store.reminderList.length, 4);
    assert.equal(app.store.lastUpdated, '11/2 09:00');
    assert.match(app.doc.querySelector('#sync-message').textContent, /登入/);
    assert.match(app.doc.querySelector('#sync-message').textContent, /上次成功/);
    assert.equal(app.doc.querySelectorAll('#hw-list .hw-card').length, 3);
});

test('falls back to a same-origin SMS tab when the extension fetch is blocked', async t => {
    const app = makePopup({ networkFailure: true, tab: true, store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    await waitFor(() => app.doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(app.store.syncDiagnostics.source, 'sms-tab');
    assert.equal(app.store.homeworkList.length, 6);
    assert.equal(app.store.reminderList.length, 4);
    assert.doesNotMatch(JSON.stringify(app.store.syncDiagnostics), /fictional|測試/);
});

test('legacy mixed cache is not mislabeled as homework after an upgrade', async t => {
    const app = makePopup({ networkFailure: true, store: {
        homeworkList: [{ date: '02/11/2026', subject: 'English', content: 'old mixed entry' }],
        completedHomeworkMap: { legacy: true }
    } });
    t.after(() => app.dom.window.close());
    await waitFor(() => app.doc.querySelector('#sync-status').classList.contains('error'));
    assert.doesNotMatch(app.doc.querySelector('#hw-list').textContent, /old mixed entry/);
    assert.equal(app.store.homeworkList.length, 1);
    assert.equal(app.store.completedHomeworkMap.legacy, true);
});

test('HTML metacharacters from SMS records are displayed as text, not executable markup', async t => {
    const html = fixture.replace('測試：中文作業', '&lt;img src=x onerror=alert(1)&gt;');
    const app = makePopup({ html, store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    await waitFor(() => app.doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(app.doc.querySelector('#hw-list img'), null);
    assert.match(app.doc.querySelector('#hw-list').textContent, /<img src=x/);
});

test('an in-flight later-date fetch is restarted when the user selects an earlier covered date', async t => {
    const data = snapshot('2020-01-01');
    const app = makePopup({ deferFirst: true, store: {
        savedState: { ...sampleProfile, fromDate: '2025-01-01' }, recordsSchemaVersion: 2,
        homeworkList: data.homeworkList, reminderList: data.reminderList,
        sourceStartDate: '2020-01-01', lastUpdated: '11/2 09:00', isSynced: true
    } });
    t.after(() => app.dom.window.close());
    await waitFor(() => app.requests.length === 1);
    app.doc.querySelector('#custom-date').value = '2022-01-01';
    app.doc.querySelector('#apply-custom-date').click();
    await waitFor(() => app.requests.length === 2 && app.store.sourceStartDate === '2022-01-01');
    assert.equal(new URL(app.requests[1].url).searchParams.get('date'), '2022-01-01');
    assert.equal(app.requests[0].init.signal.aborted, true);
});

test('date controls start collapsed, show the saved selection, and remain functional when expanded', async t => {
    const app = makePopup({ store: { savedState: { ...sampleProfile, dateFilter: 'NEXT_WEEK' } } });
    t.after(() => app.dom.window.close());
    const { doc, store } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    const dateBox = doc.querySelector('#date-accordion');
    assert.equal(dateBox.open, false);
    assert.equal(doc.querySelector('#date-filter-summary').textContent, '下星期');
    assert.equal(doc.querySelector('[data-date-filter="NEXT_WEEK"]').getAttribute('aria-pressed'), 'true');
    dateBox.querySelector('summary').click();
    assert.equal(dateBox.open, true);
    doc.querySelector('[data-date-filter="TODAY"]').click();
    assert.equal(doc.querySelector('#date-filter-summary').textContent, '今天');
    await waitFor(() => store.savedState.dateFilter === 'TODAY');
    assert.equal(dateBox.open, true, 'the shared inline panel stays open for subject choices');
    assert.equal(doc.querySelector('#date-filter-summary').textContent, '今天');
    doc.querySelector('#custom-date').value = '2020-01-01';
    doc.querySelector('#apply-custom-date').click();
    assert.equal(doc.querySelector('#date-filter-summary').textContent, '指定：2020-01-01');
    await waitFor(() => store.sourceStartDate === '2020-01-01');
});

test('developer tools are inside the settings dialog and can still be enabled', async t => {
    const app = makePopup({ store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    const { doc, store } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    const settings = doc.querySelector('#settings-panel');
    const developer = doc.querySelector('#developer-tools');
    assert.equal(settings.hidden, true);
    assert.equal(settings.contains(developer), true);
    assert.equal(developer.open, false);
    doc.querySelector('#settings-button').click();
    assert.equal(settings.hidden, false);
    developer.querySelector('summary').click();
    assert.equal(developer.open, true);
    doc.querySelector('#dev-mode-toggle').click();
    assert.equal(doc.querySelector('#dev-panel').hidden, false);
    assert.equal(doc.querySelector('#dev-mode-state').textContent, '已啟用');
    await waitFor(() => store.developerMode === true);
    doc.querySelector('#settings-close').click();
    assert.equal(settings.hidden, true);
});

test('teacher-priority filtering applies independently to homework and reminders', async t => {
    const row = '<tr><td>03/11/2026</td><td>9</td><td>Physics</td><td>X1: wrong-label example</td><td>30 分鐘</td><td>FHM</td></tr>';
    let html = fixture.replace('</tbody>', `${row}</tbody>`);
    const last = html.lastIndexOf('</tbody>');
    html = html.slice(0, last) + row + html.slice(last);
    const app = makePopup({ html, store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    await waitFor(() => app.doc.querySelector('#sync-status').classList.contains('synced'));
    assert.doesNotMatch(app.doc.querySelector('#hw-list').textContent, /wrong-label example/);
    assert.doesNotMatch(app.doc.querySelector('#reminder-list').textContent, /wrong-label example/);
    change(app.window, app.doc.querySelector('#profile-x3'), 'PHY');
    assert.match(app.doc.querySelector('#hw-list').textContent, /wrong-label example/);
    assert.match(app.doc.querySelector('[data-warning-group=homework]').textContent, /依老師歸入 X3/);
    assert.equal(app.doc.querySelector('#hw-list .verify-note'), null);
    assert.match(app.doc.querySelector('#reminder-list').textContent, /wrong-label example/);
});

test('Donut uses only filtered incomplete homework and updates after completion', async t => {
    const app = makePopup({ store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    const { doc } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(doc.querySelector('#settings-panel').contains(doc.querySelector('#analysis-content')), false);
    assert.doesNotMatch(doc.querySelector('#analysis-section .analysis-title').textContent, /測試版|Beta|β/i);
    assert.doesNotMatch(doc.querySelector('#tab-analysis').textContent, /測試版|Beta|β/i);
    assert.equal(doc.querySelector('#analysis-section').hidden, true);
    doc.querySelector('#tab-analysis').click();
    assert.equal(doc.querySelector('#analysis-section').hidden, false);
    await waitFor(() => doc.querySelector('#analysis-total'));
    assert.equal(doc.querySelector('#analysis-total').textContent, '1 小時 10 分鐘');
    assert.equal(doc.querySelectorAll('#analysis-content .analysis-task').length, 3);
    assert.equal(doc.querySelectorAll('#analysis-content .analysis-arc').length, 3);
    assert.doesNotMatch(doc.querySelector('#analysis-content').textContent, /fictional physics reminder/);
    assert.doesNotMatch(doc.querySelector('#analysis-content').textContent, /不計休息|假設連續完成/);
    doc.querySelector('#tab-homework').click();
    doc.querySelector('#hw-list .hw-checkbox').click(); // 10 minute Chinese task
    doc.querySelector('#tab-analysis').click();
    await waitFor(() => doc.querySelector('#analysis-total') && doc.querySelector('#analysis-total').textContent === '1 小時');
    assert.equal(doc.querySelectorAll('#analysis-content .analysis-task').length, 2);
});

test('Beta marks missing durations and never represents the known subtotal as a complete estimate', async t => {
    const extra = '<tr><td>02/11/2026</td><td>9</td><td>Mathematics</td><td>Gp6 unknown time</td><td>全日</td><td>HWS</td></tr>';
    const html = fixture.replace('</tbody>', `${extra}</tbody>`);
    const app = makePopup({ html, store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    const { doc } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    doc.querySelector('#tab-analysis').click();
    await waitFor(() => doc.querySelector('#analysis-total'));
    assert.equal(doc.querySelector('#analysis-total').textContent, '1 小時 10 分鐘');
    assert.equal(doc.querySelectorAll('#analysis-content .analysis-task').length, 4);
    assert.match(doc.querySelector('[data-warning-group=analysis]').textContent, /1 項時間未能辨識/);
    assert.match(doc.querySelector('[data-warning-group=analysis]').textContent, /並非完整估算/);
    assert.equal(doc.querySelector('#analysis-content .analysis-alert'), null);
    assert.equal(doc.querySelector('#analysis-content .analysis-hero-label').textContent, '已知時數估算完成');
});

test('Beta analysis respects the selected date and never counts reminder entries', async t => {
    const extra = '<tr><td>03/11/2026</td><td>9</td><td>Mathematics</td><td>Gp6 later assignment</td><td>20 分鐘</td><td>HWS</td></tr>';
    const app = makePopup({ html: fixture.replace('</tbody>', `${extra}</tbody>`), store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    const { doc } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    doc.querySelector('#date-accordion summary').click();
    doc.querySelector('#custom-date').value = '2026-11-03';
    doc.querySelector('#apply-custom-date').click();
    await waitFor(() => doc.querySelector('#date-filter-summary').textContent === '指定：2026-11-03');
    doc.querySelector('#tab-analysis').click();
    await waitFor(() => doc.querySelector('#analysis-total'));
    assert.equal(doc.querySelector('#analysis-total').textContent, '20 分鐘');
    assert.equal(doc.querySelectorAll('#analysis-content .analysis-task').length, 1);
    assert.match(doc.querySelector('#analysis-content').textContent, /Gp6 later assignment/);
    assert.doesNotMatch(doc.querySelector('#analysis-content').textContent, /fictional joint lesson/);
});

test('Beta excludes the other Physics class from analysis and surfaces conflicts for the correct class', async t => {
    const row = '<tr><td>03/11/2026</td><td>9</td><td>Physics</td><td>X1: FHM conflict task</td><td>180 分鐘</td><td>FHM</td></tr>';
    const app = makePopup({ html: fixture.replace('</tbody>', `${row}</tbody>`), store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    const { doc } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    doc.querySelector('#tab-analysis').click();
    await waitFor(() => doc.querySelector('#analysis-total'));
    assert.equal(doc.querySelector('#analysis-total').textContent, '1 小時 10 分鐘');
    assert.doesNotMatch(doc.querySelector('#analysis-content').textContent, /FHM conflict task/);
    change(app.window, doc.querySelector('#profile-x3'), 'PHY');
    await waitFor(() => doc.querySelector('#analysis-total')?.textContent === '4 小時 10 分鐘');
    assert.match(doc.querySelector('#analysis-content').textContent, /FHM conflict task/);
    assert.match(doc.querySelector('[data-warning-group=homework]').textContent, /依老師歸入 X3/);
    assert.equal(doc.querySelector('#analysis-content .analysis-task-warning'), null);
    assert.match(doc.querySelector('#analysis-content').textContent, /老師：FHM/);
});

test('Beta warns if analysis is based on an old cache after a sync error', async t => {
    const data = snapshot('2020-01-01');
    const app = makePopup({ redirectToLogin: true, store: {
        savedState: { ...sampleProfile, fromDate: '2020-01-01' }, recordsSchemaVersion: 2,
        homeworkList: data.homeworkList, reminderList: data.reminderList,
        sourceStartDate: '2020-01-01', lastUpdated: '11/2 09:00', isSynced: true
    } });
    t.after(() => app.dom.window.close());
    const { doc } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('error'));
    doc.querySelector('#tab-analysis').click();
    await waitFor(() => doc.querySelector('#analysis-total'));
    assert.match(doc.querySelector('#sync-message').textContent, /上次成功資料/);
    assert.equal(doc.querySelector('#analysis-content .analysis-alert'), null);
    assert.equal(doc.querySelector('#analysis-total').textContent, '1 小時 10 分鐘');
});

test('migrates a legacy module setting and applies the Math Group to homework and reminders', async t => {
    const extraHw = '<tr><td>03/11/2026</td><td>10</td><td>Mathematics</td><td>M2 homework example</td><td>20 分鐘</td><td>SYT</td></tr>';
    const m1Rem = '<tr><td>03/11/2026</td><td>11</td><td>Mathematics</td><td>M1 reminder example</td><td>0 分鐘</td><td>CPC</td></tr>';
    const m2Rem = '<tr><td>03/11/2026</td><td>12</td><td>Mathematics</td><td>M2 reminder example</td><td>0 分鐘</td><td>SYT</td></tr>';
    let html = fixture.replace('</tbody>', `${extraHw}</tbody>`);
    const last = html.lastIndexOf('</tbody>');
    html = html.slice(0, last) + m1Rem + m2Rem + html.slice(last);
    const app = makePopup({ html, store: { savedState: { ...sampleProfile, mathGroup: 'Gp1', modules: 'NONE' } } });
    t.after(() => app.dom.window.close());
    const { doc, window, store } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    await waitFor(() => !Object.hasOwn(store.savedState, 'modules'));
    assert.equal(doc.querySelector('#profile-modules'), null);
    assert.equal(doc.querySelector('#profile-math').selectedOptions[0].textContent, 'Group 1');
    assert.match(doc.querySelector('#hw-list').textContent, /M1: fictional module exercise/);
    assert.doesNotMatch(doc.querySelector('#hw-list').textContent, /M2 homework example/);
    assert.match(doc.querySelector('#reminder-list').textContent, /M1 reminder example/);
    assert.doesNotMatch(doc.querySelector('#reminder-list').textContent, /M2 reminder example/);
    change(window, doc.querySelector('#profile-math'), 'Gp2');
    assert.doesNotMatch(doc.querySelector('#hw-list').textContent, /M1: fictional module exercise/);
    assert.match(doc.querySelector('#hw-list').textContent, /M2 homework example/);
    assert.doesNotMatch(doc.querySelector('#reminder-list').textContent, /M1 reminder example/);
    assert.match(doc.querySelector('#reminder-list').textContent, /M2 reminder example/);
    change(window, doc.querySelector('#profile-math'), 'Gp6');
    assert.doesNotMatch(doc.querySelector('#hw-list').textContent, /M1: fictional module|M2 homework example/);
    assert.doesNotMatch(doc.querySelector('#reminder-list').textContent, /M[12] reminder example/);
    change(window, doc.querySelector('#profile-math'), 'ALL');
    assert.match(doc.querySelector('#hw-list').textContent, /M1: fictional module exercise/);
    assert.match(doc.querySelector('#hw-list').textContent, /M2 homework example/);
    assert.match(doc.querySelector('#reminder-list').textContent, /M1 reminder example/);
    assert.match(doc.querySelector('#reminder-list').textContent, /M2 reminder example/);
});

test('analysis totals and synchronised date controls distinguish tomorrow, school day and any date', async t => {
    const saturday = '<tr><td>31/10/2026</td><td>9</td><td>Mathematics</td><td>Gp6 Saturday task</td><td>15 分鐘</td><td>HWS</td></tr>';
    const tuesday = '<tr><td>03/11/2026</td><td>10</td><td>Mathematics</td><td>Gp6 Tuesday task</td><td>20 分鐘</td><td>HWS</td></tr>';
    const app = makePopup({ now: new Date(2026, 9, 30, 12), html: fixture.replace('</tbody>', `${saturday}${tuesday}</tbody>`), store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    const { doc, store, requests } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    doc.querySelector('#tab-analysis').click();
    assert.equal(doc.querySelector('#analysis-total').textContent, '1 小時 45 分鐘');
    const daySummary = () => [...doc.querySelectorAll('#analysis-content .analysis-day summary')].map(node => node.textContent);
    assert.equal(daySummary().length, 3);
    assert.match(daySummary()[0], /31\/10\/2026.*1 項.*15 分鐘/);
    assert.match(daySummary()[1], /02\/11\/2026.*3 項.*1 小時 10 分鐘/);
    assert.match(daySummary()[2], /03\/11\/2026.*1 項.*20 分鐘/);
    doc.querySelector('#analysis-section [data-date-filter="TOMORROW"]').click();
    assert.equal(doc.querySelector('#date-filter-summary').textContent, '明天');
    assert.equal(doc.querySelector('#analysis-total').textContent, '15 分鐘');
    assert.match(doc.querySelector('#hw-list').textContent, /Saturday task/);
    assert.doesNotMatch(doc.querySelector('#hw-list').textContent, /Tuesday task/);
    assert.equal(doc.querySelector('#date-accordion [data-date-filter="TOMORROW"]').getAttribute('aria-pressed'), 'true');
    doc.querySelector('#analysis-section [data-date-filter="NEXT_SCHOOL_DAY"]').click();
    assert.equal(doc.querySelector('#date-filter-summary').textContent, '下個上學天');
    assert.equal(doc.querySelector('#analysis-total').textContent, '1 小時 10 分鐘');
    assert.match(daySummary()[0], /02\/11\/2026.*3 項/);
    doc.querySelector('#analysis-custom-date').value = '2026-11-03';
    doc.querySelector('#analysis-apply-custom-date').click();
    assert.equal(doc.querySelector('#custom-date').value, '2026-11-03');
    assert.equal(doc.querySelector('#analysis-total').textContent, '20 分鐘');
    assert.match(doc.querySelector('#analysis-content').textContent, /Tuesday task/);
    assert.doesNotMatch(doc.querySelector('#analysis-content').textContent, /fictional joint lesson/);
    // Going backwards from the original 30 Oct source must trigger a fresh fetch.
    doc.querySelector('#analysis-custom-date').value = '2026-10-29';
    doc.querySelector('#analysis-apply-custom-date').click();
    await waitFor(() => requests.some(r => new URL(r.url).searchParams.get('date') === '2026-10-29'));
    await waitFor(() => store.sourceStartDate === '2026-10-29');
    assert.equal(store.savedState.fromDate, '2026-10-29');
    assert.equal(doc.querySelector('#date-filter-summary').textContent, '指定：2026-10-29');
});

test('four tabs and stacked mode support keyboard navigation and persist the analysis view', async t => {
    const app = makePopup({ store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    const { doc, window, store } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    const key = (id, value) => doc.querySelector(id).dispatchEvent(new window.KeyboardEvent('keydown', { key: value, bubbles: true }));
    key('#tab-homework', 'ArrowRight');
    assert.equal(doc.activeElement.id, 'tab-reminders');
    key('#tab-reminders', 'ArrowRight');
    assert.equal(doc.activeElement.id, 'tab-analysis');
    assert.equal(doc.querySelector('#analysis-section').hidden, false);
    key('#tab-analysis', 'Home'); assert.equal(doc.activeElement.id, 'tab-homework');
    key('#tab-homework', 'End'); assert.equal(doc.activeElement.id, 'tab-calendar');
    assert.equal(doc.querySelector('#calendar-section').hidden, false);
    key('#tab-calendar', 'ArrowLeft'); assert.equal(doc.activeElement.id, 'tab-analysis');
    doc.querySelector('#settings-button').click();
    const stacked = doc.querySelector('input[name="view-mode"][value="stacked"]');
    stacked.checked = true; stacked.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(doc.querySelector('#tab-reminders').hidden, true);
    assert.equal(doc.querySelector('#analysis-section').hidden, false);
    assert.equal(doc.querySelector('#lists-panel').hidden, true);
    doc.querySelector('#settings-close').click();
    key('#tab-analysis', 'ArrowRight');
    assert.equal(doc.activeElement.id, 'tab-calendar');
    key('#tab-calendar', 'ArrowRight');
    assert.equal(doc.activeElement.id, 'tab-homework');
    assert.equal(doc.querySelector('#lists-panel').hidden, false);
    assert.equal(doc.querySelector('#homework-section').hidden, false);
    assert.equal(doc.querySelector('#reminders-section').hidden, false);
    key('#tab-homework', 'ArrowLeft'); assert.equal(doc.activeElement.id, 'tab-calendar');
    key('#tab-calendar', 'ArrowLeft'); assert.equal(doc.activeElement.id, 'tab-analysis');
    await waitFor(() => store.savedState.viewMode === 'stacked' && store.savedState.activeTab === 'analysis');
    const reloaded = makePopup({ store });
    t.after(() => reloaded.dom.window.close());
    await waitFor(() => reloaded.doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(reloaded.doc.querySelector('#analysis-section').hidden, false);
    assert.equal(reloaded.doc.querySelector('#tab-reminders').hidden, true);
});

test('when the selected day is earlier than the failed cache, analysis does not imply it was covered', async t => {
    const data = snapshot('2026-10-30');
    const app = makePopup({ now: new Date(2026, 9, 30, 12), redirectToLogin: true, store: {
        savedState: { ...sampleProfile, fromDate: '2026-10-30' }, recordsSchemaVersion: 2,
        homeworkList: data.homeworkList, reminderList: data.reminderList,
        sourceStartDate: '2026-10-30', isSynced: true
    } });
    t.after(() => app.dom.window.close());
    const { doc } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('error'));
    doc.querySelector('#tab-analysis').click();
    doc.querySelector('#analysis-custom-date').value = '2026-10-29';
    doc.querySelector('#analysis-apply-custom-date').click();
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('error'));
    assert.match(doc.querySelector('#sync-message').textContent, /未涵蓋完整所選日期/);
    assert.match(doc.querySelector('#analysis-content').textContent, /已載入資料中沒有/);
    assert.equal(doc.querySelector('#source-date').textContent.includes('2026-10-30'), true);
});

test('minute clock keeps a day expanded but relative dates roll over at midnight', async t => {
    const saturday = '<tr><td>31/10/2026</td><td>9</td><td>Mathematics</td><td>Gp6 Saturday task</td><td>15 分鐘</td><td>HWS</td></tr>';
    const app = makePopup({ now: new Date(2026, 9, 30, 23, 58), captureIntervals: true,
        html: fixture.replace('</tbody>', `${saturday}</tbody>`), store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    const { doc, window, intervals } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    doc.querySelector('#tab-analysis').click();
    doc.querySelector('#analysis-section [data-date-filter="TOMORROW"]').click();
    const day = doc.querySelector('.analysis-day');
    assert.equal(day.open, true);
    day.querySelector('summary').focus();
    const callback = intervals.at(-1);
    assert.equal(callback.milliseconds, 60000);
    window.__fakeNow += 60000;
    callback.fn();
    assert.equal(doc.querySelector('.analysis-day'), day);
    assert.equal(doc.activeElement, day.querySelector('summary'));
    assert.equal(doc.querySelector('#analysis-finish-time').textContent, '00:14');
    window.__fakeNow += 60000;
    callback.fn(); // It is now Saturday; "tomorrow" means Sunday, not Saturday.
    assert.equal(doc.querySelector('.analysis-day'), null);
    assert.match(doc.querySelector('#analysis-content').textContent, /沒有未完成功課/);
});

test('migrates old student field without losing Math/X choices or completion ticks', async t => {
    const data = snapshot('2026-10-30');
    const item = data.homeworkList.find(row => row.subject === 'Chinese Language');
    assert.ok(item);
    const key = `${item.date}_${item.subject}_${item.content}_${item.teacher}`;
    const oldState = { student: '0', mathGroup: 'Gp6', x1: 'PHY', x2: 'CHEM', x3: 'ICT', dateFilter: 'ALL', viewMode: 'tabs' };
    const app = makePopup({ store: { savedState: oldState, completedHomeworkMap: { [key]: true } } });
    t.after(() => app.dom.window.close());
    const { doc, store } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    await waitFor(() => !Object.hasOwn(store.savedState, 'student'));
    assert.equal(doc.querySelector('#profile-student'), null);
    assert.equal(doc.querySelector('#profile-math').value, 'Gp6');
    assert.equal(doc.querySelector('#profile-x1').value, 'PHY');
    assert.equal(doc.querySelector('#profile-x2').value, 'CHEM');
    assert.equal(doc.querySelector('#profile-x3').value, 'ICT');
    assert.match(doc.querySelector('#profile-summary-tag').textContent, /Math Group 6.*X1 Physics \(LWY\).*X2 Chemistry \(PTW\).*X3 ICT \(YMT\)/);
    assert.equal(store.completedHomeworkMap[key], true);
    const card = [...doc.querySelectorAll('#hw-list .hw-card')].find(node => node.textContent.includes('測試：中文作業'));
    assert.ok(card && card.querySelector('.hw-checkbox').checked);
});

test('analysis date accordion starts collapsed and mirrors both shared date controls', async t => {
    const app = makePopup({ now: new Date(2026, 9, 30, 12), store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    const { doc } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    doc.querySelector('#tab-analysis').click();
    const acc = doc.querySelector('#analysis-date-accordion');
    assert.equal(acc.open, false);
    assert.equal(doc.querySelector('#analysis-date-summary').textContent, '全部已載入');
    acc.querySelector('summary').click();
    assert.equal(acc.open, true);
    acc.querySelector('[data-date-filter="TOMORROW"]').click();
    assert.equal(doc.querySelector('#analysis-date-summary').textContent, '明天');
    assert.equal(doc.querySelector('#date-filter-summary').textContent, '明天');
    assert.equal(doc.querySelector('#date-accordion [data-date-filter="TOMORROW"]').getAttribute('aria-pressed'), 'true');
    doc.querySelector('#analysis-custom-date').value = '2026-11-03';
    doc.querySelector('#analysis-apply-custom-date').click();
    assert.equal(doc.querySelector('#analysis-date-summary').textContent, '指定：2026-11-03');
    assert.equal(doc.querySelector('#date-filter-summary').textContent, '指定：2026-11-03');
    assert.equal(doc.querySelector('#custom-date').value, '2026-11-03');
    acc.querySelector('summary').click();
    assert.equal(acc.open, false);
    doc.querySelector('#date-accordion [data-date-filter="NEXT_WEEK"]').click();
    assert.equal(doc.querySelector('#analysis-date-summary').textContent, '下星期');
    assert.equal(doc.querySelector('#date-filter-summary').textContent, '下星期');
});

test('theme defaults to light, survives rapid preference changes and reload, and can be reset', async t => {
    const app = makePopup({ store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    const { doc, window, store } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(doc.documentElement.dataset.theme, 'light');
    assert.equal(doc.querySelector('input[name="theme"][value="light"]').checked, true);
    doc.querySelector('#settings-button').click();
    const dark = doc.querySelector('input[name="theme"][value="dark"]');
    dark.checked = true; dark.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(doc.documentElement.dataset.theme, 'dark');
    change(window, doc.querySelector('#profile-x2'), 'BIO');
    await waitFor(() => store.savedState.theme === 'dark' && store.savedState.x2 === 'BIO');
    const reloaded = makePopup({ store });
    t.after(() => reloaded.dom.window.close());
    await waitFor(() => reloaded.doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(reloaded.doc.documentElement.dataset.theme, 'dark');
    assert.equal(reloaded.doc.querySelector('input[name="theme"][value="dark"]').checked, true);
    assert.equal(reloaded.doc.querySelector('#profile-x2').value, 'BIO');
    const light = reloaded.doc.querySelector('input[name="theme"][value="light"]');
    light.checked = true; light.dispatchEvent(new reloaded.window.Event('change', { bubbles: true }));
    await waitFor(() => reloaded.store.savedState.theme === 'light');
    assert.equal(reloaded.doc.documentElement.dataset.theme, 'light');
    const fallback = makePopup({ store: { savedState: { ...sampleProfile, theme: 'invalid' } } });
    t.after(() => fallback.dom.window.close());
    await waitFor(() => fallback.doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(fallback.doc.documentElement.dataset.theme, 'light');
});

test('calendar lazy loads, switches month, filters quiz and keeps THS stored as TH', async t => {
    const app = makePopup({ now: new Date(2026, 11, 10, 12), store: { savedState: sampleProfile } });
    t.after(() => app.dom.window.close());
    const { window, doc, store, requests } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(requests.filter(r => new URL(r.url).searchParams.has('month')).length, 0, 'calendar must load only when opened');
    doc.querySelector('#tab-calendar').click();
    await waitFor(() => doc.querySelector('#calendar-status').textContent.includes('已從 SMS 載入'));
    assert.equal(doc.querySelector('#calendar-section').hidden, false);
    assert.equal(doc.querySelector('#lists-panel').hidden, true);
    assert.equal(doc.querySelector('#analysis-section').hidden, true);
    assert.equal(doc.querySelector('#calendar-month').value, '2026-12');
    assert.equal(doc.querySelectorAll('.calendar-grid [role=cell]').length, 35);
    assert.match(doc.querySelector('[data-warning-group=calendar]').textContent, /未經真實樣本驗證/);
    assert.equal(doc.querySelector('.calendar-det-warning'), null);
    assert.equal(new URL(doc.querySelector('[data-warning-group=calendar] a').href).searchParams.get('month'), '2026-12');
    doc.querySelector('#calendar-previous').click();
    await waitFor(() => doc.querySelector('#calendar-month').value === '2026-11' && doc.querySelector('#calendar-status').textContent.includes('已從 SMS 載入'));
    assert.equal(new URL(doc.querySelector('[data-warning-group=calendar] a').href).searchParams.get('month'), '2026-11');
    doc.querySelector('#calendar-next').click();
    await waitFor(() => doc.querySelector('#calendar-month').value === '2026-12' && doc.querySelector('#calendar-status').textContent.includes('本次開啟'));
    doc.querySelector('#calendar-quiz').click();
    await waitFor(() => doc.querySelector('#calendar-status').textContent.includes('已從 SMS 載入'));
    assert.equal(doc.querySelector('#calendar-quiz').getAttribute('aria-pressed'), 'true');
    const agenda = () => doc.querySelector('.calendar-agenda').textContent;
    assert.match(agenda(), /Fictional Chinese quiz/);
    assert.match(agenda(), /Fictional X1 Physics/);
    assert.match(agenda(), /Fictional ICT/);
    assert.doesNotMatch(agenda(), /Fictional X3 Physics/);
    assert.doesNotMatch(agenda(), /Fictional Tourism/);
    assert.doesNotMatch(agenda(), /M2 fictional module/);
    assert.match(doc.querySelector('[data-warning-group=calendar]').textContent, /新增者未必是授課老師/);
    assert.equal(doc.querySelector('.calendar-agenda .verify-note'), null);
    change(window, doc.querySelector('#profile-x2'), 'TH');
    assert.match(agenda(), /Fictional Tourism/);
    await waitFor(() => store.savedState.x2 === 'TH');
    assert.equal(doc.querySelector('#profile-x2').selectedOptions[0].textContent, 'THS (CLY)');
    assert.match(doc.querySelector('#profile-summary-tag').textContent, /X2 THS/);
    change(window, doc.querySelector('#profile-math'), 'Gp2');
    assert.match(agenda(), /M2 fictional module/);
    assert.doesNotMatch(agenda(), /Gp1 fictional group/);
    change(window, doc.querySelector('#profile-math'), 'Gp1');
    assert.match(agenda(), /Gp1 fictional group/);
    assert.doesNotMatch(agenda(), /M2 fictional module/);
    // Month navigation does not alter homework date filters or cached records.
    assert.equal(store.savedState.dateFilter, 'ALL');
    assert.equal(store.homeworkList.length, 6);
    assert.equal(store.reminderList.length, 4);
    assert.equal(Object.keys(store).some(k => /calendar/i.test(k)), false);
    doc.querySelector('#tab-homework').click();
    assert.equal(doc.querySelector('#calendar-section').hidden, true);
    assert.equal(doc.querySelector('#lists-panel').hidden, false);
});

test('calendar same-origin fallback works without overwriting homework data', async t => {
    const app = makePopup({ now:new Date(2026,11,10,12), networkFailure:true, tab:true, store:{savedState:sampleProfile} });
    t.after(() => app.dom.window.close());
    const { doc, store, tabMessages } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    const before = JSON.stringify([store.homeworkList, store.reminderList]);
    doc.querySelector('#tab-calendar').click();
    await waitFor(() => doc.querySelector('#calendar-status').textContent.includes('已從 SMS 載入'));
    assert.ok(tabMessages.some(m => m.type === 'BETTER_SMS_FETCH_CALENDAR' && m.kind === 'detention' && m.month === '2026-12'));
    doc.querySelector('#calendar-quiz').click();
    await waitFor(() => doc.querySelector('#calendar-status').textContent.includes('已從 SMS 載入'));
    assert.ok(tabMessages.some(m => m.type === 'BETTER_SMS_FETCH_CALENDAR' && m.kind === 'quiz' && m.month === '2026-12'));
    assert.equal(JSON.stringify([store.homeworkList, store.reminderList]), before);
});

test('a failed calendar refresh shows the prior in-memory result and does not invent empty records', async t => {
    let failCalendar = false;
    const app = makePopup({ now:new Date(2026,11,10,12), store:{savedState:sampleProfile}, fetchOverride:async (url) => {
        const p = new URL(url);
        if (p.searchParams.has('month') && failCalendar) return {ok:false,status:503,url,text:async()=>''};
    } });
    t.after(() => app.dom.window.close());
    const { doc, store } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    doc.querySelector('#tab-calendar').click();
    await waitFor(() => doc.querySelector('#calendar-status').textContent.includes('已從 SMS 載入'));
    const homeworkBefore = JSON.stringify(store.homeworkList);
    failCalendar = true;
    doc.querySelector('#calendar-refresh').click();
    await waitFor(() => /保留本次上一次資料/.test(doc.querySelector('[data-warning-group=calendar]')?.textContent || ''));
    assert.match(doc.querySelector('[data-warning-group=calendar]').textContent, /保留本次上一次資料/);
    assert.equal(doc.querySelector('#sync-info-button').dataset.warningLevel, 'error');
    assert.ok(doc.querySelector('.calendar-grid'));
    assert.equal(JSON.stringify(store.homeworkList), homeworkBefore);
    doc.querySelector('#calendar-quiz').click();
    await waitFor(() => /未能載入月曆/.test(doc.querySelector('[data-warning-group=calendar]')?.textContent || ''));
    assert.match(doc.querySelector('[data-warning-group=calendar]').textContent, /未能載入月曆/);
    assert.equal(doc.querySelector('.calendar-agenda'), null);
});

test('a late calendar response cannot replace the latest month or tab', async t => {
    let finishNovember;
    const app = makePopup({ now:new Date(2026,11,10,12), store:{savedState:sampleProfile}, fetchOverride:async (url) => {
        const p = new URL(url);
        if (p.pathname.endsWith('/detention-calendar.php') && p.searchParams.get('month') === '2026-11') {
            await new Promise(resolve => { finishNovember = resolve; });
            return {ok:true,status:200,url,text:async()=>calendarFixtures.detention('2026-11')};
        }
    } });
    t.after(() => app.dom.window.close());
    const { doc } = app;
    await waitFor(() => doc.querySelector('#sync-status').classList.contains('synced'));
    doc.querySelector('#tab-calendar').click();
    await waitFor(() => doc.querySelector('#calendar-status').textContent.includes('已從 SMS 載入'));
    doc.querySelector('#calendar-previous').click();
    await waitFor(() => typeof finishNovember === 'function');
    doc.querySelector('#calendar-next').click();
    await waitFor(() => doc.querySelector('#calendar-status').textContent.includes('本次開啟'));
    finishNovember();
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(doc.querySelector('#calendar-month').value, '2026-12');
    assert.match(doc.querySelector('.calendar-grid').getAttribute('aria-label'), /2026-12/);
    assert.equal(new URL(doc.querySelector('[data-warning-group=calendar] a').href).searchParams.get('month'), '2026-12');
});

test('existing Group and X storage values survive the long-name display update', async t => {
    const prior = {mathGroup:'Gp5',x1:'PHY',x2:'TH',x3:'ICT',dateFilter:'ALL',viewMode:'tabs',activeTab:'homework',theme:'light'};
    const completion = {'02/11/2026_Chinese Language_測試：中文作業_WCH':true};
    const app = makePopup({store:{savedState:prior,completedHomeworkMap:completion}});
    t.after(()=>app.dom.window.close());
    const {doc,store} = app;
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    const selected = id => doc.querySelector(`#${id}`).selectedOptions[0].textContent;
    assert.equal(selected('profile-math'),'Group 5');
    assert.equal(selected('profile-x1'),'Physics (LWY)');
    assert.equal(selected('profile-x2'),'THS (CLY)');
    assert.equal(selected('profile-x3'),'ICT (YMT)');
    assert.deepEqual(store.savedState,prior);
    assert.deepEqual(store.completedHomeworkMap,completion);
    assert.equal(doc.querySelector('#profile-math').value,'Gp5');
    assert.equal(doc.querySelector('#profile-x2').value,'TH');
    assert.match(doc.querySelector('#profile-summary-tag').textContent,/Group 5.*Physics \(LWY\).*THS \(CLY\).*ICT \(YMT\)/);
});

test('motion settings preview and save without altering profile, date or completion state', async t => {
    const oldState = { dateFilter:'ALL', mathGroup:'Gp6', x1:'PHY', x2:'CHEM', x3:'ICT',
        viewMode:'tabs', activeTab:'homework', theme:'dark', futureFlag:'retained' };
    const completion = { 'fictional-completion-id':true };
    const app = makePopup({ store: { savedState:oldState, completedHomeworkMap:completion } });
    t.after(() => app.dom.window.close());
    const { window:w, doc:d, store } = app;
    await waitFor(() => d.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(d.querySelector('#motion-style').value, 'glass');
    assert.equal(d.querySelector('#motion-speed').value, '1');
    assert.equal(d.documentElement.dataset.theme, 'dark');
    const animations = [], byElement = new WeakMap();
    w.Element.prototype.getAnimations = function() { return (byElement.get(this) || []).filter(a => !a.canceled); };
    w.Element.prototype.animate = function(frames, timing) {
        const animation = { id:'', canceled:false, cancel() { this.canceled = true; } };
        const list = byElement.get(this) || []; list.push(animation); byElement.set(this, list);
        animations.push({ element:this, frames, timing, animation });
        return animation;
    };
    change(w, d.querySelector('#motion-style'), 'slide');
    change(w, d.querySelector('#motion-speed'), '0');
    assert.equal(animations.at(-1).element.id, 'motion-preview-card');
    assert.equal(animations.at(-1).timing.duration, 520);
    assert.match(animations.at(-1).frames[0].transform, /translateX/);
    assert.equal(d.querySelector('#tab-homework').getAttribute('aria-selected'), 'true');
    change(w, d.querySelector('#motion-style'), 'off');
    assert.equal(d.querySelector('#motion-speed').disabled, true);
    assert.match(d.querySelector('#motion-status').textContent, /已關閉/);
    const count = animations.length;
    d.querySelector('#motion-preview-button').click();
    assert.equal(animations.length, count);
    await waitFor(() => store.savedState.motionStyle === 'off' && store.savedState.motionSpeed === 'slow');
    for (const key of ['dateFilter','mathGroup','x1','x2','x3','viewMode','activeTab','theme','futureFlag']) {
        assert.equal(store.savedState[key], oldState[key], `changed ${key}`);
    }
    assert.deepEqual(store.completedHomeworkMap, completion);
    change(w, d.querySelector('#motion-style'), 'fade');
    change(w, d.querySelector('#motion-speed'), '2');
    await waitFor(() => store.savedState.motionStyle === 'fade' && store.savedState.motionSpeed === 'fast');
    assert.equal(d.querySelector('#motion-speed').disabled, false);
    d.querySelector('#tab-reminders').click();
    assert.equal(animations.at(-1).element.id, 'reminders-section');
    assert.equal(animations.at(-1).timing.duration, 180);
    const previous = animations.at(-1).animation;
    d.querySelector('#tab-analysis').click();
    assert.equal(previous.canceled, true);
    assert.equal(animations.at(-1).element.id, 'analysis-section');
    assert.equal(d.querySelector('#analysis-section').hidden, false);
    assert.deepEqual(store.completedHomeworkMap, completion);
    assert.deepEqual(app.errors, []);
});

test('invalid stored motion values fall back without clearing other preferences', async t => {
    const app = makePopup({ store:{ savedState:{ motionStyle:'bogus', motionSpeed:'bad', theme:'dark', viewMode:'stacked' } } });
    t.after(() => app.dom.window.close());
    await waitFor(() => app.doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(app.doc.querySelector('#motion-style').value, 'glass');
    assert.equal(app.doc.querySelector('#motion-speed').value, '1');
    assert.equal(app.doc.documentElement.dataset.theme, 'dark');
    assert.equal(app.doc.querySelector('input[name="view-mode"][value="stacked"]').checked, true);
});


test('three-stop speed slider is accessible, saves string values on input, and preserves unrelated data', async t => {
    const saved = { motionStyle:'fade', motionSpeed:'slow', mathGroup:'ALL', x1:'ALL', x2:'ALL', x3:'ALL', futureFlag:'unchanged' };
    const completion = { 'fictional-completion-id':true };
    const app = makePopup({ store:{savedState:saved, completedHomeworkMap:completion} });
    t.after(() => app.dom.window.close());
    const { window:w, doc:d, store } = app;
    await waitFor(() => d.querySelector('#sync-status').classList.contains('synced'));
    const slider = d.querySelector('#motion-speed');
    assert.equal(slider.type, 'range');
    assert.equal(slider.min, '0'); assert.equal(slider.max, '2'); assert.equal(slider.step, '1');
    assert.equal(d.querySelector('label[for="motion-speed"]').textContent.includes('速度'), true);
    assert.equal(d.querySelector('.motion-speed-marks').textContent, '慢中快');
    for (const [position, speed, label, progress] of [['0','slow','慢','0%'], ['1','normal','中','50%'], ['2','fast','快','100%']]) {
        slider.value = position;
        slider.dispatchEvent(new w.Event('input', {bubbles:true}));
        slider.dispatchEvent(new w.Event('change', {bubbles:true}));
        await waitFor(() => store.savedState.motionSpeed === speed);
        assert.equal(slider.value, position);
        assert.equal(slider.getAttribute('aria-valuetext'), label);
        assert.equal(d.querySelector('#motion-speed-value').textContent, label);
        assert.equal(slider.style.getPropertyValue('--motion-progress'), progress);
    }
    assert.equal(store.savedState.motionStyle, 'fade');
    assert.equal(store.savedState.futureFlag, 'unchanged');
    assert.deepEqual(store.completedHomeworkMap, completion);
    assert.deepEqual(app.errors, []);
});

test('new default is Liquid Glass and medium without overwriting any existing animation preference', async t => {
    const fresh = makePopup({ store:{savedState:{futureFlag:'fictional'}} });
    t.after(() => fresh.dom.window.close());
    await waitFor(() => fresh.doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(fresh.doc.querySelector('#motion-style').value, 'glass');
    assert.equal(fresh.doc.querySelector('#motion-speed').value, '1');
    assert.equal(fresh.store.savedState.futureFlag, 'fictional');
    for (const style of ['glass','slide','fade','off']) {
        for (const [speed, position] of [['slow','0'],['normal','1'],['fast','2']]) {
            const prior = {motionStyle:style, motionSpeed:speed, futureFlag:'fictional'};
            const app = makePopup({store:{savedState:prior}});
            t.after(() => app.dom.window.close());
            await waitFor(() => app.doc.querySelector('#sync-status').classList.contains('synced'));
            assert.equal(app.doc.querySelector('#motion-style').value, style);
            assert.equal(app.doc.querySelector('#motion-speed').value, position);
            assert.equal(app.doc.querySelector('#motion-speed').disabled, style === 'off');
            assert.equal(app.store.savedState.motionStyle, style);
            assert.equal(app.store.savedState.motionSpeed, speed);
            assert.equal(app.store.savedState.futureFlag, 'fictional');
        }
    }
});

test('the combined inline panel opens and closes gently, reverses quickly, and keeps its controls live', async t => {
    const completion = {'fictional-completion-id':true};
    const app = makePopup({store:{savedState:{motionStyle:'slide', motionSpeed:'slow'}, completedHomeworkMap:completion}});
    t.after(() => app.dom.window.close());
    const {window:w, doc:d, store} = app;
    await waitFor(() => d.querySelector('#sync-status').classList.contains('synced'));
    const calls = [];
    w.Element.prototype.animate = function(frames, timing) {
        const listeners = {};
        const animation = {id:'', canceled:false, playState:'running',
            addEventListener(type, cb) { (listeners[type] ||= []).push(cb); },
            cancel() { this.canceled=true; this.playState='idle'; (listeners.cancel || []).forEach(cb => cb()); },
            finish() { this.playState='finished'; (listeners.finish || []).forEach(cb => cb()); }};
        calls.push({element:this, frames, timing, animation});
        return animation;
    };
    const details = d.querySelector('#date-accordion');
    const summary = details.querySelector('summary');
    const panel = d.querySelector('#quick-filter-panel');
    assert.equal(summary.getAttribute('aria-controls'), 'quick-filter-panel');
    assert.equal(summary.getAttribute('aria-expanded'), 'false');
    summary.click();
    assert.equal(details.open,true); assert.equal(summary.getAttribute('aria-expanded'),'true');
    assert.equal(panel.hasAttribute('inert'),false);
    assert.equal(calls.at(-1).element,panel); assert.equal(calls.at(-1).animation.id,'better-sms-ui-disclosure');
    assert.equal(calls.at(-1).timing.duration,520);
    assert.equal(calls.at(-1).frames[0].opacity,'0'); assert.equal(calls.at(-1).frames[1].opacity,'1');
    const first = calls.at(-1).animation;
    const select = d.querySelector('#profile-math');
    change(w, select, 'Gp2');
    await waitFor(() => store.savedState.mathGroup === 'Gp2');
    assert.deepEqual(store.completedHomeworkMap,completion);
    select.focus(); summary.click();
    assert.equal(first.canceled,true); assert.equal(summary.getAttribute('aria-expanded'),'false');
    assert.equal(details.open,true); assert.equal(panel.hasAttribute('inert'),true);
    assert.equal(panel.getAttribute('aria-hidden'),'true'); assert.equal(d.activeElement,summary);
    const closing = calls.at(-1).animation;
    summary.click();
    assert.equal(closing.canceled,true); assert.equal(details.open,true);
    assert.equal(panel.hasAttribute('inert'),false); assert.equal(summary.getAttribute('aria-expanded'),'true');
    const reopening = calls.at(-1).animation;
    closing.finish(); assert.equal(details.open,true, 'stale completion must not close a reopened menu');
    reopening.finish(); assert.equal(details.open,true); assert.equal(panel.hasAttribute('aria-hidden'),false);
    summary.click();
    const finalClose = calls.at(-1); assert.equal(finalClose.timing.duration,520);
    assert.equal(finalClose.frames[1].opacity,'0');
    finalClose.animation.finish();
    assert.equal(details.open,false); assert.equal(summary.getAttribute('aria-expanded'),'false');
    assert.equal(panel.hasAttribute('inert'),false); assert.equal(panel.hasAttribute('aria-hidden'),false);
    assert.deepEqual(store.completedHomeworkMap,completion);
    assert.deepEqual(app.errors, []);
});

test('combined panel remains usable when animations are off, reduced, or unsupported', async t => {
    const app = makePopup({store:{savedState:{motionStyle:'off', motionSpeed:'fast'}}});
    t.after(() => app.dom.window.close());
    const {window:w, doc:d} = app;
    await waitFor(() => d.querySelector('#sync-status').classList.contains('synced'));
    const details = d.querySelector('#date-accordion'), summary=details.querySelector('summary');
    let calls = 0;
    w.Element.prototype.animate = function() { calls++; throw new Error('simulated unsupported animation'); };
    summary.click(); assert.equal(details.open,true); summary.click(); assert.equal(details.open,false);
    assert.equal(calls,0);
    change(w,d.querySelector('#motion-style'),'slide');
    calls=0; w.matchMedia = () => ({matches:true});
    summary.click(); assert.equal(details.open,true); summary.click(); assert.equal(details.open,false);
    assert.equal(calls,0);
    w.matchMedia = () => ({matches:false});
    summary.click(); assert.equal(details.open,true); summary.click(); assert.equal(details.open,false);
    assert.equal(calls,2);
    assert.equal(d.querySelector('#quick-filter-panel').hasAttribute('inert'),false);
    assert.deepEqual(app.errors, []);
});


test('retired book setting maps to Liquid Glass while preserving speed, profile, future fields and completion records', async t => {
    const prior = {motionStyle:'book', motionSpeed:'slow', mathGroup:'ALL', x1:'ALL', x2:'ALL', x3:'ALL',
        theme:'dark', viewMode:'tabs', activeTab:'homework', futureFlag:'fictional-preserved'};
    const completion = {'fictional-completion-id':true};
    const app = makePopup({store:{savedState:prior, completedHomeworkMap:completion}});
    t.after(() => app.dom.window.close());
    const {window:w,doc:d,store}=app;
    await waitFor(() => d.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(d.querySelector('#motion-style').value,'glass');
    assert.equal(d.querySelector('#motion-speed').value,'0');
    assert.equal(d.documentElement.dataset.motionStyle,'glass');
    assert.equal(store.savedState.motionStyle,'book'); // Read-time mapping does not write merely on load.
    assert.deepEqual([...d.querySelector('#motion-style').options].map(option=>option.value),['glass','slide','fade','off']);
    assert.equal(d.querySelector('#motion-style option[value="book"]'),null);
    assert.deepEqual(store.completedHomeworkMap,completion);
    d.querySelector('#tab-reminders').click();
    await waitFor(() => store.savedState.activeTab==='reminders');
    assert.equal(store.savedState.motionStyle,'glass');
    assert.equal(store.savedState.motionSpeed,'slow');
    assert.equal(store.savedState.theme,'dark');
    assert.equal(store.savedState.futureFlag,'fictional-preserved');
    assert.deepEqual(store.completedHomeworkMap,completion);
    assert.deepEqual(app.errors,[]);
});

test('Liquid Glass setting produces its own preview and leaves menu and speed controls intact', async t => {
    const app=makePopup({store:{savedState:{motionStyle:'slide',motionSpeed:'normal'}}});
    t.after(() => app.dom.window.close());
    const {window:w,doc:d,store}=app;
    await waitFor(()=>d.querySelector('#sync-status').classList.contains('synced'));
    let preview;
    w.Element.prototype.getAnimations=function(){return [];};
    w.Element.prototype.animate=function(frames,timing){preview={element:this,frames,timing};return {id:'',cancel(){}};};
    change(w,d.querySelector('#motion-style'),'glass');
    await waitFor(()=>store.savedState.motionStyle==='glass');
    assert.equal(d.documentElement.dataset.motionStyle,'glass');
    assert.equal(d.querySelector('#motion-preview-frame').dataset.motionStyle,'glass');
    assert.equal(preview.element.id,'motion-preview-card');
    assert.equal(preview.frames.length,3);
    assert.equal(preview.timing.duration,320);
    assert.match(d.querySelector('#motion-status').textContent,/液態玻璃/);
    assert.equal(d.querySelector('#motion-speed').disabled,false);
    assert.ok(d.querySelector('#date-accordion'));
    assert.deepEqual(app.errors,[]);
});


test('glass date controls preserve date filtering, settings focus, and calendar month behavior', async t => {
    const app=makePopup({now:'2026-10-29T12:00:00',pickerLayout:true,store:{savedState:{dateFilter:'ALL',motionStyle:'slide',motionSpeed:'normal',futureFlag:'fictional-kept'}}});
    t.after(()=>app.dom.window.close());
    const {window:w,doc:d,store}=app;
    await waitFor(()=>d.querySelector('#sync-status').classList.contains('synced'));
    const panel=d.querySelector('#better-sms-date-picker');
    assert.equal(d.querySelector('#custom-date').hidden,true);
    d.querySelector('#date-accordion summary').click();
    d.querySelector('#custom-date-picker-trigger').click();
    assert.equal(panel.hidden,false);assert.equal(panel.getAttribute('aria-label'),'選擇日期');
    panel.querySelector('[data-date="2026-10-29"]').click();
    assert.equal(d.querySelector('#custom-date').value,'2026-10-29');
    assert.equal(store.savedState.dateFilter,'ALL','choosing a date must not apply the filter early');
    d.querySelector('#apply-custom-date').click();
    await waitFor(()=>store.savedState.dateFilter==='CUSTOM' && store.savedState.customDate==='2026-10-29');
    assert.equal(d.querySelector('#analysis-custom-date').value,'2026-10-29');
    assert.match(d.querySelector('#analysis-custom-date-picker-trigger').textContent,/2026年10月29日/);
    d.querySelector('#settings-button').click();assert.equal(d.querySelector('#settings-panel').hidden,false);
    d.querySelector('#fetch-from-date-picker-trigger').click();
    assert.equal(panel.hidden,false);assert.equal(d.querySelector('#settings-panel').hidden,false);
    panel.querySelector('[data-action="choose-month"]').click();
    assert.equal(d.querySelector('#settings-panel').hidden,false,'picker portal clicks must not dismiss settings');
    const focus=d.activeElement;focus.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    assert.equal(panel.hidden,true);assert.equal(d.querySelector('#settings-panel').hidden,false);
    assert.equal(d.activeElement.id,'fetch-from-date-picker-trigger');
    d.querySelector('#settings-close').click();
    d.querySelector('#tab-calendar').click();
    await waitFor(()=>d.querySelector('#calendar-content .calendar-grid'));
    const original=d.querySelector('#calendar-month').value;
    d.querySelector('#calendar-month-picker-trigger').click();
    const pick=original.endsWith('-11') ? '10' : '11';
    panel.querySelector(`[data-month="${Number(pick)}"]`).click();
    await waitFor(()=>d.querySelector('#calendar-month').value.endsWith(`-${pick}`) &&
        d.querySelector('#calendar-status').textContent.includes('已從 SMS 載入'));
    await waitFor(()=>!d.querySelector('#sync-status').classList.contains('syncing'));
    assert.match(d.querySelector('#calendar-month-picker-trigger').textContent,new RegExp(`${Number(pick)}月`));
    assert.equal(store.savedState.futureFlag,'fictional-kept');assert.deepEqual(app.errors,[]);
});


test('native date controls and saved data still load if picker enhancement is unsupported', async t => {
    const completion={'fictional-record':true};
    const app=makePopup({failDatePicker:true,store:{savedState:{dateFilter:'CUSTOM',customDate:'2026-10-29',fromDate:'2026-10-29',futureFlag:'fictional-kept'},completedHomeworkMap:completion}});
    t.after(()=>app.dom.window.close());
    await waitFor(()=>app.doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(app.doc.querySelector('#custom-date').hidden,false);
    assert.equal(app.doc.querySelector('#custom-date').value,'2026-10-29');
    assert.equal(app.doc.querySelector('#calendar-month').hidden,false);
    assert.equal(app.store.savedState.futureFlag,'fictional-kept');assert.deepEqual(app.store.completedHomeworkMap,completion);
    assert.deepEqual(app.errors,[]);
});


test('glass subject controls retain native selection, save a user choice and preserve other state', async t => {
    const completion={'fictional-completion':true};
    const app=makePopup({pickerLayout:true,store:{savedState:{mathGroup:'Gp1',x1:'ALL',x2:'ALL',x3:'ALL',futureFlag:'fictional-kept'},completedHomeworkMap:completion}});
    t.after(()=>app.dom.window.close());const {doc,store}=app;
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    const select=doc.querySelector('#profile-math'),trigger=doc.querySelector('#profile-math-glass-trigger');
    assert.equal(select.hidden,true);assert.equal(select.value,'Gp1');assert.match(trigger.textContent,/Group 1/);
    doc.querySelector('#date-accordion > summary').click();trigger.click();
    assert.equal(trigger.getAttribute('aria-expanded'),'true');
    doc.querySelector('#better-sms-subject-options [data-index="2"]').click();
    await waitFor(()=>store.savedState.mathGroup==='Gp2');
    assert.equal(select.value,'Gp2');assert.match(trigger.textContent,/Group 2/);
    assert.equal(store.savedState.futureFlag,'fictional-kept');assert.deepEqual(store.completedHomeworkMap,completion);
    trigger.click();doc.querySelector('#date-accordion > summary').click();
    assert.equal(trigger.getAttribute('aria-expanded'),'false');assert.equal(doc.querySelector('#better-sms-subject-picker').hidden,true);
    assert.deepEqual(app.errors,[]);
});

test('native subject controls and saved state remain usable if glass enhancement fails', async t => {
    const completion={'fictional-completion':true};
    const app=makePopup({failSubjectPicker:true,store:{savedState:{mathGroup:'Gp1',futureFlag:'fictional-kept'},completedHomeworkMap:completion}});
    t.after(()=>app.dom.window.close());const {window,doc,store}=app;
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    const select=doc.querySelector('#profile-math');assert.equal(select.hidden,false);assert.equal(select.value,'Gp1');
    change(window,select,'Gp2');await waitFor(()=>store.savedState.mathGroup==='Gp2');
    assert.equal(store.savedState.futureFlag,'fictional-kept');assert.deepEqual(store.completedHomeworkMap,completion);assert.deepEqual(app.errors,[]);
});

test('homework and reminder cards retain content and completion behavior with line icons', async t => {
    const app=makePopup();t.after(()=>app.dom.window.close());const {doc,store}=app;
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    const homework=doc.querySelector('#hw-list .hw-card'),checkbox=homework.querySelector('.hw-checkbox');
    assert.ok(homework.querySelector('.content'));assert.equal(homework.querySelectorAll('.card-line-icon').length,3);
    checkbox.click();await waitFor(()=>Object.values(store.completedHomeworkMap||{}).includes(true));
    assert.equal(homework.classList.contains('completed'),true);
    doc.querySelector('#tab-reminders').click();
    const reminder=doc.querySelector('#reminder-list .hw-card');
    assert.ok(reminder.querySelector('.content'));assert.equal(reminder.querySelectorAll('.card-line-icon').length,3);
    const before=Object.keys(store.completedHomeworkMap||{}).length;reminder.querySelector('.hw-checkbox').click();
    await waitFor(()=>Object.keys(store.completedHomeworkMap||{}).length>before);
    assert.equal(reminder.classList.contains('completed'),true);assert.deepEqual(app.errors,[]);
});

function fictionalTables(homeworkRows,reminderRows) {
    let index=0;
    return fixture.replace(/<tbody>[\s\S]*?<\/tbody>/g,()=>`<tbody>${(index++===0 ? homeworkRows : reminderRows).join('')}</tbody>`);
}
function fictionalRow(date,subject,content,minutes='10 分鐘') {
    return `<tr><td>${date}</td><td>1</td><td>${subject}</td><td>${content}</td><td>${minutes}</td><td>示例老師</td></tr>`;
}

test('completed homework sorts last while reminder order, badges and stored ticks remain intact', async t => {
    const app=makePopup({store:{savedState:sampleProfile}});t.after(()=>app.dom.window.close());
    const {doc,store,window:w}=app;
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    const hw=doc.querySelector('#hw-list .hw-card'),rem=doc.querySelector('#reminder-list .hw-card');
    const subjects=id=>[...doc.querySelectorAll(`#${id} .subject`)].map(x=>x.textContent);
    const before=subjects('hw-list'), reminderBefore=subjects('reminder-list');
    assert.equal(hw.querySelector('.completion-badge').hidden,true);
    hw.querySelector('.hw-checkbox').click();rem.querySelector('.hw-checkbox').click();
    assert.equal(hw.classList.contains('completed'),true);assert.equal(rem.classList.contains('completed'),true);
    assert.equal(hw.querySelector('.completion-badge').hidden,false);assert.equal(rem.querySelector('.completion-badge').hidden,false);
    assert.match(hw.querySelector('.completion-badge').textContent,/已完成/);
    assert.deepEqual(subjects('hw-list'),[...before.slice(1),before[0]]);
    assert.deepEqual(subjects('reminder-list'),reminderBefore);
    await waitFor(()=>Object.keys(store.completedHomeworkMap||{}).length===2);
    assert.equal(Object.keys(store.completedHomeworkMap).filter(id=>id.startsWith('reminder:')).length,1);
    change(w,doc.querySelector('#profile-x1'),'ECON');change(w,doc.querySelector('#profile-x1'),'PHY');
    assert.deepEqual(subjects('hw-list'),[...before.slice(1),before[0]]);
    const completed=doc.querySelector('#hw-list .hw-card.completed');
    assert.equal(completed.querySelector('.hw-checkbox').checked,true);
    assert.equal(doc.querySelector('#reminder-list .hw-card .hw-checkbox').checked,true);
    completed.querySelector('.hw-checkbox').click();
    assert.deepEqual(subjects('hw-list'),before);
    assert.equal(doc.querySelector('#hw-list .completion-badge').hidden,true);
    await waitFor(()=>Object.keys(store.completedHomeworkMap).length===1);
    assert.ok(Object.keys(store.completedHomeworkMap)[0].startsWith('reminder:'));
    assert.deepEqual(app.errors,[]);
});

test('compact sync details support hover, focus, click, Escape and clearly visible failure', async t => {
    let fail=false;
    const app=makePopup({fetchOverride:async url=>fail?{ok:false,status:503,url,text:async()=>''}:undefined});
    t.after(()=>app.dom.window.close());const {doc,window:w}=app;
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    const anchor=doc.querySelector('#sync-info-anchor'),trigger=doc.querySelector('#sync-info-button'),panel=doc.querySelector('#sync-details');
    assert.equal(panel.hidden,true);assert.equal(doc.querySelector('#sync-message').hidden,true);
    anchor.dispatchEvent(new w.Event('pointerenter'));assert.equal(panel.hidden,false);
    assert.match(panel.textContent,/最後更新.*載入範圍/s);assert.ok(panel.querySelector('#open-sms'));
    anchor.dispatchEvent(new w.Event('pointerleave'));assert.equal(panel.hidden,true);
    trigger.focus();assert.equal(panel.hidden,false);
    trigger.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    assert.equal(panel.hidden,true);trigger.click();assert.equal(panel.hidden,false);
    trigger.click();assert.equal(panel.hidden,true);
    fail=true;doc.querySelector('#refresh').click();
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('error'));
    assert.equal(doc.querySelector('#sync-info-button').dataset.status,'error');
    assert.equal(doc.querySelector('#sync-message').hidden,false);
    assert.match(doc.querySelector('#sync-message').textContent,/上次成功|503|失敗/);
    assert.equal(panel.hidden,true,'failure remains visible even with details closed');
    doc.querySelector('#custom-date').value='';doc.querySelector('#apply-custom-date').click();
    assert.match(doc.querySelector('#sync-message').textContent,/有效的指定日期/);
    assert.match(doc.querySelector('#sync-message').textContent,/上次成功|503|失敗/,'a validation warning must not mask the sync error');
    assert.deepEqual(app.errors,[]);
});

test('the green empty-reminder mark is restricted to successful, covered results and disappears during refresh or failure', async t => {
    let hold=false,fail=false,release;
    const html=fictionalTables([fictionalRow('02/11/2026','English','Fictional homework')],['<tr><td colspan="6">沒有提醒</td></tr>']);
    const app=makePopup({html,now:new Date(2026,10,2,10),store:{savedState:{fromDate:'2026-11-01',dateFilter:'ALL'}},
        fetchOverride:async url=>{
            if(hold) await new Promise(resolve=>{release=resolve;});
            if(fail) return {ok:false,status:503,url,text:async()=>''};
        }});t.after(()=>app.dom.window.close());const {doc}=app;
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(doc.querySelectorAll('#reminder-list .empty-reminder-icon').length,1);
    hold=true;doc.querySelector('#refresh').click();
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('syncing') && release);
    assert.equal(doc.querySelector('#reminder-list .empty-reminder-icon'),null);
    assert.match(doc.querySelector('#reminder-list').textContent,/正在同步/);
    hold=false;release();await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(doc.querySelectorAll('#reminder-list .empty-reminder-icon').length,1);
    fail=true;doc.querySelector('#refresh').click();await waitFor(()=>doc.querySelector('#sync-status').classList.contains('error'));
    assert.equal(doc.querySelector('#reminder-list .empty-reminder-icon'),null);
    assert.match(doc.querySelector('#reminder-list').textContent,/上次載入的資料/);
    assert.match(doc.querySelector('#sync-message').textContent,/上次成功資料/);
    assert.equal(doc.querySelector('#sync-message').hidden,false);
    assert.deepEqual(app.errors,[]);
});

test('no success mark is shown while first load is pending, even if an old empty cache exists', async t=>{
    const app=makePopup({deferFirst:true,now:new Date(2026,10,2,10),store:{recordsSchemaVersion:2,homeworkList:[],reminderList:[],
        isSynced:true,lastSyncError:'',lastUpdated:'fictional',sourceStartDate:'2026-11-01',savedState:{fromDate:'2026-11-01'}}});
    t.after(()=>app.dom.window.close());
    await waitFor(()=>app.doc.querySelector('#sync-status').classList.contains('syncing'));
    assert.equal(app.doc.querySelector('#reminder-list .empty-reminder-icon'),null);
    assert.match(app.doc.querySelector('#reminder-list').textContent,/正在同步/);
});

test('MCED and IAE appear in homework, reminders, pending-time analysis and monthly quizzes while dates still filter lists', async t=>{
    const rows=[fictionalRow('02/11/2026','MCED','Gp1 X3 fictional MCED homework','15 分鐘'),
        fictionalRow('03/11/2026','IAE','M1 X2 fictional IAE homework','25 分鐘')];
    const reminders=[fictionalRow('02/11/2026','MCED','X3 fictional MCED reminder','0 分鐘'),
        fictionalRow('03/11/2026','IAE','X2 fictional IAE reminder','0 分鐘')];
    const html=fictionalTables(rows,reminders);
    const app=makePopup({html,now:new Date(2026,10,2,10),store:{savedState:{...sampleProfile,fromDate:'2026-11-01'}},fetchOverride:async url=>{
        const p=new URL(url);if(!p.pathname.endsWith('exam-calendar.php'))return;
        const month=p.searchParams.get('month');
        return {ok:true,status:200,url,text:async()=>calendarFixtures.quiz(month,{events:[
            {day:2,subject:'MCED',title:'Fictional MCED quiz',category:'Quiz · X3',author:'Added by fictional'},
            {day:3,subject:'IAE',title:'Fictional IAE quiz',category:'Quiz · X2',author:'Added by fictional'}]})};
    }});t.after(()=>app.dom.window.close());
    const {doc,window:w,store}=app;await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(doc.querySelectorAll('#hw-list .hw-card').length,2);assert.equal(doc.querySelectorAll('#reminder-list .hw-card').length,2);
    for(const subject of ['MCED','IAE']) {assert.match(doc.querySelector('#hw-list').textContent,new RegExp(subject));assert.match(doc.querySelector('#reminder-list').textContent,new RegExp(subject));}
    doc.querySelector('#tab-analysis').click();assert.equal(doc.querySelector('#analysis-total').textContent,'40 分鐘');
    assert.equal(doc.querySelectorAll('#analysis-content .analysis-task').length,2);
    doc.querySelector('#tab-homework').click();doc.querySelector('#hw-list .hw-checkbox').click();
    doc.querySelector('#tab-analysis').click();assert.equal(doc.querySelector('#analysis-total').textContent,'25 分鐘');
    doc.querySelector('#tab-homework').click();doc.querySelector('#custom-date').value='2026-11-03';doc.querySelector('#apply-custom-date').click();
    await waitFor(()=>store.savedState.dateFilter==='CUSTOM' && store.savedState.customDate==='2026-11-03');
    assert.match(doc.querySelector('#hw-list').textContent,/IAE/);assert.doesNotMatch(doc.querySelector('#hw-list').textContent,/MCED/);
    assert.match(doc.querySelector('#reminder-list').textContent,/IAE/);assert.doesNotMatch(doc.querySelector('#reminder-list').textContent,/MCED/);
    change(w,doc.querySelector('#profile-math'),'Gp1');change(w,doc.querySelector('#profile-x2'),'BIO');
    assert.match(doc.querySelector('#hw-list').textContent,/IAE/);assert.match(doc.querySelector('#reminder-list').textContent,/IAE/);
    doc.querySelector('#tab-analysis').click();assert.equal(doc.querySelector('#analysis-total').textContent,'25 分鐘');
    doc.querySelector('#tab-calendar').click();await waitFor(()=>doc.querySelector('.calendar-grid'));
    doc.querySelector('#calendar-quiz').click();await waitFor(()=>doc.querySelector('.calendar-agenda'));
    assert.match(doc.querySelector('.calendar-agenda').textContent,/Fictional MCED quiz/);
    assert.match(doc.querySelector('.calendar-agenda').textContent,/Fictional IAE quiz/);
    assert.equal(doc.querySelector('#calendar-month').value,'2026-11','calendar follows its month, not the one-day homework filter');
    assert.deepEqual(app.errors,[]);
});

test('detention warnings and current-month SMS link live in the status panel; incomplete data is conspicuous', async t=>{
    let incomplete=false;
    const app=makePopup({now:new Date(2026,11,10,12),fetchOverride:async url=>{
        const p=new URL(url);if(!p.pathname.endsWith('detention-calendar.php'))return;
        const month=p.searchParams.get('month');
        const body=calendarFixtures.detention(month,incomplete?{statedTotal:1,cells:{3:'<div class="unrecognized">Fictional</div>'}}:{});
        return {ok:true,status:200,url,text:async()=>body};
    }});t.after(()=>app.dom.window.close());const {doc,window:w}=app;
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    doc.querySelector('#tab-calendar').click();await waitFor(()=>doc.querySelector('[data-warning-group=calendar]'));
    const trigger=doc.querySelector('#sync-info-button'),panel=doc.querySelector('#sync-details');
    assert.equal(panel.hidden,true);assert.equal(doc.querySelector('.calendar-warning-trigger'),null);
    assert.equal(doc.querySelector('.calendar-data-incomplete'),null);assert.equal(doc.querySelector('#sync-warning-indicator').hidden,false);
    trigger.focus();assert.equal(panel.hidden,false);assert.match(panel.textContent,/未經真實樣本驗證/);
    assert.equal(new URL(panel.querySelector('[data-warning-group=calendar] a').href).searchParams.get('month'),'2026-12');
    trigger.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert.equal(panel.hidden,true);
    incomplete=true;doc.querySelector('#calendar-previous').click();
    await waitFor(()=>doc.querySelector('#calendar-month').value==='2026-11' && /可能不完整/.test(doc.querySelector('[data-warning-group=calendar]')?.textContent || ''));
    assert.equal(doc.querySelector('.calendar-data-incomplete'),null);assert.equal(trigger.dataset.warningLevel,'error');
    assert.match(doc.querySelector('[data-warning-group=calendar]').textContent,/可能不完整/);
    assert.equal(new URL(doc.querySelector('[data-warning-group=calendar] a').href).searchParams.get('month'),'2026-11');
    assert.deepEqual(app.errors,[]);
});

test('glass motion dropdown keeps native values, keyboard selection, preview, speed, and native fallback', async t=>{
    const app=makePopup({pickerLayout:true,store:{savedState:{motionStyle:'fade',motionSpeed:'slow',futureFlag:'fictional'}}});
    t.after(()=>app.dom.window.close());const {doc,window:w,store}=app;
    // JSDOM has no canvas implementation; Chromium covers the real lens.
    w.HTMLCanvasElement.prototype.getContext=()=>null;
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    const select=doc.querySelector('#motion-style'),trigger=doc.querySelector('#motion-style-glass-trigger');
    assert.equal(select.hidden,true);assert.equal(select.value,'fade');assert.match(trigger.textContent,/柔和淡入/);
    assert.equal(trigger.getAttribute('role'),'combobox');assert.deepEqual([...select.options].map(o=>o.value),['glass','slide','fade','off']);
    doc.querySelector('#settings-button').click();trigger.focus();
    trigger.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
    trigger.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true}));
    trigger.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    await waitFor(()=>store.savedState.motionStyle==='glass');
    assert.equal(select.value,'glass');assert.match(trigger.textContent,/液態玻璃/);assert.equal(doc.querySelector('#settings-panel').hidden,false);
    assert.equal(store.savedState.motionSpeed,'slow');assert.equal(store.savedState.futureFlag,'fictional');
    trigger.click();doc.querySelector('#better-sms-subject-options [data-index="3"]').click();
    await waitFor(()=>store.savedState.motionStyle==='off');assert.equal(doc.querySelector('#motion-speed').disabled,true);
    const fallback=makePopup({failSubjectPicker:true,store:{savedState:{motionStyle:'fade',motionSpeed:'fast'}}});
    t.after(()=>fallback.dom.window.close());await waitFor(()=>fallback.doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(fallback.doc.querySelector('#motion-style').hidden,false);assert.equal(fallback.doc.querySelector('#motion-style').value,'fade');
    assert.equal(fallback.doc.querySelector('#motion-style-glass-trigger'),null);
    assert.ok(fallback.doc.querySelector('label[for="motion-style"]'));assert.deepEqual(app.errors,[]);assert.deepEqual(fallback.errors,[]);
});

test('one inline filter remains open outside and Escape closes it with focus restored', async t=>{
    const app=makePopup({store:{savedState:{motionStyle:'off'}}});t.after(()=>app.dom.window.close());
    const {doc,window:w}=app;await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    const date=doc.querySelector('#date-accordion'),summary=date.querySelector('summary');
    assert.ok(date.querySelector('#quick-filter-panel .date-content'));
    assert.ok(date.querySelector('#quick-filter-panel #profile-menu'));
    summary.click();assert.equal(date.open,true);
    doc.querySelector('#settings-button').dispatchEvent(new w.MouseEvent('pointerdown',{bubbles:true}));assert.equal(date.open,true);
    date.querySelector('.date-btn').focus();
    date.querySelector('.date-btn').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    assert.equal(date.open,false);assert.equal(doc.activeElement,summary);
});

test('status and detention details remain readable if compact popover enhancement is unavailable', async t=>{
    const app=makePopup({failCompactPopover:true,now:new Date(2026,11,10,12)});t.after(()=>app.dom.window.close());
    const d=app.doc;await waitFor(()=>d.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(d.querySelector('#brand-title-group').classList.contains('is-fallback'),true);
    assert.equal(d.querySelector('#brand-version-info').textContent,'BetterSMS 1.20.0');
    assert.equal(d.querySelector('#sync-details').hidden,false);assert.equal(d.querySelector('#sync-info-button').disabled,false);
    assert.equal(d.querySelector('#sync-info-button').getAttribute('aria-describedby'),'sync-details');
    assert.equal(d.querySelector('#sync-info-anchor').classList.contains('is-fallback'),true);
    d.querySelector('#tab-calendar').click();await waitFor(()=>d.querySelector('[data-warning-group=calendar]'));
    assert.equal(d.querySelector('.calendar-warning-trigger'),null);
    assert.match(d.querySelector('[data-warning-group=calendar]').textContent,/未經真實樣本驗證/);
    assert.equal(new URL(d.querySelector('[data-warning-group=calendar] a').href).searchParams.get('month'),'2026-12');
    assert.equal(d.querySelector('#sync-warning-indicator').hidden,false);
    assert.deepEqual(app.errors,[]);
});

test('version is a real immediate hover/focus popover, with click and Escape, not a native title or easter egg', async t=>{
    const app=makePopup();t.after(()=>app.dom.window.close());
    const {doc,window:w}=app;await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    const title=doc.querySelector('#brand-title'),anchor=doc.querySelector('#brand-title-group'),tip=doc.querySelector('#brand-version-info');
    assert.equal(title.textContent,'Better.SMS');assert.equal(title.getAttribute('title'),null);
    assert.equal(title.getAttribute('aria-label'),'BetterSMS 1.20.0');assert.equal(tip.textContent,'BetterSMS 1.20.0');
    assert.equal(tip.hidden,true);anchor.dispatchEvent(new w.Event('pointerenter'));assert.equal(tip.hidden,false);
    anchor.dispatchEvent(new w.Event('pointerleave'));assert.equal(tip.hidden,true);
    title.focus();assert.equal(tip.hidden,false);assert.equal(title.getAttribute('aria-expanded'),'true');
    title.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert.equal(tip.hidden,true);
    for(let n=0;n<12;n++)title.click();
    assert.equal(title.textContent,'Better.SMS');assert.equal(doc.querySelector('.author'),null);assert.deepEqual(app.errors,[]);
});

test('homework stable partition applies to stored completion and immediate changes without moving reminders', async t=>{
    const date='02/11/2026';
    const rows=[fictionalRow(date,'MCED','A'),fictionalRow(date,'IAE','B'),
        fictionalRow(date,'STEAM','C'),fictionalRow(date,'English','D')];
    const reminders=[fictionalRow(date,'MCED','R1'),fictionalRow(date,'IAE','R2')];
    const completed={[`${date}_IAE_B_示例老師`]:true,[`${date}_English_D_示例老師`]:true};
    const app=makePopup({html:fictionalTables(rows,reminders),now:'2026-11-02T12:00:00',
        store:{savedState:{motionStyle:'off',viewMode:'stacked'},completedHomeworkMap:completed}});
    t.after(()=>app.dom.window.close());const {doc,store}=app;
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    const contents=id=>[...doc.querySelectorAll(`#${id} .content`)].map(el=>el.textContent);
    const find=value=>[...doc.querySelectorAll('#hw-list .hw-card')].find(el=>el.querySelector('.content').textContent===value);
    assert.deepEqual(contents('hw-list'),['A','C','B','D']);
    assert.deepEqual(contents('reminder-list'),['R1','R2']);
    const c=find('C'), checkbox=c.querySelector('.hw-checkbox');checkbox.focus();doc.body.scrollTop=31;
    checkbox.click();assert.equal(doc.activeElement,checkbox);assert.equal(doc.body.scrollTop,31);
    assert.equal(find('C'),c,'reordering keeps the same live card and checkbox');
    assert.deepEqual(contents('hw-list'),['A','B','C','D']);
    assert.match(doc.querySelector('#homework-sort-status').textContent,/列表後方/);
    find('B').querySelector('.hw-checkbox').click();
    find('D').querySelector('.hw-checkbox').click();
    assert.deepEqual(contents('hw-list'),['A','B','D','C']);
    assert.match(doc.querySelector('#homework-sort-status').textContent,/未完成/);
    const firstReminder=doc.querySelector('#reminder-list .hw-checkbox');firstReminder.click();
    assert.deepEqual(contents('reminder-list'),['R1','R2']);
    await waitFor(()=>store.completedHomeworkMap?.[`${date}_STEAM_C_示例老師`]===true &&
        !store.completedHomeworkMap?.[`${date}_IAE_B_示例老師`] && !store.completedHomeworkMap?.[`${date}_English_D_示例老師`]);
    assert.deepEqual(app.errors,[]);
});

test('low performance mode persists, leaves selected motion and other saved data unchanged, and can be reversed', async t=>{
    const completion={'fictional-existing':true};
    const app=makePopup({store:{savedState:{motionStyle:'glass',motionSpeed:'slow',futureFlag:'fictional-kept'},completedHomeworkMap:completion}});
    t.after(()=>app.dom.window.close());const {doc,store,window:w}=app;
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(doc.querySelector('#low-performance').checked,false);
    assert.equal(doc.documentElement.dataset.lowPerformance,'false');
    let animations=0;w.Element.prototype.animate=function(){animations++;return{id:'',cancel(){}};};
    doc.querySelector('#low-performance').click();
    assert.equal(doc.documentElement.dataset.lowPerformance,'true');
    assert.equal(w.BetterSMSMotion.reducedMotion(),true);
    assert.equal(w.BetterSMSMotion.play(doc.querySelector('#motion-preview-card'),{style:'glass'}).played,false);
    assert.equal(w.BetterSMSMotion.playUI(doc.querySelector('#analysis-content')).played,false);
    assert.equal(animations,0);
    assert.match(doc.querySelector('#motion-status').textContent,/低性能模式已開啟/);
    assert.equal(doc.querySelector('#motion-style').value,'glass');assert.equal(doc.querySelector('#motion-speed').value,'0');
    await waitFor(()=>store.savedState.lowPerformance===true);
    assert.equal(store.savedState.motionStyle,'glass');assert.equal(store.savedState.motionSpeed,'slow');
    assert.equal(store.savedState.futureFlag,'fictional-kept');assert.deepEqual(store.completedHomeworkMap,completion);
    const reopened=makePopup({store:clone(store)});t.after(()=>reopened.dom.window.close());
    await waitFor(()=>reopened.doc.querySelector('#sync-status').classList.contains('synced'));
    assert.equal(reopened.doc.querySelector('#low-performance').checked,true);
    assert.equal(reopened.doc.documentElement.dataset.lowPerformance,'true');
    assert.equal(reopened.doc.querySelector('#motion-style').value,'glass');
    reopened.doc.querySelector('#low-performance').click();
    await waitFor(()=>reopened.store.savedState.lowPerformance===false);
    assert.equal(reopened.window.BetterSMSMotion.reducedMotion(),false);
    assert.equal(reopened.store.savedState.motionStyle,'glass');assert.equal(reopened.store.savedState.motionSpeed,'slow');
    assert.deepEqual(reopened.store.completedHomeworkMap,completion);
    assert.deepEqual(app.errors,[]);assert.deepEqual(reopened.errors,[]);
});

test('breadcrumb follows each page, pending homework, date filters and combined layout', async t=>{
    const date='02/11/2026', next='03/11/2026';
    const hw=[fictionalRow(date,'MCED','Fictional A'),fictionalRow(date,'IAE','Fictional B'),fictionalRow(next,'STEAM','Fictional C')];
    const reminders=[fictionalRow(date,'MCED','Reminder A'),fictionalRow(next,'IAE','Reminder B')];
    const done={[`${date}_IAE_Fictional B_示例老師`]:true};
    const app=makePopup({html:fictionalTables(hw,reminders),now:new Date(2026,10,2,10),
        store:{savedState:{fromDate:'2026-11-01',dateFilter:'ALL'},completedHomeworkMap:done}});
    t.after(()=>app.dom.window.close());const {doc,window:w}=app;
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    const header=doc.querySelector('.header');
    assert.ok(header.contains(doc.querySelector('#sync-info-button')));
    assert.ok(header.contains(doc.querySelector('#refresh')));
    assert.ok(doc.querySelector('.header-main').compareDocumentPosition(doc.querySelector('.sync-actions')) & w.Node.DOCUMENT_POSITION_FOLLOWING);
    const page=()=>doc.querySelector('#breadcrumb-page').textContent, count=()=>doc.querySelector('#total-count').textContent;
    assert.equal(page(),'功課');assert.equal(count(),'3 項');
    doc.querySelector('#tab-reminders').click();assert.equal(page(),'提醒');assert.equal(count(),'2 項');
    doc.querySelector('#tab-analysis').click();assert.equal(page(),'時間分析');assert.equal(count(),'2 項');
    assert.match(doc.querySelector('#total-count').getAttribute('aria-label'),/未完成.*2/);
    doc.querySelector('#tab-homework').click();
    [...doc.querySelectorAll('#hw-list .hw-card')].find(el=>el.textContent.includes('Fictional A')).querySelector('.hw-checkbox').click();
    doc.querySelector('#tab-analysis').click();assert.equal(count(),'1 項');
    doc.querySelector('#date-accordion .date-btn[data-date-filter="TODAY"]').click();
    assert.equal(page(),'時間分析');assert.equal(count(),'0 項');
    doc.querySelector('#tab-reminders').click();assert.equal(page(),'提醒');assert.equal(count(),'1 項');
    const stacked=doc.querySelector('input[name="view-mode"][value="stacked"]');
    stacked.checked=true;stacked.dispatchEvent(new w.Event('change',{bubbles:true}));doc.querySelector('#tab-homework').click();
    assert.equal(page(),'功課＋提醒');assert.equal(count(),'3 項');
    assert.deepEqual(app.errors,[]);
});

test('calendar breadcrumb uses the visible monthly kind and count, with unknown for missing or incomplete data', async t=>{
    let release;
    const event='<div class="student-detention-event"><span class="status-scheduled">Fictional detention</span></div>';
    const app=makePopup({now:new Date(2026,10,2,10),fetchOverride:async url=>{
        const p=new URL(url),month=p.searchParams.get('month');
        if(p.pathname.endsWith('detention-calendar.php')) {
            if(month==='2026-11') await new Promise(resolve=>{release=resolve;});
            const stated=month==='2026-12'?2:1;
            const body=calendarFixtures.detention(month,{statedTotal:stated,cells:{2:event}});
            return {ok:true,status:200,url,text:async()=>body};
        }
        if(p.pathname.endsWith('exam-calendar.php')) {
            const body=calendarFixtures.quiz(month,{events:[
                {day:2,subject:'MCED',title:'Fictional one',category:'Quiz · Core',author:'Added by fictional'},
                {day:3,subject:'IAE',title:'Fictional two',category:'Quiz · Core',author:'Added by fictional'},
                {day:4,subject:'Physics',title:'Fictional three',category:'Quiz · X3',author:'Added by fictional'}]});
            return {ok:true,status:200,url,text:async()=>body};
        }
    }});t.after(()=>app.dom.window.close());const {doc,window:w}=app;
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    const page=()=>doc.querySelector('#breadcrumb-page').textContent, count=()=>doc.querySelector('#total-count').textContent;
    doc.querySelector('#tab-calendar').click();
    assert.equal(page(),'月曆・留堂');assert.equal(count(),'--');assert.equal(doc.querySelector('#total-count').dataset.known,'false');
    await waitFor(()=>release);release();await waitFor(()=>count()==='1 項');
    assert.equal(doc.querySelector('#total-count').dataset.known,'true');
    doc.querySelector('#calendar-next').click();assert.equal(count(),'--');
    await waitFor(()=>/可能不完整/.test(doc.querySelector('[data-warning-group=calendar]')?.textContent || ''));assert.equal(count(),'--');
    assert.equal(doc.querySelector('.calendar-data-incomplete'),null);assert.equal(doc.querySelector('#sync-info-button').dataset.warningLevel,'error');
    assert.match(doc.querySelector('#total-count').getAttribute('aria-label'),/不完整/);
    doc.querySelector('#calendar-quiz').click();assert.equal(page(),'月曆・小測');assert.equal(count(),'--');
    await waitFor(()=>doc.querySelector('.calendar-agenda') && count()==='3 項');
    change(w,doc.querySelector('#profile-x3'),'ICT');assert.equal(count(),'2 項');
    assert.equal(doc.querySelectorAll('.calendar-agenda-item').length,2);
    assert.deepEqual(app.errors,[]);
});

test('calendar breadcrumb handles cache, failed refresh and late replies without reporting a false zero', async t=>{
    let delayDecember=true, releaseDecember, failNovember=false;
    const one='<div class="student-detention-event"><span class="status-scheduled">Fictional detention</span></div>';
    const app=makePopup({now:new Date(2026,10,2,10),fetchOverride:async url=>{
        const p=new URL(url);if(!p.pathname.endsWith('detention-calendar.php'))return;
        const month=p.searchParams.get('month');
        if(month==='2026-12' && delayDecember)await new Promise(resolve=>{releaseDecember=resolve;});
        if(month==='2026-12' || failNovember)return {ok:false,status:503,url,text:async()=>''};
        return {ok:true,status:200,url,text:async()=>calendarFixtures.detention(month,{statedTotal:1,cells:{2:one}})};
    }});t.after(()=>app.dom.window.close());const {doc}=app;
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    const count=()=>doc.querySelector('#total-count').textContent;
    doc.querySelector('#tab-calendar').click();assert.equal(count(),'--');await waitFor(()=>count()==='1 項');
    doc.querySelector('#calendar-next').click();assert.equal(count(),'--');await waitFor(()=>releaseDecember);
    doc.querySelector('#calendar-previous').click();assert.equal(count(),'1 項');
    releaseDecember();await new Promise(resolve=>setTimeout(resolve,30));
    assert.equal(doc.querySelector('#calendar-month').value,'2026-11');assert.equal(count(),'1 項');
    delayDecember=false;doc.querySelector('#calendar-next').click();assert.equal(count(),'--');
    await waitFor(()=>/未能載入月曆/.test(doc.querySelector('[data-warning-group=calendar]')?.textContent || ''));assert.equal(count(),'--');
    doc.querySelector('#calendar-previous').click();assert.equal(count(),'1 項');
    failNovember=true;doc.querySelector('#calendar-refresh').click();
    await waitFor(()=>/保留本次上一次資料/.test(doc.querySelector('[data-warning-group=calendar]')?.textContent || ''));
    assert.equal(count(),'1 項');assert.equal(doc.querySelector('#sync-info-button').dataset.warningLevel,'error');
    assert.deepEqual(app.errors,[]);
});

test('homework reordering animates the live selected and displaced cards, respects motion settings and never moves reminders', async t=>{
    const date='02/11/2026';
    const rows=[fictionalRow(date,'MCED','A'),fictionalRow(date,'IAE','B'),fictionalRow(date,'STEAM','C'),fictionalRow(date,'English','D')];
    const reminders=[fictionalRow(date,'MCED','R1'),fictionalRow(date,'IAE','R2')];
    const app=makePopup({html:fictionalTables(rows,reminders),now:'2026-11-02T12:00:00',
        store:{savedState:{motionStyle:'glass',motionSpeed:'slow'},completedHomeworkMap:{[`${date}_IAE_B_示例老師`]:true}}});
    t.after(()=>app.dom.window.close());const {doc,window:w}=app;
    await waitFor(()=>doc.querySelector('#sync-status').classList.contains('synced'));
    const originalRect=w.HTMLElement.prototype.getBoundingClientRect;
    w.HTMLElement.prototype.getBoundingClientRect=function(){
        if(this.classList.contains('hw-card')&&this.parentElement?.id==='hw-list'){
            const i=[...this.parentElement.children].indexOf(this), top=70+i*80;
            return {left:10,top,right:310,bottom:top+70,width:300,height:70};
        }
        return originalRect.call(this);
    };
    const calls=[];
    w.Element.prototype.getAnimations=function(){return calls.filter(x=>x.target===this&&!x.canceled);};
    doc.getAnimations=()=>calls.filter(x=>!x.canceled);
    w.Element.prototype.animate=function(frames,timing){
        const a={id:'',target:this,frames,timing,canceled:false,effect:{target:this},
            cancel(){this.canceled=true;},addEventListener(){}};
        calls.push(a);return a;
    };
    const order=()=>[...doc.querySelectorAll('#hw-list .content')].map(x=>x.textContent);
    const find=name=>[...doc.querySelectorAll('#hw-list .hw-card')].find(x=>x.querySelector('.content').textContent===name);
    assert.deepEqual(order(),['A','C','D','B']);
    const card=find('C'),checkbox=card.querySelector('input');checkbox.focus();doc.body.scrollTop=23;checkbox.click();
    assert.deepEqual(order(),['A','D','B','C']);assert.equal(find('C'),card);assert.equal(doc.activeElement,checkbox);assert.equal(doc.body.scrollTop,23);
    const moved=calls.filter(x=>x.id==='better-sms-ui-homework-reorder');
    assert.ok(moved.some(x=>x.target===card));assert.ok(moved.some(x=>x.target!==card));
    assert.ok(moved.every(x=>x.timing.duration===520&&x.frames[0].transform!==x.frames[1].transform));
    checkbox.click();assert.deepEqual(order(),['A','C','D','B']);assert.ok(moved.some(x=>x.canceled));
    assert.ok([...doc.querySelectorAll('#hw-list .hw-card')].every(el=>el.getAnimations().filter(a=>a.id==='better-sms-ui-homework-reorder').length<=1));
    const count=()=>calls.filter(x=>x.id==='better-sms-ui-homework-reorder').length;
    let before=count();doc.querySelector('#reminder-list .hw-checkbox').click();assert.equal(count(),before);
    assert.deepEqual([...doc.querySelectorAll('#reminder-list .content')].map(x=>x.textContent),['R1','R2']);
    change(w,doc.querySelector('#motion-style'),'off');before=count();checkbox.click();assert.equal(count(),before);
    change(w,doc.querySelector('#motion-style'),'glass');doc.querySelector('#low-performance').click();before=count();checkbox.click();assert.equal(count(),before);
    doc.querySelector('#low-performance').click();w.matchMedia=()=>({matches:true});before=count();checkbox.click();assert.equal(count(),before);
    assert.deepEqual(app.errors,[]);
});
