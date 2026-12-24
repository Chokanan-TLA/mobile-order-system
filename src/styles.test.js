import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('./styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
const [root] = css.match(/:root \{[\s\S]*?\n\}/);
const token = (name) => root.match(new RegExp(`--${name}: ([^;]+);`))[1];
const tokens = (group) => [...root.matchAll(new RegExp(`--${group}-\\w+: ([^;]+);`, 'g'))].map(([, value]) => value);

// Every "name: value" for the screen. Paper is measured in millimetres.
const screen = css.replace(root, '').replace(/@media print \{[\s\S]*?\n\}/, '');
const declarations = [...screen.matchAll(/([\w-]+):\s*([^;{}]+)[;}]/g)].map(([, name, value]) => ({ name, value: value.trim() }));
// The ones of a kind that are written in another way than allowed.
const others = (kind, allowed) =>
  declarations.filter(({ name, value }) => kind.test(name) && !allowed.test(value)).map(({ name, value }) => `${name}: ${value}`);

test('there are six text sizes, six distances, three corners and two shadows', () => {
  assert.deepEqual(tokens('text').map((rem) => parseFloat(rem) * 16), [12, 14, 16, 18, 22, 28]);
  assert.deepEqual(tokens('space'), ['4px', '8px', '12px', '16px', '24px', '32px']);
  assert.deepEqual(tokens('radius'), ['8px', '12px', '16px']);
  assert.equal(tokens('shadow').length, 2);
});

test('every rule uses those, and no sizes of its own', () => {
  assert.ok(declarations.length > 500, 'the style sheet was read');
  assert.deepEqual(others(/^font-size$/, /^var\(--text-\w+\)$/), []);
  assert.deepEqual(others(/^font-weight$/, /^var\(--(regular|label|strong|amount)\)$/), []);
  assert.deepEqual(others(/^(padding|margin|gap|row-gap)/, /^(?!.*\d(px|r?em|%|vw|vh))|^-1px$/), []);
  assert.deepEqual(others(/^border-radius$/, /^(0|50%|inherit|(var\(--radius-\w+\)|0| )+)$/), []);
  assert.deepEqual(others(/^box-shadow$/, /^(none|var\(--shadow-\w+\))$/), []);
});

test('only opacity and transform move, in 150 to 200ms, and not at all for people who ask for less movement', () => {
  const [ms] = token('motion').match(/^\d+(?=ms )/);
  assert.ok(ms >= 150 && ms <= 200);
  assert.deepEqual(others(/^transition$/, /^((opacity|transform) var\(--motion\)( \d+ms)?|none( !important)?)$/), []);
  const moves = [...css.matchAll(/@keyframes \w+ \{(.*)\}/g)].flatMap(([, steps]) => [...steps.matchAll(/([\w-]+):/g)].map(([, name]) => name));
  assert.deepEqual([...new Set(moves)].sort(), ['opacity', 'transform']);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\*, ::before, ::after \{ animation: none !important; transition: none !important; \}/);
});

test('text stands out enough from what is behind it (4.5 to 1)', () => {
  const light = (hex) => {
    const full = hex.length === 4 ? hex.replace(/\w/g, '$&$&') : hex;
    const [r, g, b] = full.match(/\w\w/g).map((c) => parseInt(c, 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [dark, bright] = [light(a), light(b)].sort((x, y) => x - y);
    return (bright + 0.05) / (dark + 0.05);
  };
  const behind = {
    text: ['bg', 'card', 'soft', 'brand-soft'],
    muted: ['bg', 'card', 'soft'],
    brand: ['bg', 'card', 'brand-soft'],
    danger: ['card', 'soft', 'danger-soft'],
    ok: ['card', 'ok-soft'],
    warn: ['card', 'warn-soft'],
    info: ['info-soft'],
    card: ['brand', 'danger'], // white on the buttons
  };
  for (const [text, places] of Object.entries(behind)) {
    for (const place of places) {
      const ratio = contrast(token(text), token(place));
      assert.ok(ratio >= 4.5, `--${text} on --${place}: ${ratio.toFixed(2)}`);
    }
  }
});

test('pictures come from Icon.jsx, never from emoji, which look different on every phone', () => {
  const files = readdirSync(import.meta.dirname, { recursive: true }).filter((file) => file.endsWith('.jsx'));
  assert.ok(files.length > 30);
  assert.deepEqual(files.filter((file) => /\p{Extended_Pictographic}/u.test(read(file))), []);
});
