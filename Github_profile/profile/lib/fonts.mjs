import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONT_DIR = path.resolve(__dirname, '../../node_modules/@fontsource/jetbrains-mono/files');

let regularFontPromise = null;
let boldFontPromise = null;

function loadRegularFont() {
  if (!regularFontPromise) {
    regularFontPromise = fs.readFile(path.join(FONT_DIR, 'jetbrains-mono-latin-400-normal.woff2'));
  }
  return regularFontPromise;
}

function loadBoldFont() {
  if (!boldFontPromise) {
    boldFontPromise = fs.readFile(path.join(FONT_DIR, 'jetbrains-mono-latin-700-normal.woff2'));
  }
  return boldFontPromise;
}

export async function buildSubsetFontCss(text, { includeBold = false } = {}) {
  const uniqueChars = Array.from(new Set(` ${text}`)).join('');
  const regularBuf = await loadRegularFont();
  const regularSub = await subsetFont(regularBuf, uniqueChars, { targetFormat: 'woff2' });

  let css = `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:400;src:url(data:font/woff2;base64,${regularSub.toString('base64')}) format('woff2');}`;

  if (includeBold) {
    const boldBuf = await loadBoldFont();
    const boldSub = await subsetFont(boldBuf, uniqueChars, { targetFormat: 'woff2' });
    css += `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:700;src:url(data:font/woff2;base64,${boldSub.toString('base64')}) format('woff2');}`;
  }

  return css;
}
