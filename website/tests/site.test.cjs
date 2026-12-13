const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const root = path.resolve(__dirname, '../..');
const fromExtension = createRequire(path.join(root, 'extension/package.json'));
const { JSDOM } = fromExtension('jsdom');
const site = path.join(root, 'website');
const html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(site, 'script.js'), 'utf8');
const css = fs.readFileSync(path.join(site, 'styles.css'), 'utf8');

function page() {
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only' });
  dom.window.eval(script);
  return dom;
}

test('download calls to action point to GitHub latest release', () => {
  const { document } = page().window;
  const links = Array.from(document.querySelectorAll('a[href="https://github.com/ltfrtx/Better.SMS/releases/latest"]'));
  assert.ok(links.length >= 3);
  for (const link of links) {
    assert.equal(link.target, '_blank');
    assert.match(link.rel, /noopener/);
    assert.match(link.rel, /noreferrer/);
  }
  assert.match(document.querySelector('#install').textContent, /Source code \(zip\)/);
  assert.match(document.querySelector('#install').textContent, /extension/);
});

test('local resources, navigation anchors, and ids are valid', () => {
  const { document } = page().window;
  const ids = Array.from(document.querySelectorAll('[id]'), node => node.id);
  assert.equal(new Set(ids).size, ids.length, 'ids must be unique');
  for (const link of document.querySelectorAll('a[href^="#"]')) {
    assert.ok(document.getElementById(link.getAttribute('href').slice(1)), link.outerHTML);
  }
  for (const resource of document.querySelectorAll('script[src], link[rel="stylesheet"], link[rel="icon"], img[src]')) {
    const url = resource.getAttribute('src') || resource.getAttribute('href');
    assert.ok(!/^(?:https?:)?\/\//.test(url), `resource is not local: ${url}`);
    assert.ok(fs.existsSync(path.join(site, url)), `missing resource: ${url}`);
  }
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /max-width:520px/);
});

test('demo tabs support clicks and keyboard without leaving stale selection', () => {
  const { document, KeyboardEvent } = page().window;
  const homework = document.getElementById('tab-homework');
  const reminders = document.getElementById('tab-reminders');
  const homeworkPanel = document.getElementById('demo-homework');
  const remindersPanel = document.getElementById('demo-reminders');
  assert.equal(homework.getAttribute('aria-selected'), 'true');
  assert.equal(homeworkPanel.hidden, false);
  assert.equal(remindersPanel.hidden, true);
  reminders.click();
  assert.equal(reminders.getAttribute('aria-selected'), 'true');
  assert.equal(homework.getAttribute('aria-selected'), 'false');
  assert.equal(homeworkPanel.hidden, true);
  assert.equal(remindersPanel.hidden, false);
  reminders.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  assert.equal(document.activeElement, homework);
  assert.equal(homework.getAttribute('aria-selected'), 'true');
  assert.equal(homeworkPanel.hidden, false);
  assert.equal(remindersPanel.hidden, true);
});

test('demo counts update independently and reset when unchecked', () => {
  const { document } = page().window;
  const panels = ['demo-homework', 'demo-reminders'].map(id => document.getElementById(id));
  const counts = panels.map(panel => document.querySelector(`[data-count-for="${panel.id}"]`));
  const boxes = panels[0].querySelectorAll('.task-check');
  assert.equal(counts[0].textContent, '2 項');
  boxes[0].click();
  assert.equal(counts[0].textContent, '1 項');
  assert.equal(counts[1].textContent, '2 項');
  boxes[1].click();
  assert.equal(counts[0].textContent, '0 項');
  boxes[0].click();
  assert.equal(counts[0].textContent, '1 項');
});
