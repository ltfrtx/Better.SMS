const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('jsdom');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'popup.html'), 'utf8');
const backgroundCode = fs.readFileSync(path.join(root, 'tutorial-background.js'), 'utf8');
const tutorialCode = fs.readFileSync(path.join(root, 'tutorial.js'), 'utf8');
const KEY = 'betterSmsTutorialV1';
const MESSAGE = 'BETTER_SMS_TUTORIAL_DISMISS_V1';
const clone = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setImmediate(resolve));
async function until(predicate) {
    for (let i = 0; i < 30; i++) { if (predicate()) return; await tick(); }
    throw new Error('Timed out waiting for tutorial state');
}

function background(initial = {}, { delayGet = false } = {}) {
    const store = clone(initial), writes = [];
    let installed, listener, releaseGet;
    const chrome = {
        runtime: {
            lastError: null,
            onInstalled: { addListener(fn) { installed = fn; } },
            onMessage: { addListener(fn) { listener = fn; } }
        },
        storage: { local: {
            get(keys, cb) {
                const values = {};
                for (const key of keys) if (Object.hasOwn(store, key)) values[key] = clone(store[key]);
                if (delayGet) releaseGet = () => queueMicrotask(() => cb(values));
                else queueMicrotask(() => cb(values));
            },
            set(values, cb) {
                writes.push(clone(values)); Object.assign(store, clone(values));
                queueMicrotask(cb);
            }
        } }
    };
    vm.runInNewContext(backgroundCode, { chrome, console, Promise }, { filename: 'tutorial-background.js' });
    return { store, writes, installed, listener, release: () => releaseGet() };
}

function popup(initial = {}, options = {}) {
    const consoleErrors = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', error => consoleErrors.push(error));
    const dom = new JSDOM(html, { url: 'https://extension.test/popup.html', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
    const { window } = dom, store = clone(initial), writes = [], listeners = [];
    let releaseGet;
    const local = {
        get(keys, cb) {
            const values = {};
            for (const key of keys) if (Object.hasOwn(store, key)) values[key] = clone(store[key]);
            if (options.delayGet) releaseGet = () => queueMicrotask(() => cb(values));
            else queueMicrotask(() => cb(values));
        },
        set(values, cb) {
            const changes = {};
            for (const [key, value] of Object.entries(values)) {
                changes[key] = { oldValue: store[key], newValue: clone(value) };
                store[key] = clone(value);
            }
            writes.push(clone(values));
            queueMicrotask(() => { listeners.forEach(fn => fn(changes, 'local')); if (cb) cb(); });
        }
    };
    window.chrome = {
        runtime: {
            lastError: null,
            sendMessage(message, cb) {
                assert.equal(message.type, MESSAGE);
                local.set({ [KEY]: 'done' }, () => cb({ ok: true }));
            }
        },
        storage: { local, onChanged: { addListener(fn) { listeners.push(fn); } } }
    };
    window.eval(tutorialCode);
    return { dom, window, doc: window.document, store, writes, consoleErrors,
        release: () => releaseGet(),
        notify(key, value) { store[key] = value; listeners.forEach(fn => fn({ [key]: { newValue: value } }, 'local')); }
    };
}

test('install and update events distinguish fresh installs even with empty existing storage', async () => {
    const fresh = background(); fresh.installed({ reason: 'install' });
    await until(() => fresh.store[KEY] === 'pending');
    const updated = background(); updated.installed({ reason: 'update', previousVersion: '1.10.1' });
    await until(() => updated.store[KEY] === 'done');
    const continued = background({ [KEY]: 'pending' }); continued.installed({ reason: 'update' });
    await tick(); await tick();
    assert.equal(continued.store[KEY], 'pending');
    assert.deepEqual(continued.writes, []);
    const browserUpdate = background(); browserUpdate.installed({ reason: 'chrome_update' });
    await tick(); assert.equal(Object.hasOwn(browserUpdate.store, KEY), false);
});

test('early manual dismissal is serialized behind the pending install write', async () => {
    const b = background({}, { delayGet: true });
    b.installed({ reason: 'install' });
    let result;
    assert.equal(b.listener({ type: MESSAGE }, {}, response => { result = response; }), true);
    b.release();
    await until(() => !!result);
    assert.equal(result.ok, true);
    assert.deepEqual(b.writes.map(value => value[KEY]), ['pending', 'done']);
    assert.equal(b.store[KEY], 'done');
});

test('first tutorial supports next, back and synthetic practice without changing records', async t => {
    const initial = { [KEY]: 'pending', savedState: { theme: 'dark', dateFilter: 'TODAY' }, completedHomeworkMap: { 'fictional-record': true }, homeworkList: [{ content: 'synthetic' }] };
    const p = popup(initial); t.after(() => p.dom.window.close());
    await until(() => !p.doc.querySelector('#tutorial-layer').hidden);
    assert.match(p.doc.querySelector('#tutorial-title').textContent, /歡迎/);
    assert.equal(p.doc.querySelector('#settings-button').hasAttribute('inert'), true);
    p.doc.querySelector('#tutorial-next').click();
    assert.match(p.doc.querySelector('#tutorial-progress').textContent, /第 2 步/);
    assert.equal(p.doc.querySelector('#tutorial-layer').dataset.guideTarget, '.sync-actions');
    p.doc.querySelector('#tutorial-previous').click();
    assert.match(p.doc.querySelector('#tutorial-progress').textContent, /第 1 步/);
    p.doc.querySelector('#tutorial-next').click(); p.doc.querySelector('#tutorial-next').click();
    assert.equal(p.doc.querySelector('#tutorial-example').hidden, false);
    p.doc.querySelector('#tutorial-demo-check').click();
    assert.equal(p.doc.querySelector('#tutorial-demo-check').checked, true);
    assert.deepEqual(p.store.completedHomeworkMap, initial.completedHomeworkMap);
    assert.deepEqual(p.store.savedState, initial.savedState);
    assert.deepEqual(p.store.homeworkList, initial.homeworkList);
    assert.deepEqual(p.writes, []);
    p.doc.querySelector('#tutorial-skip').click();
    await until(() => p.store[KEY] === 'done');
    assert.equal(p.doc.querySelector('#tutorial-layer').hidden, true);
    assert.equal(p.doc.querySelector('#settings-button').hasAttribute('inert'), false);
    assert.deepEqual(p.writes, [{ [KEY]: 'done' }]);
    assert.deepEqual(p.consoleErrors, []);
});

test('existing install stays hidden, replay works, final step and Escape close it', async t => {
    const p = popup({ [KEY]: 'done', savedState: { theme: 'light' } }); t.after(() => p.dom.window.close());
    await tick(); assert.equal(p.doc.querySelector('#tutorial-layer').hidden, true);
    p.doc.querySelector('#settings-panel').hidden = false;
    p.doc.querySelector('#tutorial-replay').click();
    assert.equal(p.doc.querySelector('#settings-panel').hidden, true);
    assert.equal(p.doc.querySelector('#tutorial-layer').hidden, false);
    for (let i = 0; i < 5; i++) p.doc.querySelector('#tutorial-next').click();
    assert.match(p.doc.querySelector('#tutorial-progress').textContent, /第 6 步/);
    assert.equal(p.doc.querySelector('#tutorial-next').textContent, '開始使用');
    p.doc.querySelector('#tutorial-next').click();
    await tick(); assert.equal(p.doc.querySelector('#tutorial-layer').hidden, true);
    p.doc.querySelector('#tutorial-replay').click();
    p.doc.querySelector('#tutorial-card').dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tick(); assert.equal(p.doc.querySelector('#tutorial-layer').hidden, true);
    assert.equal(p.store[KEY], 'done');
});

test('a late installation write opens the tutorial only once despite an earlier empty read', async t => {
    const p = popup({}, { delayGet: true }); t.after(() => p.dom.window.close());
    p.notify(KEY, 'pending');
    assert.equal(p.doc.querySelector('#tutorial-layer').hidden, false);
    p.release(); await tick();
    p.doc.querySelector('#tutorial-skip').click(); await tick();
    p.notify(KEY, 'pending');
    assert.equal(p.doc.querySelector('#tutorial-layer').hidden, true);
});

test('modal keyboard focus wraps and returns to settings after replay', async t => {
    const p = popup({ [KEY]: 'done' }); t.after(() => p.dom.window.close()); await tick();
    p.doc.querySelector('#settings-panel').hidden = false;
    p.doc.querySelector('#tutorial-replay').click();
    const last = p.doc.querySelector('#tutorial-next'); last.focus();
    last.dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    assert.equal(p.doc.activeElement, p.doc.querySelector('#tutorial-skip'));
    p.doc.querySelector('#tutorial-skip').click();
    assert.equal(p.doc.activeElement, p.doc.querySelector('#settings-button'));
});


test('tutorial describes the existing stacked layout without suggesting hidden reminder tabs', async t => {
    const p = popup({ [KEY]: 'pending' }); t.after(() => p.dom.window.close());
    await until(() => !p.doc.querySelector('#tutorial-layer').hidden);
    p.doc.querySelector('#tab-reminders').hidden = true;
    p.doc.querySelector('#tutorial-next').click(); p.doc.querySelector('#tutorial-next').click();
    assert.match(p.doc.querySelector('#tutorial-description').textContent, /功課＋提醒/);
    assert.doesNotMatch(p.doc.querySelector('#tutorial-description').textContent, /切換「功課」或「提醒」/);
});
