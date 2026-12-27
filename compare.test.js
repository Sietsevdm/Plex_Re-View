import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {readFileSync} from 'node:fs';
import {buildWrapped} from './stats.js';

const window = {};
runInNewContext(readFileSync(new URL('./public/compare.js', import.meta.url), 'utf8'), {window});
const esc = s => String(s).replace(/[<>"'&]/g, c => '&#' + c.charCodeAt(0) + ';');
const render = window.ReViewCompare({
  esc, icon:() => '', fmt:n => n.toLocaleString('en-GB', {maximumFractionDigits:1}),
  backdrop:d => d.backdrop?.art ? `<img alt="" src="${esc(d.backdrop.art)}">` : '',
  cover:item => `<span class="cover">${esc(item.title)}</span>`,
  button:(cmd, label, icon, style, extra='') => `<button data-cmd="${cmd}" ${extra}>${label}</button>`,
});

function recap(year, count, elapsedDays) {
  const rows = Array.from({length:count}, (_, index) => ({
    user_id:1, media_type:'movie', title:'A <Movie>', rating_key:1, platform:'TV',
    started:new Date(year, 0, index + 1, 12).getTime() / 1000, play_duration:3600,
  }));
  return {...buildWrapped(rows, '1', year), elapsedDays};
}
const baseline = {years:[2026,2025,2024], from:2024, to:2026, scope:'All servers',
  left:recap(2024, 2, 366), right:recap(2026, 3, 365)};

test('both year controls allow non-adjacent years and swap reverses the comparison', () => {
  const page = render(baseline);
  assert.match(page,/All servers/);
  assert.match(page,/data-cmd="home"/);
  assert.match(page,/data-cmd="compare-swap" aria-label="Swap years"/);
  for (const [which, year] of [['from',2024],['to',2026]]) {
    const select = page.split('data-compare="' + which + '"')[1].split('</select>')[0];
    for (const y of baseline.years) assert.ok(select.includes(`<option value="${y}"${year === y ? ' selected' : ''}>`));
  }
  assert.match(page,/1 h more.*in 2026 than in 2024.*50%/);
  assert.match(page,/Movie plays<\/th><td>2<\/td>\s*<td>3<\/td><td>\+1</);
  assert.match(page,/Episode plays<\/th><td>0<\/td>\s*<td>0<\/td><td>Same</);
  assert.match(page,/A &#60;Movie&#62;/);
  assert.doesNotMatch(page,/<Movie>|undefined|NaN|Infinity/);
  const swapped = render({...baseline, from:2026, to:2024, left:baseline.right, right:baseline.left});
  assert.match(swapped,/1 h less.*in 2024 than in 2026.*33.3%/);
  assert.match(swapped,/Movie plays<\/th><td>3<\/td>\s*<td>2<\/td><td>−1</);
});

test('year to date uses server calendar days and distinguishes upcoming months from zeroes', () => {
  const page = render({...baseline, left:recap(2024, 2, 60)});
  assert.match(page,/1 Jan – 29 Feb/);
  assert.match(page,/in progress/);
  assert.match(page,/Daily average<\/th><td>2 min/);
  assert.equal(page.match(/aria-pressed="false"/g).length, 12);
  assert.match(page,/January · 2024 2 h · 2026 3 h/);
  assert.match(page,/March · 2024 upcoming · 2026 0 s/);
  assert.doesNotMatch(page,/50%/);
});

test('missing, empty and incomplete years keep the controls but avoid misleading deltas', () => {
  for (const [left, reason] of [
    [undefined, /History unavailable/],
    [baseline.right, /History unavailable/],
    [recap(2024, 0, 366), /No plays recorded/],
    [{...baseline.left, warning:'Silo unavailable <warning>'}, /2024 · Silo unavailable &#60;warning&#62;/],
  ]) {
    const page = render({...baseline, left});
    assert.match(page,reason);
    assert.equal(page.match(/<select /g).length, 2);
    assert.doesNotMatch(page,/<table|<warning>|more<\/b>|less<\/b>|undefined|NaN|Infinity/);
  }
  assert.match(render({...baseline, to:2024}),/Choose two different years/);
  assert.match(render({...baseline, years:[2024]}),/Two years are needed/);
});

test('individual missing fields display a dash while recorded zeroes remain available', () => {
  const left = {...baseline.left, streak:null, activeDays:0, months:[]};
  const page = render({...baseline, left});
  assert.match(page,/Longest streak<\/th><td>—<\/td>\s*<td>3 days<\/td><td>—</);
  assert.match(page,/Active days<\/th><td>0</);
  assert.doesNotMatch(page,/Monthly watch time|undefined|NaN|Infinity/);
});
