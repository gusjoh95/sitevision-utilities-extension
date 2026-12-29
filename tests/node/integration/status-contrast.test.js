import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tagged } from '../helpers/support.js';

const test = tagged('status');
const statuses = ['running', 'success', 'warn', 'error'];
const MINIMUM_CONTRAST = 4.5;

function getDeclarations(css, property) {
  const escapedProperty = property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...css.matchAll(new RegExp(`${escapedProperty}:\\s*([^;]+);`, 'g'))].map(([, value]) =>
    value.trim()
  );
}

function getHexColor(css, property) {
  const value = getDeclarations(css, property)[0];
  const match = value?.match(/^#([\da-f]{3}|[\da-f]{6})$/i);
  assert.ok(match, `${property} must resolve to a hex color`);
  return match[1].length === 3 ? `#${[...match[1]].map((digit) => digit + digit).join('')}` : value;
}

function luminance(hex) {
  const [red, green, blue] = hex.match(/[\da-f]{2}/gi).map((value) => parseInt(value, 16) / 255);
  const linearize = (value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linearize(red) + 0.7152 * linearize(green) + 0.0722 * linearize(blue);
}

function contrastRatio(colorA, colorB) {
  const luminanceA = luminance(colorA);
  const luminanceB = luminance(colorB);
  return (Math.max(luminanceA, luminanceB) + 0.05) / (Math.min(luminanceA, luminanceB) + 0.05);
}

test('status colors meet WCAG AA contrast in light and dark themes', async () => {
  const css = await readFile(
    new URL('../../../src/resources/style/base.css', import.meta.url),
    'utf8'
  );
  const lightSurface = getHexColor(css, '--color-white');
  const darkSurface = getHexColor(css, '--color-black');
  const lightBadgeText = getHexColor(css, '--color-white-light');
  const darkBadgeText = getHexColor(css, '--color-black-dark');

  for (const status of statuses) {
    const colorTokens = getDeclarations(css, `--status-${status}`).map(
      (value) => value.match(/^var\((--[\w-]+)\)$/)?.[1]
    );
    assert.ok(colorTokens.length >= 2, `--status-${status} must define light and dark colors`);
    assert.ok(colorTokens.every(Boolean), `--status-${status} must reference color tokens`);

    const lightColor = getHexColor(css, colorTokens[0]);
    const darkColor = getHexColor(css, colorTokens.at(-1));
    assert.ok(
      colorTokens.slice(1).every((token) => token === colorTokens.at(-1)),
      `--status-${status} dark theme declarations must agree`
    );

    for (const [label, foreground, background] of [
      ['light log', lightColor, lightSurface],
      ['light badge', lightColor, lightBadgeText],
      ['dark log', darkColor, darkSurface],
      ['dark badge', darkColor, darkBadgeText],
    ]) {
      assert.ok(
        contrastRatio(foreground, background) >= MINIMUM_CONTRAST,
        `${status} ${label} color must meet a ${MINIMUM_CONTRAST}:1 contrast ratio`
      );
    }
  }
});
