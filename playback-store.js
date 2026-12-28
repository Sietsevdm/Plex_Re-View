import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeData } from './sources.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const defaults = { currency:'EUR', ticket:12, popcorn:5, drink:3.5 };
const currencies = new Set(Intl.supportedValuesOf('currency'));
const flags = ['spoilers','collapsed'];
const only = (input, keys) => input && typeof input === 'object' && !Array.isArray(input) &&
  Object.keys(input).every(k => keys.includes(k));

function validPrices(prices) {
  return only(prices, Object.keys(defaults)) && currencies.has(prices.currency) &&
    [prices.ticket, prices.popcorn, prices.drink].every(n =>
      Number.isFinite(n) && n >= 0 && n <= 9999.99 && Math.round(n * 100) / 100 === n);
}

function validQuiz(quiz) {
  return only(quiz, ['seed','answers','index','revision']) &&
    (!('revision' in quiz) || (Number.isInteger(quiz.revision) && quiz.revision >= 0 && quiz.revision <= 0xffffffff)) &&
    Number.isSafeInteger(quiz.seed) && quiz.seed >= 0 && quiz.seed <= 2147483647 &&
    Array.isArray(quiz.answers) && quiz.answers.length <= 3 &&
    quiz.answers.every(a => [-1,0,1,2,null].includes(a)) && [-1,0,1,2].includes(quiz.index);
}

function validResume(resume) {
  return resume === null || (only(resume, ['chapter','cut','quiz']) &&
    typeof resume.chapter === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(resume.chapter) &&
    typeof resume.cut === 'boolean' && (!('quiz' in resume) || (!resume.cut && validQuiz(resume.quiz))));
}

function validState(data) {
  return only(data, [...flags,'progress']) && flags.every(key => typeof data[key] === 'boolean') &&
    data.progress && typeof data.progress === 'object' && !Array.isArray(data.progress) &&
    Object.entries(data.progress).every(([key,entry]) => /^\d{4}:(all|plex|silo)$/.test(key) &&
      only(entry, ['resume','finished']) && validResume(entry.resume) && typeof entry.finished === 'boolean');
}

// A damaged bookmark should not block sign-in or reveal a protected recap.
// Leave the file untouched on automatic saves so it can still be recovered.
const hidden = { spoilers:true, collapsed:true, progress:{} };
let warned = false;
function read(path, valid, fallback) {
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    if (!valid(data)) throw new Error();
    return data;
  } catch (error) {
    if (error.code === 'ENOENT') return;
    const message = 'Could not load Re-View preferences. Check the data volume and file format.';
    if (!fallback) throw fail(500, message);
    if (!warned) console.warn(message);
    warned = true;
    return fallback;
  }
}

// Each authenticated identity or verified pair owns a separate, small file.
// The key contains neither a browser session nor a display name. Changing
// providers or unlinking cannot hand a combined recap to a different owner.
export function playbackStore(directory, tautulliURL, siloURL) {
  const plex = tautulliURL.replace(/\/+$/, ''), silo = siloURL && siloURL.replace(/\/+$/, '');
  const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
  const pricesPath = join(directory, 'cinema-prices-v1-' + digest(plex) + '.json');
  const path = ids => join(directory, 'playback-v1-' +
    digest(ids.map(id => [id.startsWith('silo:') ? silo : plex, id])) + '.json');

  function load(ids, writing = false) {
    const saved = read(path(ids), validState, writing ? null : hidden);
    if (saved) return saved;
    // New viewers start protected. When the second profile has no settings
    // yet, carry over the first viewer’s choice, including an explicit opt-out.
    // Individual and shared progress never migrate across the link boundary.
    const prior = ids.length === 2 ? ids.map(id => read(path([id]), validState, hidden)) : [];
    return { spoilers:!prior.some(Boolean) || prior.some(p => p?.spoilers),
      collapsed:prior.some(p => p?.collapsed), progress:{} };
  }
  function view({spoilers,collapsed,progress}, key) {
    return key ? {spoilers, collapsed, ...(progress[key] || {resume:null,finished:false})} : {spoilers,collapsed};
  }

  return {
    // The opening screen cannot know who is about to authenticate. An
    // untouched switch defers to the saved preference on every device.
    signIn(ids, spoilers) {
      if (spoilers === undefined) return;
      const state = load(ids, true);
      if (state.spoilers === spoilers) return;
      state.spoilers = spoilers;
      writeData(directory, path(ids), state, 'playback settings');
    },
    read(ids, year, scope) {
      return view(load(ids), year && year + ':' + scope);
    },
    save(ids, year, scope, patch) {
      if (!only(patch, [...flags,'resume','finished']) || !Object.keys(patch).length ||
          [...flags,'finished'].some(k => k in patch && typeof patch[k] !== 'boolean') ||
          ('resume' in patch && !validResume(patch.resume)))
        throw fail(400, 'Invalid playback settings.');
      // Read, merge and replace synchronously. A late progress save cannot
      // revert preferences or a completion recorded from another device.
      const state = load(ids, true), key = year + ':' + scope;
      const before = view(state, key);
      for (const k of flags) if (k in patch) state[k] = patch[k];
      if ('resume' in patch || patch.finished) state.progress[key] = {
        resume:'resume' in patch ? patch.resume : before.resume,
        finished:before.finished || patch.finished === true,
      };
      const after = view(state, key);
      if (JSON.stringify(before) !== JSON.stringify(after))
        writeData(directory, path(ids), state, 'playback settings');
      return after;
    },
    prices() { return read(pricesPath, validPrices, defaults) || {...defaults}; },
    savePrices(prices) {
      if (!validPrices(prices))
        throw fail(400, 'Use a supported currency and prices from 0 to 9999.99 with at most two decimal places.');
      writeData(directory, pricesPath, prices, 'cinema prices');
      return prices;
    },
  };
}
