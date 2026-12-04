// Run with Node.js, jsdom and @sinonjs/fake-timers. No model/network calls.
// This exercises the actual inline app and its DOM events, not a copied timer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const FakeTimers = require('@sinonjs/fake-timers');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const originTime = Date.parse('2026-11-28T08:00:00Z');

function app(t, saved = {}, respond) {
  const dom = new JSDOM(html, {
    url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true
  });
  const w = dom.window;
  const errors = [];
  w.addEventListener('error', e => errors.push(e.error));
  w.matchMedia = () => ({ matches: true });
  w.confirm = () => true;
  for(const dialog of w.document.querySelectorAll('dialog')){
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
  }
  Object.entries(saved).forEach(([k, v]) => w.localStorage.setItem(k, v));
  const clock = FakeTimers.withGlobal(w).install({
    now: originTime,
    toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
      'requestAnimationFrame', 'cancelAnimationFrame', 'performance']
  });
  let requests = 0;
  const calls = [];
  w.fetch = async (url, settings) => {
    if(url === '/api/config') return { ok: true, json: async () => ({ hasKey: false }) };
    requests++;
    const messages = JSON.parse(settings.body).messages;
    calls.push(messages);
    const fixture = { steps: [
        { t: '写一句实验目的', out: '一句目的', sec: 60 },
        { t: '写下实验公式', out: '一个公式', sec: 90 },
        { t: '写一句结论', out: '一句结论', sec: 60 }
      ] };
    const result = respond ? await respond(messages, fixture) : fixture;
    if(!result) return {ok:false, status:503, text:async () => 'Unavailable'};
    return { ok: true, headers: { get: () => null }, json: async () => ({
      choices: [{ message: { content: JSON.stringify(result) } }]
    }) };
  };
  w.eval(script);
  const el = selector => w.document.querySelector(selector);
  const click = selector => {
    const node = el(selector);
    assert.ok(node, `Missing control ${selector}`);
    assert.ok(!node.disabled, `Disabled control ${selector}`);
    node.click();
  };
  const input = (selector, value) => {
    el(selector).value = value;
    el(selector).dispatchEvent(new w.Event('input', { bubbles: true }));
  };
  const snapshot = () => Object.fromEntries(Object.keys(w.localStorage).map(k => [k, w.localStorage.getItem(k)]));
  const sessions = () => JSON.parse(w.localStorage.getItem('uc_sessions_v1') || '[]');
  const active = () => sessions().find(s => s.id === w.localStorage.getItem('uc_active_v1'));
  const begin = async (task = '物理实验报告', material = '') => {
    input('#taskInput', task);
    input('#matInput', material);
    click('#startBtn');
    click('#granConfirm');
    await clock.tickAsync(1600);
    assert.equal(el('#thinking').hidden, true);
    assert.equal(w.document.querySelectorAll('.act').length, 3);
  };
  t.after(() => {
    clock.uninstall();
    w.close();
    assert.deepEqual(errors, [], 'No uncaught app errors');
  });
  return { w, clock, el, click, input, snapshot, sessions, active, begin, calls, requests: () => requests };
}

test('pause freezes a step; repeated resumes exclude every break, including fractions', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(5400);
  a.click('#pauseBtn');
  const start = a.active().actions[0].startedAt;
  assert.equal(a.active().elapsedMs, 5400);
  assert.equal(a.el('#clock').textContent, '00:05');
  assert.equal(a.el('#pauseBtn').textContent, '继续任务');
  assert.ok(a.el('#doneBtn').disabled);
  assert.ok(a.el('#stuckBtn').disabled);
  assert.ok(a.el('#rebuild').disabled);
  await a.clock.tickAsync(60000);
  assert.equal(a.el('#clock').textContent, '00:05');
  a.click('#pauseBtn');
  await a.clock.tickAsync(3600);
  a.click('#pauseBtn');
  assert.equal(a.active().elapsedMs, 9000);
  await a.clock.tickAsync(30000);
  a.click('#pauseBtn');
  await a.clock.tickAsync(2000);
  a.click('#doneBtn');
  await a.clock.tickAsync(250);
  const s = a.active();
  assert.equal(s.actions[0].duration, 11);
  assert.equal(s.actions[0].startedAt, start);
  assert.equal(s.actions[0].finishedAt - start, 101000);
  assert.equal(s.blocks[0].elapsed, 11);
  assert.equal(s.done, 1);
  assert.match(a.el('#blocks').textContent, /00:11/);
});

test('pause preserves completed outputs, materials, edited steps and current position', async t => {
  const a = app(t);
  await a.begin('实验报告', '一、实验目的\n二、实验原理\n三、实验结论');
  a.click('.act.now .go');
  await a.clock.tickAsync(2000);
  a.click('#doneBtn');
  a.click('[data-act="edit"]');
  a.el('.act.now .txt').textContent = '我自己修改的公式步骤';
  a.el('.act.now .txt').dispatchEvent(new a.w.Event('blur'));
  a.click('.act.now .go');
  await a.clock.tickAsync(3200);
  const record = a.el('#slots').innerHTML;
  a.click('#pauseBtn');
  const before = a.active();
  await a.clock.tickAsync(10000);
  assert.equal(a.el('#slots').innerHTML, record);
  assert.equal(before.cursor, 1);
  assert.equal(before.done, 1);
  assert.equal(before.actions[1].t, '我自己修改的公式步骤');
  a.click('#newTaskBtn');
  a.input('#taskInput', '另一件事');
  a.click(`[data-id="${before.id}"] .sess-open`);
  assert.equal(a.el('#slots').innerHTML, record);
  assert.equal(a.el('#clock').textContent, '00:03');
  const restored = a.active();
  for(const key of ['actions', 'blocks', 'material', 'outline', 'cursor', 'slotCursor', 'done']) {
    assert.deepEqual(restored[key], before[key], `Preserved ${key}`);
  }
});

test('paused task survives a reload and resumes without counting time away', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(4800);
  a.click('#pauseBtn');
  const before = a.active();
  const b = app(t, a.snapshot());
  assert.equal(b.el('#pauseBtn').textContent, '继续任务');
  await b.clock.tickAsync(120000);
  assert.equal(b.el('#clock').textContent, '00:04');
  b.click('#pauseBtn');
  await b.clock.tickAsync(2200);
  b.click('#doneBtn');
  await b.clock.tickAsync(250);
  assert.equal(b.active().actions[0].duration, 7);
  assert.equal(b.active().actions[0].startedAt, before.actions[0].startedAt);
});

test('reload while running becomes paused and preserves unsaved partial seconds', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(2450);
  a.w.dispatchEvent(new a.w.Event('beforeunload'));
  const b = app(t, a.snapshot());
  assert.equal(b.el('#pauseBtn').textContent, '继续任务');
  await b.clock.tickAsync(30000);
  b.click('#pauseBtn');
  await b.clock.tickAsync(550);
  b.click('#doneBtn');
  await b.clock.tickAsync(250);
  assert.equal(b.active().actions[0].duration, 3);
});

test('pausing one task does not stop another background task', async t => {
  const a = app(t);
  await a.begin('任务 A');
  a.click('.act.now .go');
  await a.clock.tickAsync(2000);
  a.click('#newTaskBtn');
  const idA = a.sessions().find(s => s.task === '任务 A').id;
  await a.begin('任务 B');
  a.click('.act.now .go');
  await a.clock.tickAsync(1000);
  a.click('#pauseBtn');
  const idB = a.active().id;
  const elapsedA = a.sessions().find(s => s.id === idA).elapsedMs;
  await a.clock.tickAsync(8000);
  a.click(`[data-id="${idA}"] .sess-open`);
  assert.equal(a.active().elapsedMs, elapsedA + 8000);
  assert.equal(a.el('#pauseBtn').textContent, '暂停任务');
  a.click(`[data-id="${idB}"] .sess-open`);
  assert.equal(a.el('#pauseBtn').textContent, '继续任务');
  assert.equal(a.el('#clock').textContent, '00:01');
});

test('language changes on the first paused step keep content and do not call the model', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(2000);
  a.click('#pauseBtn');
  const before = a.active();
  const requests = a.requests();
  a.click('[data-lang="en"]');
  await a.clock.tickAsync(5000);
  assert.equal(a.el('#pauseBtn').textContent, 'Resume task');
  assert.match(a.el('#timerStatus').textContent, /Paused/);
  assert.equal(a.requests(), requests);
  assert.deepEqual(a.active().actions, before.actions);
  assert.equal(a.el('#clock').textContent, '00:02');
  a.click('[data-lang="zh"]');
  assert.equal(a.el('#pauseBtn').textContent, '继续任务');
});

test('Stuck hands the step to a subtask and leaves the original paused with its work time', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(3000);
  a.click('#pauseBtn');
  await a.clock.tickAsync(10000);
  a.click('#pauseBtn');
  await a.clock.tickAsync(2000);
  const parentId = a.w.localStorage.getItem('uc_active_v1');
  a.click('#stuckBtn');
  assert.equal(a.el('#stuckDlg').hidden, false, 'stuck opens the reason dialog');
  a.click('#stuckOk');
  await a.clock.tickAsync(50);
  assert.equal(a.el('#stuckDlg').hidden, true);

  // The stuck step becomes its own task in the same group; the original is kept, paused.
  const parent = a.sessions().find(s => s.id === parentId);
  const child = a.active();
  assert.notEqual(child.id, parentId, 'stuck switches to a new task');
  assert.equal(child.task, '写一句实验目的');
  assert.equal(child.groupId, parent.groupId);
  assert.equal(parent.paused, true);
  assert.equal(parent.elapsed, 5, 'the original keeps its active work time');

  // It goes through the normal breakdown flow and starts from zero.
  assert.equal(a.el('#granDlg').open, true, 'the subtask still picks its granularity');
  a.click('#granConfirm');
  await a.clock.tickAsync(2000);
  assert.equal(a.active().actions.length, 3);
  assert.equal(a.el('#clock').textContent, '00:00');
  a.click('.act.now .go');
  await a.clock.tickAsync(1000);
  a.click('#doneBtn');
  await a.clock.tickAsync(250);
  assert.equal(a.active().actions[0].duration, 1);
  assert.equal(a.sessions().find(s => s.id === parentId).elapsed, 5);
});

test('completed task sums active time across all steps', async t => {
  const a = app(t);
  await a.begin();
  for(let i = 0; i < 3; i++) {
    a.click('.act.now .go');
    await a.clock.tickAsync(2000);
    a.click('#pauseBtn');
    await a.clock.tickAsync(10000);
    a.click('#pauseBtn');
    await a.clock.tickAsync(1000);
    a.click('#doneBtn');
    await a.clock.tickAsync(250);
  }
  assert.match(a.el('#doneStrip').textContent, /00:09/);
  assert.equal(a.active().done, 3);
  assert.equal(a.active().paused, false);
  assert.ok(!a.el('#live').classList.contains('on'));
});

test('older saved tasks resume from saved elapsed time without counting offline time', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(4000);
  a.w.dispatchEvent(new a.w.Event('beforeunload'));
  const saved = a.snapshot();
  const sessions = JSON.parse(saved.uc_sessions_v1);
  delete sessions[0].paused;
  delete sessions[0].elapsedMs;
  delete sessions[0].actions[0].activeMs;
  saved.uc_sessions_v1 = JSON.stringify(sessions);
  const b = app(t, saved);
  assert.equal(b.el('#pauseBtn').textContent, '继续任务');
  await b.clock.tickAsync(3600000);
  b.click('#pauseBtn');
  await b.clock.tickAsync(2000);
  b.click('#doneBtn');
  await b.clock.tickAsync(250);
  assert.equal(b.active().actions[0].duration, 6);
});

test('pause cancels pending auto-demo completion, even after immediately resuming', async t => {
  const a = app(t);
  a.click('#autoBtn');
  await a.clock.tickAsync(2300);
  a.click('#pauseBtn');
  const before = a.active();
  a.click('#pauseBtn');
  await a.clock.tickAsync(10000);
  a.click('#pauseBtn');
  assert.equal(a.active().done, 0);
  assert.equal(a.active().cursor, before.cursor);
  assert.equal(a.active().actions[0].startedAt, before.actions[0].startedAt);
});

test('restart clears only the selected paused task and permits starting again', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(2000);
  a.click('#pauseBtn');
  a.click('#resetBtn');
  assert.equal(a.el('#resetDlg').hidden, false, 'clearing asks for confirmation first');
  a.click('#resetConfirm');
  await a.clock.tickAsync(250);
  assert.equal(a.active().paused, false);
  assert.equal(a.active().actions.length, 0);
  await a.begin('新的任务');
  a.click('.act.now .go');
  await a.clock.tickAsync(1000);
  a.click('#doneBtn');
  await a.clock.tickAsync(250);
  assert.equal(a.active().actions[0].duration, 1);
});

function chooseTarget(a, value) {
  a.el('#stepTarget').value = value;
  a.el('#stepTarget').dispatchEvent(new a.w.Event('change', { bubbles: true }));
}

test('step targets default to 2 minutes; presets and validated custom targets persist', async t => {
  const a = app(t);
  await a.begin();
  assert.equal(a.el('#stepTarget').value, '2');
  chooseTarget(a, '5');
  assert.equal(a.active().actions[0].targetSec, 300);
  chooseTarget(a, 'custom');
  for(const invalid of ['', '0', '-1', '1.5', '1441']) {
    a.input('#customTarget', invalid);
    a.click('#applyTarget');
    assert.equal(a.active().actions[0].targetSec, 300);
    assert.match(a.el('#targetError').textContent, /1.*1440/);
  }
  a.input('#customTarget', '7');
  a.click('#applyTarget');
  assert.equal(a.active().actions[0].targetSec, 420);
  const requests = a.requests();
  a.click('[data-lang="en"]');
  await a.clock.tickAsync(250);
  assert.equal(a.requests(), requests);
  assert.equal(a.el('#customTarget').value, '7');
  const b = app(t, a.snapshot());
  assert.equal(b.el('#customTarget').value, '7');
  b.click('.act.now .go');
  assert.match(b.el('#targetSummary').textContent, /00:00.*07:00/);
});

test('reaching a target reminds once, keeps timing and never completes the step', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(119000);
  assert.equal(a.el('#timeNotice').hidden, true);
  await a.clock.tickAsync(1000);
  assert.equal(a.el('#timeNotice').hidden, false);
  assert.match(a.el('#timeNoticeText').textContent, /时间到了/);
  assert.equal(a.el('#doneBtn').disabled, false);
  a.click('#dismissTimeNotice');
  await a.clock.tickAsync(30000);
  assert.equal(a.el('#timeNotice').hidden, true);
  assert.match(a.el('#timeOvertime').textContent, /00:30/);
  assert.equal(a.el('#clock').textContent, '02:30');
  a.click('#pauseBtn');
  assert.equal(a.active().done, 0);
  const b = app(t, a.snapshot());
  assert.equal(b.el('#timeNotice').hidden, true);
  assert.match(b.el('#timeOvertime').textContent, /00:30/);
  b.click('#pauseBtn');
  b.click('#doneBtn');
  await b.clock.tickAsync(250);
  assert.equal(b.active().actions[0].duration, 150);
  assert.equal(b.el('#stepTarget').value, '2');
});

test('extensions before and after target grant time without losing progress; repeated extensions suggest smaller steps', async t => {
  const a = app(t);
  await a.begin('实验报告', '原始材料');
  a.click('.act.now .go');
  await a.clock.tickAsync(10000);
  a.click('#extendTwo');
  assert.equal(a.active().actions[0].targetSec, 240);
  await a.clock.tickAsync(245000);
  assert.equal(a.el('#timeNotice').hidden, false);
  const startedAt = a.active().actions[0].startedAt;
  a.click('#extendFive');
  assert.equal(a.active().actions[0].targetSec, 555);
  assert.equal(a.el('#timeNotice').hidden, true);
  a.click('#pauseBtn');
  a.click('#extendTwo');
  const s = a.active();
  assert.equal(s.actions[0].targetSec, 675);
  assert.equal(s.actions[0].activeMs, 255000);
  assert.equal(s.actions[0].startedAt, startedAt);
  assert.equal(s.material, '原始材料');
  assert.equal(s.done, 0);
  assert.equal(s.paused, true);
  assert.equal(a.el('#timeHint').hidden, false);
  const b = app(t, a.snapshot());
  assert.equal(b.el('#timeHint').hidden, false);
  assert.match(b.el('#targetSummary').textContent, /04:15.*11:15/);
  b.click('#pauseBtn');
  await b.clock.tickAsync(420000);
  assert.equal(b.el('#timeNotice').hidden, false);
});

test('paused and offline intervals consume no target time', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(60000);
  a.click('#pauseBtn');
  await a.clock.tickAsync(120000);
  const b = app(t, a.snapshot());
  await b.clock.tickAsync(120000);
  assert.match(b.el('#targetSummary').textContent, /01:00.*02:00/);
  assert.equal(b.el('#timeNotice').hidden, true);
  b.click('#pauseBtn');
  await b.clock.tickAsync(60000);
  assert.equal(b.el('#timeNotice').hidden, false);
});

test('background targets and reminders belong to their own tasks', async t => {
  const a = app(t);
  await a.begin('任务 A');
  a.click('.act.now .go');
  await a.clock.tickAsync(100000);
  a.click('#newTaskBtn');
  const idA = a.sessions().find(s => s.task === '任务 A').id;
  await a.begin('任务 B');
  chooseTarget(a, '10');
  a.click('.act.now .go');
  await a.clock.tickAsync(20000);
  assert.equal(a.el('#timeNotice').hidden, true);
  assert.match(a.el(`[data-id="${idA}"] .sess-meta`).textContent, /已到目标时长/);
  a.click(`[data-id="${idA}"] .sess-open`);
  assert.equal(a.el('#timeNotice').hidden, false);
  a.click('#extendTwo');
  assert.equal(a.active().actions[0].extensionCount, 1);
  assert.equal(a.sessions().find(s => s.task === '任务 B').actions[0].targetSec, 600);
});

test('Stuck starts the subtask clock at zero and its reminders survive language changes', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(90000);
  a.click('#stuckBtn');
  a.click('#stuckOk');
  await a.clock.tickAsync(50);
  a.click('#granConfirm');
  await a.clock.tickAsync(2000);
  assert.equal(a.el('#clock').textContent, '00:00', 'the subtask starts from zero, not from the step it came out of');
  a.click('.act.now .go');
  await a.clock.tickAsync(30000);
  assert.match(a.el('#targetSummary').textContent, /00:30.*02:00/);
  await a.clock.tickAsync(90000);
  assert.equal(a.el('#timeNotice').hidden, false);
  const requests = a.requests();
  a.click('.lang-opt[data-lang="en"]');
  assert.match(a.el('#timeNoticeText').textContent, /Time is up/);
  assert.match(a.el('#targetSummary').textContent, /02:00.*02:00/);
  assert.equal(a.requests(), requests);
  a.click('#dismissTimeNotice');
  a.click('.lang-opt[data-lang="zh"]');
  assert.equal(a.el('#timeNotice').hidden, true);
});

test('older saves get a safe default; invalid targets are repaired and extensions respect the maximum', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(1000);
  a.click('#pauseBtn');
  const saved = a.snapshot();
  const rows = JSON.parse(saved.uc_sessions_v1);
  rows[0].actions[0].targetSec = -100;
  delete rows[0].actions[0].extensionCount;
  saved.uc_sessions_v1 = JSON.stringify(rows);
  const b = app(t, saved);
  assert.match(b.el('#targetSummary').textContent, /00:01.*02:00/);
  b.click('#resetBtn');
  b.click('#resetConfirm');
  await b.begin();
  chooseTarget(b, 'custom');
  b.input('#customTarget', '1440');
  b.click('#applyTarget');
  b.click('.act.now .go');
  assert.equal(b.el('#extendTwo').disabled, true);
  assert.match(b.el('#targetSummary').textContent, /1440:00/);
});

test('help explains uploads and the selected step detail is used only after confirmation', async t => {
  const a = app(t, {}, () => null);
  assert.equal(a.el('#entryBox h1').textContent, '哪份作业让你一直没动手？');
  assert.equal(a.el('#taskInput').getAttribute('placeholder'), '任务名称');
  assert.equal(a.el('#matUpload').parentElement.classList.contains('matbox'), true);
  assert.equal(a.el('#emptyHint').textContent, '');
  assert.equal(a.el('#entryBox .granopts'), null);
  a.click('#helpBtn');
  assert.equal(a.el('#helpDlg').open, true);
  assert.match(a.el('#helpDlg').textContent, /\.ipynb/);
  a.click('#helpClose');

  a.input('#taskInput', '社区访谈提纲');
  await a.clock.tickAsync(800);
  assert.equal(a.requests(), 0);
  a.click('#startBtn');
  assert.equal(a.el('#granDlg').open, true);
  assert.equal(a.requests(), 0);
  a.click('#granClose');
  assert.equal(a.el('#granDlg').open, false);
  a.click('#startBtn');
  a.click('#granForm [value="fine"]');
  a.click('#granConfirm');
  await a.clock.tickAsync(1800);
  assert.match(a.calls[0][0].content, /7 到 8 步/);
  assert.equal(a.active().gran, 'fine');
  assert.equal(a.active().actions.length, 7, 'offline breakdown follows the chosen detail');
});

test('chat informs initial breakdown and approved changes keep the completed and running steps', async t => {
  const a = app(t, {}, (messages, fixture) => {
    if(!messages[0].content.includes('Unstuck')) return fixture;
    const current = messages.at(-1).content;
    if(current.includes('剩下部分')){
      return { reply:'可以把余下的内容分成两项。', steps:[
        {t:'给结论添加一个例子', out:'一条示例', sec:40},
        {t:'核对结论和目的', out:'一句核对说明', sec:60}
      ] };
    }
    return { reply:'我记下了。' };
  });
  a.input('#chatMessage', '把例子和数据分开');
  a.click('#chatSend');
  await a.clock.tickAsync(250);
  assert.match(a.el('#chatLog').textContent, /我记下了/);
  await a.begin();
  assert.ok(a.calls.some(messages => messages.at(-1).content.includes('把例子和数据分开')));
  a.click('.act.now .go');
  a.click('#doneBtn');
  a.click('.act.now .go');
  await a.clock.tickAsync(1700);
  const before = a.active();
  a.input('#chatMessage', '把剩下部分拆成两项');
  a.click('#chatSend');
  await a.clock.tickAsync(250);
  assert.equal(a.el('#chatProposal').hidden, false);
  assert.equal(a.active().actions.length, 3);
  a.click('#chatApply');
  await a.clock.tickAsync(400);
  const updated = a.active();
  assert.equal(updated.done, 1);
  assert.deepEqual(updated.blocks, before.blocks);
  assert.equal(updated.actions[1].startedAt, before.actions[1].startedAt);
  assert.equal(updated.actions[1].t, before.actions[1].t);
  assert.equal(updated.cursor, 1);
  assert.equal(a.el('#live').classList.contains('on'), true);
  assert.deepEqual(updated.actions.slice(2).map(action => action.t), ['给结论添加一个例子', '核对结论和目的']);
});

test('late chat replies stay with their task and proposals expire when the step queue changes', async t => {
  let release;
  const a = app(t, {}, (messages, fixture) => {
    if(!messages[0].content.includes('Unstuck')) return fixture;
    return new Promise(resolve => { release = resolve; });
  });
  await a.begin();
  const originalId = a.active().id;
  a.input('#chatMessage', '换一下后面的步骤');
  a.click('#chatSend');
  await a.clock.tickAsync(30);
  a.click('#newTaskBtn');
  a.input('#taskInput', '另一项任务');
  release({ reply:'这是原任务的建议。', steps:[{t:'只写新的结论', out:'一句结论', sec:60}] });
  await a.clock.tickAsync(250);
  assert.equal(a.el('#chatLog').textContent, '');
  a.click('[data-id="' + originalId + '"] .sess-open');
  assert.match(a.el('#chatLog').textContent, /原任务的建议/);
  assert.equal(a.el('#chatProposal').hidden, false);
  a.click('.act.now .go');
  assert.equal(a.el('#chatProposal').hidden, true);
  assert.match(a.el('#chatLog').textContent, /步骤已有变化/);
});

test('appearance persists independently and changing theme/language keeps a paused task intact', async t => {
  const a = app(t);
  await a.begin();
  a.click('.act.now .go');
  await a.clock.tickAsync(2000);
  a.click('#pauseBtn');
  const before = JSON.stringify(a.active());
  a.click('#themeBtn');
  a.click('[name="appearance-theme"][value="purple"]');
  assert.equal(a.w.document.documentElement.dataset.theme, 'purple');
  assert.equal(a.w.localStorage.getItem('uc_theme_v1'), 'purple');
  assert.equal(JSON.stringify(a.active()), before);
  a.click('#themeDialog [data-appearance="done"]');
  a.click('[data-lang="en"]');
  await a.clock.tickAsync(0);
  assert.equal(a.el('#themeTitle').textContent, 'Theme colour');
  const reloaded = app(t, a.snapshot());
  assert.equal(reloaded.w.document.documentElement.dataset.theme, 'purple');
  assert.equal(reloaded.active().paused, true);
  reloaded.click('#themeReset');
  assert.equal(reloaded.w.localStorage.getItem('uc_theme_v1'), 'orange');
});

function backgroundFixture(a, delayed = false) {
  const pending = [];
  a.w.URL.createObjectURL = () => 'blob:local-image';
  a.w.URL.revokeObjectURL = () => {};
  a.w.Image = class {
    naturalWidth = 2400; naturalHeight = 1600;
    set src(value) { if(delayed) pending.push(this); else this.onload(); }
  };
  a.w.HTMLCanvasElement.prototype.getContext = () => ({ fillRect(){}, drawImage(){} });
  a.w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,dGVzdA==';
  return {
    pending,
    select(type = 'image/png', size = 100) {
      Object.defineProperty(a.el('#backgroundFile'), 'files', { configurable:true, value:[{ type, size }] });
      a.el('#backgroundFile').dispatchEvent(new a.w.Event('change'));
    }
  };
}

test('background uploads are local, persistent and removable without changing theme or task', async t => {
  const a = app(t);
  a.click('[name="appearance-theme"][value="green"]');
  const f = backgroundFixture(a);
  const count = a.requests();
  f.select();
  await a.clock.tickAsync(0);
  assert.ok(a.w.document.documentElement.hasAttribute('data-custom-background'));
  assert.equal(a.requests(), count);
  const reloaded = app(t, a.snapshot());
  assert.equal(reloaded.el('#backgroundPreview').hidden, false);
  assert.equal(reloaded.w.document.documentElement.dataset.theme, 'green');
  reloaded.click('#backgroundReset');
  assert.equal(reloaded.w.localStorage.getItem('uc_background_v1'), null);
  assert.equal(reloaded.w.document.documentElement.hasAttribute('data-custom-background'), false);
  assert.equal(reloaded.w.document.documentElement.dataset.theme, 'green');
});

test('invalid, oversized and undecodable images preserve the current background', async t => {
  const saved = 'data:image/jpeg;base64,b2xk';
  const a = app(t, {uc_background_v1:saved});
  const f = backgroundFixture(a, true);
  f.select('text/html');
  assert.match(a.el('#backgroundStatus').textContent, /JPG/);
  f.select('image/png', 11 * 1024 * 1024);
  assert.match(a.el('#backgroundStatus').textContent, /10 MB/);
  f.select();
  f.pending[0].onerror();
  await a.clock.tickAsync(0);
  assert.match(a.el('#backgroundStatus').textContent, /无法读取/);
  assert.equal(a.w.localStorage.getItem('uc_background_v1'), saved);
});

test('reset cancels an in-flight image and storage failures preserve saved background', async t => {
  const a = app(t);
  const f = backgroundFixture(a, true);
  f.select();
  a.click('#backgroundReset');
  f.pending[0].onload();
  await a.clock.tickAsync(0);
  assert.equal(a.w.document.documentElement.hasAttribute('data-custom-background'), false);
  const saved = 'data:image/jpeg;base64,b2xk';
  a.w.localStorage.setItem('uc_background_v1', saved);
  const b = app(t, a.snapshot());
  const g = backgroundFixture(b);
  b.w.Storage.prototype.setItem = function(){ throw new Error('QuotaExceededError'); };
  g.select();
  await b.clock.tickAsync(0);
  assert.equal(b.w.localStorage.getItem('uc_background_v1'), saved);
  assert.equal(b.el('#backgroundPreview').getAttribute('src'), saved);
  assert.match(b.el('#backgroundStatus').textContent, /无法保存/);
});
