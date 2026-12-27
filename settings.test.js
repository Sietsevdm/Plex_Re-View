import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const window = {};
runInNewContext(readFileSync(new URL('./public/settings.js', import.meta.url), 'utf8'), { window });

function render(account) {
  return window.ReViewSettings(account, {
    icon: id => `<svg data-icon="${id}"></svg>`,
    esc: text => String(text).replace(/[<>"'&]/g, c => '&#' + c.charCodeAt(0) + ';'),
    button: (cmd, label) => `<button data-cmd="${cmd}">${label}</button>`,
    accountAction: () => account.linked ? 'Manage link' : 'Link other account',
  });
}
const input = (html, name) => html.match(/<input[^>]+>/g).find(tag => tag.includes('name="' + name + '"'));

test('Plex alone still offers all privacy controls without inviting a link', () => {
  const html = render({ provider: 'plex', name: 'Jo' });
  assert.match(html, /Back to My Re-View/);
  assert.match(html, /Plex<small>Signed in/);
  assert.doesNotMatch(html, /Silo|Manage link|Link other account|Not linked/);
  assert.match(input(html, 'displayName'), /maxlength="32".*placeholder="Jo"/s);
  assert.doesNotMatch(input(html, 'anonymous'), /checked|disabled/);
  assert.match(input(html, 'tasteTwin'), / checked>/);
  assert.match(html, /type="submit"/);
  assert.match(html, /class="settings-status" role="status"/);
});

test('each provider can start linking without seeing a list of profiles', () => {
  for (const provider of ['plex', 'silo']) {
    const html = render({ provider, name: 'Sam', siloLoginEnabled: true });
    assert.match(html, /Not linked/);
    assert.match(html, /Link other account/);
    assert.equal(html.match(/<small>Signed in/g).length, 1);
    assert.doesNotMatch(html, /<select|Manage link/);
  }
});

test('linked identities and editable aliases are escaped and secrets stay out of markup', () => {
  const html = render({
    provider: 'silo', linked: true, settingsToken: 'secret', linkToken: 'secret',
    identities: { plex: 'Charlie <P>', silo: 'Alex & Jo' },
    settings: { displayName: '"<script>', anonymous: false, tasteTwin: false },
  });
  assert.match(html, /Silo<small>Signed in/);
  assert.match(html, /Charlie &#60;P&#62;/);
  assert.match(html, /Alex &#38; Jo/);
  assert.match(input(html, 'displayName'), /value="&#34;&#60;script&#62;"/);
  assert.match(html, /apply to both accounts/);
  assert.match(html, /Manage link/);
  assert.doesNotMatch(input(html, 'tasteTwin'), /checked|disabled/);
  assert.doesNotMatch(html, /secret|<script>|<P>/);
});

test('anonymity pauses matching and protects the display name without losing either preference', () => {
  const settings = { anonymous: true, displayName: 'Star', tasteTwin: true };
  const html = render({ provider: 'plex', name: 'Jo', settings });
  assert.match(html, /name and profile picture are hidden/);
  assert.match(html, /Matching is paused/);
  assert.match(input(html, 'anonymous'), / checked>/);
  assert.match(input(html, 'displayName'), /value="Star".*disabled/);
  assert.match(input(html, 'tasteTwin'), /checked disabled/);
  for (const checked of [false, true]) {
    const elements = { anonymous: {}, displayName: { value: 'Star' }, tasteTwin: { checked } };
    for (const active of [true, false]) {
      elements.anonymous.checked = active;
      window.updateReviewSettings({ elements });
      assert.equal(elements.displayName.disabled, active);
      assert.equal(elements.tasteTwin.disabled, active);
      assert.equal(elements.tasteTwin.checked, checked);
      assert.equal(elements.displayName.value, 'Star');
    }
  }
});
