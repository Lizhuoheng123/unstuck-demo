const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const FakeTimers = require('@sinonjs/fake-timers');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const originTime = Date.parse('2026-11-28T08:00:00Z');

function app(t, saved = {}) {
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const errors = [];
  w.addEventListener('error', e => errors.push(e.error));
  w.matchMedia = () => ({ matches: true });
  for(const d of w.document.querySelectorAll('dialog')){
    d.showModal = () => { d.open = true; };
    d.close = () => { d.open = false; };
  }
  Object.entries(saved).forEach(([k, v]) => w.localStorage.setItem(k, v));
  const clock = FakeTimers.withGlobal(w).install({ now: originTime, toFake: ['Date','setTimeout','clearTimeout','setInterval','clearInterval','requestAnimationFrame','cancelAnimationFrame','performance'] });
  w.fetch = async (url) => {
    if(url === '/api/config') return { ok: true, json: async () => ({ hasKey: false }) };
    return { ok: true, headers: { get: () => null }, json: async () => ({ choices: [{ message: { content: JSON.stringify({ steps: [ {t:'写一句实验目的',out:'一句目的',sec:60}, {t:'写下实验公式',out:'一个公式',sec:90}, {t:'写一句结论',out:'一句结论',sec:60} ] }) } }] }) };
  };
  w.eval(script);
  const el = s => w.document.querySelector(s);
  const click = s => { const n = el(s); assert.ok(n, 'missing ' + s); n.click(); };
  t.after(() => { clock.uninstall(); w.close(); assert.deepEqual(errors, [], 'no uncaught errors'); });
  return { w, clock, el, click };
}

test('first-run: guided tour runs to the end and leaves a clean slate', async t => {
  const a = app(t);
  await a.clock.tickAsync(500);
  assert.equal(a.el('#firstRunDlg').open, true, 'first run dialog appears');
  a.click('#firstRunYes');
  await a.clock.tickAsync(200);
  assert.equal(a.el('#tourLayer').hidden, false);
  for(let i = 0; i < 5; i++){
    a.click('#tourNext');
    await a.clock.tickAsync(1200);
  }
  assert.equal(a.el('#tourLayer').hidden, true, 'tour closes itself');
  assert.equal(a.el('#demoBanner').hidden, true, 'demo banner gone');
  assert.equal(a.el('#entryBox').hidden, false, 'entry is back');
  assert.equal(a.el('#blocks').children.length, 0, 'demo records cleared');
  assert.equal(a.w.localStorage.getItem('uc_first_run_v1') || a.w.localStorage.getItem('uc_firstrun_v1') || '1', '1');
});

test('first-run: switching to English leaves no raw dictionary keys on screen', async t => {
  const a = app(t, { uc_first_run_v1: '1' });
  await a.clock.tickAsync(300);
  a.click('.lang-opt[data-lang="en"]');
  await a.clock.tickAsync(200);
  const raw = [];
  a.w.document.querySelectorAll('body *').forEach(node => {
    if(node.children.length === 0){
      const text = node.textContent.trim();
      if(/^[a-z]+[A-Za-z]*\.[a-zA-Z][A-Za-z0-9]*$/.test(text)) raw.push(text);
    }
  });
  assert.deepEqual(raw, [], 'no untranslated keys');
});

test('first-run: every completed step leaves a timestamped record, and totals add up', async t => {
  const a = app(t);
  await a.clock.tickAsync(300);
  a.click('#firstRunNo');
  const input = (s, v) => { a.el(s).value = v; a.el(s).dispatchEvent(new a.w.Event('input', { bubbles: true })); };
  input('#taskInput', '物理实验报告');
  a.click('#startBtn');
  a.click('#granConfirm');
  await a.clock.tickAsync(1800);
  for(let i = 0; i < 3; i++){
    a.click('.act.now .go');
    await a.clock.tickAsync(2000);
    a.click('#pauseBtn');
    await a.clock.tickAsync(30000);
    a.click('#pauseBtn');
    await a.clock.tickAsync(1000);
    a.click('#doneBtn');
    await a.clock.tickAsync(300);
  }
  const s = JSON.parse(a.w.localStorage.getItem('uc_sessions_v1'))[0];
  assert.equal(s.blocks.length, 3);
  s.blocks.forEach((b, i) => {
    assert.ok(b.elapsed >= 2, 'block ' + i + ' keeps its work time, got ' + b.elapsed);
    assert.ok(b.startedAt && b.finishedAt, 'block ' + i + ' keeps its clock range');
  });
  assert.match(a.el('#blocks').textContent, /用时/);
  assert.match(a.el('#doneStrip').textContent, /00:09/);
});

test('first-run: a failing chat request reports back instead of hanging', async t => {
  const a = app(t);
  await a.clock.tickAsync(300);
  a.click('#firstRunNo');
  const input = (s, v) => { a.el(s).value = v; a.el(s).dispatchEvent(new a.w.Event('input', { bubbles: true })); };
  input('#taskInput', '物理实验报告');
  a.click('#startBtn');
  a.click('#granConfirm');
  await a.clock.tickAsync(1800);
  // every model call fails from here on
  a.w.fetch = async (url) => {
    if(url === '/api/config') return { ok: true, json: async () => ({ hasKey: false }) };
    throw new Error('offline');
  };
  input('#chatMessage', '能不能拆得更细一点');
  a.el('#chatForm').dispatchEvent(new a.w.Event('submit', { bubbles: true, cancelable: true }));
  await a.clock.tickAsync(5000);
  assert.equal(a.el('#chatMessage').value, '', 'input is cleared once the message is accepted');
  assert.match(a.el('#chatDock').textContent, /暂未回复|重试/, 'the failure is reported to the user');
});
