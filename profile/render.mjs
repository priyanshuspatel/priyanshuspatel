import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { buildSubsetFontCss } from './lib/fonts.mjs';
import { renderIconSvg } from './lib/icons.mjs';
import { buildNameGrid } from './lib/pixel-font.mjs';
import { getSampleData } from './lib/sample-data.mjs';
import { getTheme } from './lib/theme.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_PATH = path.join(__dirname, 'data', 'github.json');
const CARDS_DIR = path.join(__dirname, 'cards');
const README_PATH = path.join(ROOT, 'README.md');

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapText(text, maxChars) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function seededRand(seed) {
  let x = seed >>> 0;
  return () => {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

function shortHash(text) {
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 7);
}

function computeStreaks(weeks) {
  const days = weeks.flatMap((w) => w.contributionDays || []);
  let longest = 0;
  let longestStart = '';
  let longestEnd = '';
  let run = 0;
  let runStart = '';

  const longestDates = new Set();
  let bestRange = [];
  let currentRange = [];

  for (const day of days) {
    if (day.contributionCount > 0) {
      if (run === 0) runStart = day.date;
      run += 1;
      currentRange.push(day.date);
      if (run > longest) {
        longest = run;
        longestStart = runStart;
        longestEnd = day.date;
        bestRange = [...currentRange];
      }
    } else {
      run = 0;
      currentRange = [];
    }
  }
  for (const d of bestRange) longestDates.add(d);

  // Current streak (allowing today to be 0 if yesterday had contributions)
  let current = 0;
  let currentStart = '';
  let currentEnd = '';
  if (days.length > 0) {
    let idx = days.length - 1;
    if (days[idx].contributionCount === 0 && idx > 0 && days[idx - 1].contributionCount > 0) {
      idx -= 1;
    }
    if (days[idx].contributionCount > 0) {
      currentEnd = days[idx].date;
      while (idx >= 0 && days[idx].contributionCount > 0) {
        current += 1;
        currentStart = days[idx].date;
        idx -= 1;
      }
    }
  }

  return {
    days,
    longest,
    longestStart,
    longestEnd,
    longestDates,
    current,
    currentStart,
    currentEnd,
  };
}

function formatDateRange(start, end) {
  if (!start || !end) return 'No active streak';
  const fmt = (iso) => {
    const d = new Date(`${iso}T00:00:00Z`);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  };
  return start === end ? fmt(start) : `${fmt(start)} – ${fmt(end)}`;
}

async function readPortraitMatrix(photoRelPath) {
  const fullPath = path.resolve(ROOT, photoRelPath);
  const meta = await sharp(fullPath).metadata();

  // If the source image is already pixel art (<= 80x80), preserve its exact grid size and RGB colors
  if (meta.width && meta.height && meta.width <= 80 && meta.height <= 80) {
    const { data, info } = await sharp(fullPath)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const cols = info.width;
    const rows = info.height;
    const ref = [data[0], data[1], data[2]];
    const toHex = (r, g, b) =>
      `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase()}`;

    const matrix = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) {
        const i = (r * cols + c) * 4;
        const R = data[i];
        const G = data[i + 1];
        const B = data[i + 2];
        const A = data[i + 3];
        if (A < 128) {
          row.push({ hex: null, isBg: true });
        } else {
          const isBg = Math.hypot(R - ref[0], G - ref[1], B - ref[2]) <= 12;
          row.push({ hex: toHex(R, G, B), isBg });
        }
      }
      matrix.push(row);
    }
    return { cols, rows, exactColors: true, cells: matrix };
  }

  const { data } = await sharp(fullPath)
    .resize(40, 40, { fit: 'cover', position: 'top' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const px = (r, c) => {
    const i = (r * 40 + c) * 4;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  };
  const colorDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  // Flood-fill uniform background from top corners (and treat transparent pixels as background)
  const bg = new Uint8Array(40 * 40);
  const queue = [];
  const ref = px(0, 0);
  for (const [sr, sc] of [[0, 0], [0, 39]]) {
    const p = px(sr, sc);
    if (p[3] < 128 || colorDist(p, ref) <= 20) {
      bg[sr * 40 + sc] = 1;
      queue.push([sr, sc]);
    }
  }
  while (queue.length > 0) {
    const [r, c] = queue.shift();
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= 40 || nc < 0 || nc >= 40) continue;
      const k = nr * 40 + nc;
      if (bg[k]) continue;
      const p = px(nr, nc);
      if (p[3] < 128 || colorDist(p, ref) <= 20) {
        bg[k] = 1;
        queue.push([nr, nc]);
      }
    }
  }

  const matrix = [];
  for (let r = 0; r < 40; r++) {
    const row = [];
    for (let c = 0; c < 40; c++) {
      if (bg[r * 40 + c]) {
        row.push(-1); // empty square
      } else {
        const [R, G, B] = px(r, c);
        const lum = 0.299 * R + 0.587 * G + 0.114 * B;
        // Map 0..255 into 0..6 (0 = lightest feature, 6 = darkest feature)
        const shade = Math.min(6, Math.max(0, Math.floor((1 - lum / 255) * 7)));
        row.push(shade);
      }
    }
    matrix.push(row);
  }
  return { cols: 40, rows: 40, exactColors: false, cells: matrix };
}

function baseSvg({ width, height, theme, css, body, title }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>
<style>
${css}
text { font-family: 'JetBrains Mono', monospace; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation: none !important;
    transition: none !important;
    opacity: 1 !important;
    transform: none !important;
    stroke-dashoffset: 0 !important;
  }
}
</style>
<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="12" fill="${theme.card}" stroke="${theme.border}"/>
${body}
</svg>
`;
}

async function renderHeaderCard(config, theme, portraitMatrix) {
  const width = 1280;
  const height = 420;
  const nameGrid = buildNameGrid(config.headerName || config.username);
  const roleText = config.role || '';
  const locText = config.location || '';

  const textChars = `${roleText}${locText}`;
  const fontCss = await buildSubsetFontCss(textChars, { includeBold: true });

  const css = `
${fontCss}
@keyframes popIn {
  0%, 96%, 100% { opacity: 0; transform: scale(0.5); }
  6%, 86% { opacity: 1; transform: scale(1); }
}
@keyframes sweepLight {
  0%, 96%, 100% { opacity: 0; }
  8%, 22% { opacity: 1; fill: ${theme.accent}; }
  26% { opacity: 1; fill: ${theme.mode === 'dark' ? '#FFD0D2' : '#FF8A8E'}; }
  32%, 86% { opacity: 1; fill: ${theme.accent}; }
}
@keyframes textReveal {
  0%, 96%, 100% { opacity: 0; transform: translateY(6px); }
  14%, 86% { opacity: 1; transform: translateY(0); }
}
.px { transform-box: fill-box; transform-origin: center; animation: popIn 12s linear infinite both; }
.ng { transform-box: fill-box; transform-origin: center; animation: popIn 12s linear infinite both; }
.na { transform-box: fill-box; transform-origin: center; animation: sweepLight 12s linear infinite both; }
.hd-txt { animation: textReveal 12s linear infinite both; }
`;

  const parts = [];

  // Left: pixel-art portrait grid
  if (portraitMatrix.exactColors) {
    const { cols, rows, cells } = portraitMatrix;
    const pPitch = Math.min(320 / cols, 320 / rows);
    const pSize = +(pPitch * 0.84).toFixed(2);
    const gridW = cols * pPitch;
    const gridH = rows * pPitch;
    const pX0 = 48 + (320 - gridW) / 2;
    const pY0 = 50 + (320 - gridH) / 2;

    parts.push(`<rect x="${(pX0 - 6).toFixed(1)}" y="${(pY0 - 6).toFixed(1)}" width="${(gridW + 12).toFixed(1)}" height="${(gridH + 12).toFixed(1)}" rx="8" fill="#140A0B" stroke="${theme.border}"/>`);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = cells[r][c];
        if (!cell.hex) continue;
        const x = +(pX0 + c * pPitch).toFixed(2);
        const y = +(pY0 + r * pPitch).toFixed(2);
        if (cell.isBg) {
          parts.push(`<rect x="${x}" y="${y}" width="${pSize}" height="${pSize}" rx="0.8" fill="${cell.hex}"/>`);
        } else {
          const delay = ((r + c) * 0.012).toFixed(3);
          parts.push(`<rect class="px" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${pSize}" height="${pSize}" rx="0.8" fill="${cell.hex}"/>`);
        }
      }
    }
  } else {
    const pSize = 7;
    const pPitch = 8;
    const pX0 = 48;
    const pY0 = 50;
    for (let r = 0; r < 40; r++) {
      for (let c = 0; c < 40; c++) {
        const shadeIdx = portraitMatrix.cells[r][c];
        const x = pX0 + c * pPitch;
        const y = pY0 + r * pPitch;
        if (shadeIdx === -1) {
          parts.push(`<rect x="${x}" y="${y}" width="${pSize}" height="${pSize}" rx="1.5" fill="${theme.squares[0]}"/>`);
        } else {
          // Light mode: darker feature -> darker shade; Dark mode: flipped so bright highlights pop
          const colorIdx = theme.mode === 'dark' ? 6 - shadeIdx : shadeIdx;
          const fill = theme.portrait[colorIdx];
          const delay = ((r + c) * 0.018).toFixed(3);
          parts.push(`<rect class="px" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${pSize}" height="${pSize}" rx="1.5" fill="${fill}"/>`);
        }
      }
    }
  }

  // Right: 5x7 pixel font name on contribution grid
  const rng = seededRand(1337);
  const gPitch = Math.min(13, Math.floor(800 / nameGrid.totalCols));
  const gSize = gPitch - 2;
  const gX0 = 416;
  const gY0 = 76;

  for (let r = 0; r < nameGrid.totalRows; r++) {
    for (let c = 0; c < nameGrid.totalCols; c++) {
      const x = gX0 + c * gPitch;
      const y = gY0 + r * gPitch;
      const isName = nameGrid.active[r][c];
      const bgLevel = rng() > 0.72 ? 1 : 0;
      const delay = (0.2 + c * 0.022).toFixed(3);

      if (isName) {
        parts.push(`<rect x="${x}" y="${y}" width="${gSize}" height="${gSize}" rx="2" fill="${theme.squares[bgLevel]}"/>`);
        parts.push(`<rect class="na" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${gSize}" height="${gSize}" rx="2" fill="${theme.accent}"/>`);
      } else {
        parts.push(`<rect class="ng" style="animation-delay:${(c * 0.01).toFixed(3)}s" x="${x}" y="${y}" width="${gSize}" height="${gSize}" rx="2" fill="${theme.squares[bgLevel]}"/>`);
      }
    }
  }

  // Role and Location underneath
  const textY = gY0 + nameGrid.totalRows * gPitch + 48;
  parts.push(
    `<text class="hd-txt" style="animation-delay:0.8s" x="${gX0}" y="${textY}" font-size="21" font-weight="700" fill="${theme.text}">${esc(roleText)}</text>`
  );
  parts.push(
    `<rect class="hd-txt" style="animation-delay:0.95s" x="${gX0}" y="${textY + 26}" width="10" height="10" rx="2" fill="${theme.accent}"/>`
  );
  parts.push(
    `<text class="hd-txt" style="animation-delay:0.95s" x="${gX0 + 18}" y="${textY + 36}" font-size="15" font-weight="400" fill="${theme.secondary}">${esc(locText)}</text>`
  );

  return baseSvg({
    width,
    height,
    theme,
    css,
    body: parts.join('\n'),
    title: `${config.headerName || config.username} — ${roleText}`,
  });
}

async function renderAboutCard(config, theme) {
  const width = 1280;
  const height = 270;
  const commits = config.about ?? [];
  const header = 'git log --graph --oneline';
  const headTag = '(HEAD -> main)';

  const rows = commits.map((item, idx) => ({
    hash: shortHash(`${item.message}|${item.date}`),
    message: item.message,
    date: item.date,
    isHead: idx === 0,
  }));

  const allText = `${header}${headTag}${rows.map((r) => `${r.hash}${r.message}${r.date}`).join('')}`;
  const fontCss = await buildSubsetFontCss(allText, { includeBold: true });

  const lineLen = Math.max(40, (rows.length - 1) * 46);
  const css = `
${fontCss}
@keyframes drawLine {
  0%, 96%, 100% { stroke-dashoffset: ${lineLen}; }
  20%, 86% { stroke-dashoffset: 0; }
}
@keyframes commitIn {
  0%, 96%, 100% { opacity: 0; transform: translateX(-8px); }
  8%, 86% { opacity: 1; transform: translateX(0); }
}
.branch-line { stroke-dasharray: ${lineLen}; animation: drawLine 12s linear infinite both; }
.commit-row { animation: commitIn 12s linear infinite both; }
`;

  const parts = [];
  parts.push(`<text x="44" y="42" font-size="14" font-weight="700" fill="${theme.secondary}">${esc(header)}</text>`);

  const xNode = 52;
  const yStart = 84;
  const rowGap = 46;

  if (rows.length > 1) {
    const yEnd = yStart + (rows.length - 1) * rowGap;
    parts.push(
      `<line class="branch-line" x1="${xNode}" y1="${yStart}" x2="${xNode}" y2="${yEnd}" stroke="${theme.accent}" stroke-width="2.5" stroke-linecap="square"/>`
    );
  }

  rows.forEach((row, idx) => {
    const y = yStart + idx * rowGap;
    const delay = (idx * 0.35).toFixed(2);
    const nodeFill = row.isHead ? theme.accent : theme.squares[2];
    const hashX = xNode + 24;
    const msgX = hashX + 86;

    parts.push(`<g class="commit-row" style="animation-delay:${delay}s">`);
    parts.push(`<rect x="${xNode - 6}" y="${y - 6}" width="12" height="12" rx="2" fill="${nodeFill}" stroke="${theme.card}" stroke-width="2"/>`);
    parts.push(`<text x="${hashX}" y="${y + 5}" font-size="14" font-weight="700" fill="${theme.accent}">${esc(row.hash)}</text>`);

    if (row.isHead) {
      parts.push(`<text x="${msgX}" y="${y + 5}" font-size="14" font-weight="700" fill="${theme.accent}">${esc(headTag)}</text>`);
      parts.push(`<text x="${msgX + 128}" y="${y + 5}" font-size="15" font-weight="400" fill="${theme.text}">${esc(row.message)}</text>`);
    } else {
      parts.push(`<text x="${msgX}" y="${y + 5}" font-size="15" font-weight="400" fill="${theme.text}">${esc(row.message)}</text>`);
    }

    parts.push(`<text x="1232" y="${y + 5}" text-anchor="end" font-size="14" font-weight="400" fill="${theme.secondary}">${esc(row.date)}</text>`);
    parts.push(`</g>`);
  });

  return baseSvg({
    width,
    height,
    theme,
    css,
    body: parts.join('\n'),
    title: 'About — git log',
  });
}

async function renderStackCard(config, theme) {
  const width = 1280;
  const height = 340;
  const tools = (config.stack ?? []).slice(0, 16);
  const title = 'Tech Stack';
  const allText = `${title}${tools.map((t) => t.name).join('')}`;
  const fontCss = await buildSubsetFontCss(allText, { includeBold: true });

  const css = `
${fontCss}
@keyframes flipTile {
  0%, 96%, 100% { opacity: 0; transform: scaleX(0); }
  7%, 86% { opacity: 1; transform: scaleX(1); }
}
.tile { transform-box: fill-box; transform-origin: center; animation: flipTile 12s linear infinite both; }
`;

  const parts = [];
  parts.push(`<text x="44" y="42" font-size="16" font-weight="700" fill="${theme.text}">${esc(title)}</text>`);

  const cols = 8;
  const tileW = 126;
  const tileH = 116;
  const gapX = 24;
  const gapY = 20;
  const startX = 48;
  const startY = 68;

  tools.forEach((tool, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = startX + col * (tileW + gapX);
    const y = startY + row * (tileH + gapY);
    const delay = (idx * 0.08).toFixed(2);

    parts.push(`<g class="tile" style="animation-delay:${delay}s">`);
    parts.push(`<rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="10" fill="${theme.surface}" stroke="${theme.border}"/>`);
    parts.push(
      renderIconSvg(tool.icon || tool.name, {
        x: x + (tileW - 40) / 2,
        y: y + 20,
        size: 40,
        color: theme.accent,
      })
    );
    parts.push(
      `<text x="${x + tileW / 2}" y="${y + 92}" text-anchor="middle" font-size="13" font-weight="400" fill="${theme.text}">${esc(tool.name)}</text>`
    );
    parts.push(`</g>`);
  });

  return baseSvg({
    width,
    height,
    theme,
    css,
    body: parts.join('\n'),
    title: 'Tech Stack',
  });
}

async function renderStatsCard(data, theme) {
  const width = 630;
  const height = 340;
  const title = 'GitHub Stats';
  const sampleLabel = data.isSample ? 'Sample data' : '';

  const metrics = [
    { label: 'Commits', value: data.stats.commits },
    { label: 'PRs', value: data.stats.pullRequests },
    { label: 'Issues', value: data.stats.issues },
    { label: 'Stars', value: data.stats.stars },
    { label: 'Repos', value: data.stats.repos },
  ];

  const allText = `${title}${sampleLabel}${metrics.map((m) => `${m.label}${m.value}`).join('')}`;
  const fontCss = await buildSubsetFontCss(allText, { includeBold: true });

  const css = `
${fontCss}
@keyframes dropBlock {
  0%, 96%, 100% { opacity: 0; transform: translateY(-18px); }
  7%, 86% { opacity: 1; transform: translateY(0); }
}
@keyframes fadeNum {
  0%, 96%, 100% { opacity: 0; }
  12%, 86% { opacity: 1; }
}
.blk { animation: dropBlock 12s linear infinite both; }
.num { animation: fadeNum 12s linear infinite both; }
`;

  const parts = [];
  parts.push(`<text x="36" y="42" font-size="16" font-weight="700" fill="${theme.text}">${esc(title)}</text>`);
  if (sampleLabel) {
    parts.push(`<text x="594" y="42" text-anchor="end" font-size="12" fill="${theme.secondary}">${esc(sampleLabel)}</text>`);
  }

  const baseY = 278;
  const blockW = 36;
  const blockH = 14;
  const blockGap = 4;
  const colPitch = 112;
  const startX = 68;

  metrics.forEach((m, colIdx) => {
    const x = startX + colIdx * colPitch;
    const count = m.value <= 0 ? 0 : Math.min(10, Math.max(1, Math.round(Math.log10(m.value + 1) * 3.1)));

    // Subtle baseline slot
    parts.push(`<rect x="${x}" y="${baseY}" width="${blockW}" height="3" rx="1.5" fill="${theme.border}"/>`);

    for (let b = 0; b < count; b++) {
      const y = baseY - (b + 1) * (blockH + blockGap);
      const shade = theme.squares[Math.min(4, 1 + Math.floor((b / 10) * 4))];
      const delay = (colIdx * 0.14 + b * 0.06).toFixed(2);
      parts.push(`<rect class="blk" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${blockW}" height="${blockH}" rx="2" fill="${shade}"/>`);
    }

    const topY = count > 0 ? baseY - count * (blockH + blockGap) - 10 : baseY - 12;
    const numDelay = (colIdx * 0.14 + count * 0.06 + 0.1).toFixed(2);
    parts.push(
      `<text class="num" style="animation-delay:${numDelay}s" x="${x + blockW / 2}" y="${topY}" text-anchor="middle" font-size="15" font-weight="700" fill="${theme.text}">${esc(m.value)}</text>`
    );
    parts.push(
      `<text x="${x + blockW / 2}" y="${baseY + 26}" text-anchor="middle" font-size="13" fill="${theme.secondary}">${esc(m.label)}</text>`
    );
  });

  return baseSvg({
    width,
    height,
    theme,
    css,
    body: parts.join('\n'),
    title: 'GitHub Stats',
  });
}

async function renderLanguagesCard(data, theme) {
  const width = 630;
  const height = 340;
  const title = 'Top Languages';
  const sampleLabel = data.isSample ? 'Sample data' : '';

  const LANG_COLOR_OVERRIDES = {
    Python: '#E34C26',
    HTML: '#2DD4BF',
    TypeScript: '#F1E05A',
    JavaScript: '#3178C6',
  };
  const totalSize = data.languages.reduce((s, l) => s + l.size, 0) || 1;
  const topLangs = data.languages.slice(0, 5).map((l) => ({
    name: l.name,
    color: LANG_COLOR_OVERRIDES[l.name] || l.color,
    pct: Math.max(1, Math.round((l.size / totalSize) * 100)),
  }));

  // Normalize to 100 squares
  let sumPct = topLangs.reduce((s, l) => s + l.pct, 0);
  if (sumPct < 100 && data.languages.length > 5) {
    topLangs.push({ name: 'Other', color: theme.secondary, pct: 100 - sumPct });
    sumPct = 100;
  } else if (sumPct !== 100 && topLangs.length > 0) {
    topLangs[0].pct += 100 - sumPct;
  }

  const cells = [];
  for (const lang of topLangs) {
    for (let i = 0; i < lang.pct && cells.length < 100; i++) {
      cells.push(lang.color);
    }
  }
  while (cells.length < 100) cells.push(theme.squares[0]);

  const allText = `${title}${sampleLabel}${topLangs.map((l) => `${l.name}${l.pct}%`).join('')}`;
  const fontCss = await buildSubsetFontCss(allText, { includeBold: true });

  const css = `
${fontCss}
@keyframes fillCell {
  0%, 96%, 100% { opacity: 0; transform: scale(0.4); }
  5%, 86% { opacity: 1; transform: scale(1); }
}
.lcell { transform-box: fill-box; transform-origin: center; animation: fillCell 12s linear infinite both; }
`;

  const parts = [];
  parts.push(`<text x="36" y="42" font-size="16" font-weight="700" fill="${theme.text}">${esc(title)}</text>`);
  if (sampleLabel) {
    parts.push(`<text x="594" y="42" text-anchor="end" font-size="12" fill="${theme.secondary}">${esc(sampleLabel)}</text>`);
  }

  // 10x10 grid
  const sqSize = 19;
  const sqGap = 4;
  const gX0 = 40;
  const gY0 = 72;

  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const x = gX0 + c * (sqSize + sqGap);
    const y = gY0 + r * (sqSize + sqGap);
    const delay = (i * 0.016).toFixed(3);
    parts.push(`<rect x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="3" fill="${theme.squares[0]}"/>`);
    parts.push(`<rect class="lcell" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="3" fill="${cells[i]}"/>`);
  }

  // Legend
  const legX = 312;
  const legY0 = 92;
  topLangs.forEach((lang, idx) => {
    const y = legY0 + idx * 36;
    parts.push(`<rect x="${legX}" y="${y - 12}" width="14" height="14" rx="3" fill="${lang.color}"/>`);
    parts.push(`<text x="${legX + 24}" y="${y}" font-size="14" font-weight="700" fill="${theme.text}">${esc(lang.name)}</text>`);
    parts.push(`<text x="590" y="${y}" text-anchor="end" font-size="14" fill="${theme.secondary}">${lang.pct}%</text>`);
  });

  return baseSvg({
    width,
    height,
    theme,
    css,
    body: parts.join('\n'),
    title: 'Top Languages',
  });
}

async function renderStreakCard(data, theme) {
  const width = 1280;
  const height = 300;
  const title = 'Contribution Streak';
  const sampleLabel = data.isSample ? 'Sample data' : '';
  const weeks = data.calendar?.weeks ?? [];
  const streak = computeStreaks(weeks);

  const statItems = [
    {
      label: 'Total Contributions',
      value: `${data.calendar?.totalContributions ?? 0}`,
      sub: 'Last 12 months',
    },
    {
      label: 'Current Streak',
      value: `${streak.current} days`,
      sub: formatDateRange(streak.currentStart, streak.currentEnd),
    },
    {
      label: 'Longest Streak',
      value: `${streak.longest} days`,
      sub: formatDateRange(streak.longestStart, streak.longestEnd),
    },
  ];

  const allText = `${title}${sampleLabel}${statItems.map((s) => `${s.label}${s.value}${s.sub}`).join('')}`;
  const fontCss = await buildSubsetFontCss(allText, { includeBold: true });

  const levelMap = {
    NONE: 0,
    FIRST_QUARTILE: 1,
    SECOND_QUARTILE: 2,
    THIRD_QUARTILE: 3,
    FOURTH_QUARTILE: 4,
  };

  const css = `
${fontCss}
@keyframes dayIn {
  0%, 96%, 100% { opacity: 0; }
  5%, 86% { opacity: 1; }
}
@keyframes streakGlow {
  0%, 16%, 96%, 100% { opacity: 0; transform: scale(0.7); }
  22%, 86% { opacity: 1; transform: scale(1); }
}
.day { animation: dayIn 12s linear infinite both; }
.sday { transform-box: fill-box; transform-origin: center; animation: streakGlow 12s linear infinite both; }
`;

  const parts = [];
  parts.push(`<text x="44" y="42" font-size="16" font-weight="700" fill="${theme.text}">${esc(title)}</text>`);
  if (sampleLabel) {
    parts.push(`<text x="1236" y="42" text-anchor="end" font-size="12" fill="${theme.secondary}">${esc(sampleLabel)}</text>`);
  }

  // Contribution graph (53 weeks x 7 days)
  const sq = 12;
  const pitch = 15;
  const gx0 = 44;
  const gy0 = 84;
  let streakIdx = 0;

  weeks.slice(-53).forEach((week, wIdx) => {
    (week.contributionDays || []).forEach((day, dIdx) => {
      const x = gx0 + wIdx * pitch;
      const y = gy0 + dIdx * pitch;
      const lvl = levelMap[day.contributionLevel] ?? 0;
      const baseDelay = (wIdx * 0.015).toFixed(3);
      parts.push(`<rect class="day" style="animation-delay:${baseDelay}s" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2" fill="${theme.squares[lvl]}"/>`);

      if (streak.longestDates.has(day.date)) {
        const sDelay = (0.7 + streakIdx * 0.035).toFixed(3);
        streakIdx += 1;
        parts.push(`<rect class="sday" style="animation-delay:${sDelay}s" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2" fill="${theme.accent}" stroke="${theme.text}" stroke-width="1"/>`);
      }
    });
  });

  // Right side stats
  const rx = 886;
  statItems.forEach((item, idx) => {
    const y = 94 + idx * 72;
    parts.push(`<rect x="${rx}" y="${y - 14}" width="4" height="44" rx="2" fill="${idx === 2 ? theme.accent : theme.squares[2]}"/>`);
    parts.push(`<text x="${rx + 18}" y="${y}" font-size="13" fill="${theme.secondary}">${esc(item.label)}</text>`);
    parts.push(`<text x="${rx + 18}" y="${y + 24}" font-size="22" font-weight="700" fill="${theme.text}">${esc(item.value)}</text>`);
    parts.push(`<text x="${rx + 210}" y="${y + 24}" font-size="12" fill="${theme.secondary}">${esc(item.sub)}</text>`);
  });

  return baseSvg({
    width,
    height,
    theme,
    css,
    body: parts.join('\n'),
    title: 'Contribution Streak',
  });
}

async function renderProjectsHeadingCard(theme) {
  const width = 1280;
  const height = 76;
  const title = 'Featured Projects';
  const fontCss = await buildSubsetFontCss(title, { includeBold: true });

  const css = `
${fontCss}
@keyframes sqPulse {
  0%, 96%, 100% { opacity: 0.25; }
  12%, 86% { opacity: 1; }
}
.psq { animation: sqPulse 12s linear infinite both; }
`;

  const parts = [];
  parts.push(`<text x="44" y="45" font-size="18" font-weight="700" fill="${theme.text}">${esc(title)}</text>`);
  for (let i = 0; i < 4; i++) {
    const x = 1148 + i * 22;
    parts.push(`<rect class="psq" style="animation-delay:${(i * 0.15).toFixed(2)}s" x="${x}" y="30" width="14" height="14" rx="2" fill="${theme.squares[i + 1]}"/>`);
  }

  return baseSvg({
    width,
    height,
    theme,
    css,
    body: parts.join('\n'),
    title: 'Featured Projects',
  });
}

async function renderProjectCard(project, index, theme) {
  const width = 630;
  const height = 216;
  const lines = wrapText(project.description, 52).slice(0, 2);
  const tags = (project.tags ?? []).slice(0, 3);

  const allText = `${project.name}${lines.join('')}${project.language}${tags.join('')}`;
  const fontCss = await buildSubsetFontCss(allText, { includeBold: true });

  const css = `
${fontCss}
@keyframes cardBuild {
  0%, 96%, 100% { opacity: 0; transform: translateY(6px); }
  8%, 86% { opacity: 1; transform: translateY(0); }
}
.proj { animation: cardBuild 12s linear infinite both; }
`;

  const parts = [];
  parts.push(`<g class="proj" style="animation-delay:${(index * 0.12).toFixed(2)}s">`);
  parts.push(`<rect x="34" y="32" width="12" height="12" rx="2" fill="${theme.accent}"/>`);
  parts.push(`<text x="56" y="43" font-size="18" font-weight="700" fill="${theme.text}">${esc(project.name)}</text>`);

  // Description lines
  lines.forEach((line, i) => {
    parts.push(`<text x="34" y="${82 + i * 24}" font-size="14" fill="${theme.secondary}">${esc(line)}</text>`);
  });

  // Bottom row: language square dot + name, and tags
  const bottomY = 174;
  parts.push(`<rect x="34" y="${bottomY - 11}" width="12" height="12" rx="2" fill="${project.languageColor || theme.accent}"/>`);
  parts.push(`<text x="54" y="${bottomY}" font-size="13" font-weight="700" fill="${theme.text}">${esc(project.language)}</text>`);

  let tagX = 596;
  for (let i = tags.length - 1; i >= 0; i--) {
    const tag = tags[i];
    const tagW = tag.length * 8 + 18;
    tagX -= tagW;
    parts.push(`<rect x="${tagX}" y="${bottomY - 17}" width="${tagW}" height="24" rx="4" fill="${theme.surface}" stroke="${theme.border}"/>`);
    parts.push(`<text x="${tagX + tagW / 2}" y="${bottomY - 1}" text-anchor="middle" font-size="12" fill="${theme.secondary}">${esc(tag)}</text>`);
    tagX -= 8;
  }

  parts.push(`</g>`);

  return baseSvg({
    width,
    height,
    theme,
    css,
    body: parts.join('\n'),
    title: `${project.name} — ${project.description}`,
  });
}

async function renderLinkCard(link, index, theme) {
  const width = 300;
  const height = 92;
  const allText = `${link.label}${link.handle}`;
  const fontCss = await buildSubsetFontCss(allText, { includeBold: true });

  const css = `
${fontCss}
@keyframes btnPop {
  0%, 96%, 100% { opacity: 0; transform: scale(0.95); }
  8%, 86% { opacity: 1; transform: scale(1); }
}
.btn { transform-box: fill-box; transform-origin: center; animation: btnPop 12s linear infinite both; }
`;

  const parts = [];
  parts.push(`<g class="btn" style="animation-delay:${(index * 0.1).toFixed(2)}s">`);
  parts.push(`<rect x="18" y="20" width="52" height="52" rx="8" fill="${theme.surface}" stroke="${theme.border}"/>`);
  parts.push(
    renderIconSvg(link.icon || link.label, {
      x: 31,
      y: 33,
      size: 26,
      color: theme.accent,
    })
  );
  parts.push(`<text x="84" y="42" font-size="15" font-weight="700" fill="${theme.text}">${esc(link.label)}</text>`);
  parts.push(`<text x="84" y="64" font-size="12" fill="${theme.secondary}">${esc(link.handle)}</text>`);
  parts.push(`</g>`);

  return baseSvg({
    width,
    height,
    theme,
    css,
    body: parts.join('\n'),
    title: `${link.label} (${link.handle})`,
  });
}

async function renderFooterCard(theme) {
  const width = 1280;
  const height = 92;
  const cmd = '$ git push origin main';
  const done = 'Everything up-to-date';
  const fontCss = await buildSubsetFontCss(`${cmd}${done}`, { includeBold: true });

  const css = `
${fontCss}
@keyframes barSq {
  0%, 96%, 100% { opacity: 0.2; }
  12%, 86% { opacity: 1; }
}
@keyframes doneText {
  0%, 16%, 96%, 100% { opacity: 0; }
  22%, 86% { opacity: 1; }
}
.fsq { animation: barSq 12s linear infinite both; }
.fdone { animation: doneText 12s linear infinite both; }
`;

  const parts = [];
  parts.push(`<text x="44" y="52" font-size="15" font-weight="700" fill="${theme.text}">${esc(cmd)}</text>`);

  const count = 24;
  const barX0 = 310;
  for (let i = 0; i < count; i++) {
    const x = barX0 + i * 24;
    const shade = theme.squares[1 + (i % 4)];
    const delay = (i * 0.05).toFixed(2);
    parts.push(`<rect class="fsq" style="animation-delay:${delay}s" x="${x}" y="39" width="16" height="16" rx="2" fill="${shade}"/>`);
  }

  parts.push(`<text class="fdone" x="1236" y="52" text-anchor="end" font-size="15" font-weight="700" fill="${theme.accent}">${esc(done)}</text>`);

  return baseSvg({
    width,
    height,
    theme,
    css,
    body: parts.join('\n'),
    title: 'git push origin main — Everything up-to-date',
  });
}

function pictureBlock({ baseUrl, name, alt, width, hashes }) {
  const darkFile = `${name}-dark.svg`;
  const lightFile = `${name}-light.svg`;
  const darkV = hashes?.get(darkFile) ? `?v=${hashes.get(darkFile)}` : '';
  const lightV = hashes?.get(lightFile) ? `?v=${hashes.get(lightFile)}` : '';
  const darkSrc = `${baseUrl}/${darkFile}${darkV}`;
  const lightSrc = `${baseUrl}/${lightFile}${lightV}`;
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="${darkSrc}"><source media="(prefers-color-scheme: light)" srcset="${lightSrc}"><img src="${lightSrc}" alt="${esc(alt)}" width="${width}"></picture>`;
}

function buildReadme(config, hashes) {
  const projects = config.projects ?? [];
  const links = config.links ?? [];
  const branch = config.branch || 'main';
  const baseUrl = `https://raw.githubusercontent.com/${config.username}/${config.username}/${branch}/profile/cards`;

  const projectPairs = [];
  for (let i = 0; i < projects.length; i += 2) {
    const pair = projects.slice(i, i + 2).map((p, offset) => {
      const idx = i + offset;
      return `<a href="${esc(p.url)}">${pictureBlock({
        baseUrl,
        name: `project-${idx}`,
        alt: `${p.name}: ${p.description}`,
        width: '49%',
        hashes,
      })}</a>`;
    });
    projectPairs.push(`<p align="center">\n  ${pair.join(' ')}\n</p>`);
  }

  const linkItems = links.map(
    (l, idx) =>
      `<a href="${esc(l.url)}">${pictureBlock({
        baseUrl,
        name: `link-${idx}`,
        alt: `${l.label} (${l.handle})`,
        width: '23%',
        hashes,
      })}</a>`
  );

  return `<p align="center">
  ${pictureBlock({ baseUrl, name: 'header', alt: `${config.headerName || config.username} — ${config.role}`, width: '100%', hashes })}
</p>

<p align="center">
  ${pictureBlock({ baseUrl, name: 'about', alt: 'About — git log', width: '100%', hashes })}
</p>

<p align="center">
  ${pictureBlock({ baseUrl, name: 'stack', alt: 'Tech Stack', width: '100%', hashes })}
</p>

<p align="center">
  ${pictureBlock({ baseUrl, name: 'stats', alt: 'GitHub Stats', width: '49%', hashes })} ${pictureBlock({ baseUrl, name: 'languages', alt: 'Top Languages', width: '49%', hashes })}
</p>

<p align="center">
  ${pictureBlock({ baseUrl, name: 'streak', alt: 'Contribution Streak', width: '100%', hashes })}
</p>

<p align="center">
  ${pictureBlock({ baseUrl, name: 'projects-heading', alt: 'Featured Projects', width: '100%', hashes })}
</p>

${projectPairs.join('\n\n')}

<p align="center">
  ${linkItems.join(' ')}
</p>

<p align="center">
  ${pictureBlock({ baseUrl, name: 'footer', alt: 'git push origin main — Everything up-to-date', width: '100%', hashes })}
</p>
`;
}

function validateSvg(svg, filename) {
  if (!svg.startsWith('<svg ') || !svg.trimEnd().endsWith('</svg>')) {
    throw new Error(`Invalid SVG root in ${filename}`);
  }
  if (/<script[\s>]/i.test(svg)) {
    throw new Error(`Disallowed <script> tag in ${filename}`);
  }
  if (/http:\/\/|https:\/\//i.test(svg.replace('xmlns="http://www.w3.org/2000/svg"', ''))) {
    throw new Error(`External URL found in ${filename}`);
  }
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));

  let data;
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8');
    data = { ...JSON.parse(raw), isSample: false };
    console.log('Loaded fetched GitHub data from profile/data/github.json');
  } catch {
    data = getSampleData(config.username);
    console.log('No profile/data/github.json found; using sample data.');
  }

  const portraitMatrix = await readPortraitMatrix(config.photo || 'profile/photo.png');
  await fs.mkdir(CARDS_DIR, { recursive: true });

  const accentName = config.accent || 'red';
  let renderedCount = 0;
  const hashes = new Map();

  for (const mode of ['light', 'dark']) {
    const theme = getTheme(mode, accentName);

    const files = new Map([
      [`header-${mode}.svg`, await renderHeaderCard(config, theme, portraitMatrix)],
      [`about-${mode}.svg`, await renderAboutCard(config, theme)],
      [`stack-${mode}.svg`, await renderStackCard(config, theme)],
      [`stats-${mode}.svg`, await renderStatsCard(data, theme)],
      [`languages-${mode}.svg`, await renderLanguagesCard(data, theme)],
      [`streak-${mode}.svg`, await renderStreakCard(data, theme)],
      [`projects-heading-${mode}.svg`, await renderProjectsHeadingCard(theme)],
      [`footer-${mode}.svg`, await renderFooterCard(theme)],
    ]);

    for (let i = 0; i < (config.projects ?? []).length; i++) {
      files.set(`project-${i}-${mode}.svg`, await renderProjectCard(config.projects[i], i, theme));
    }

    for (let i = 0; i < (config.links ?? []).length; i++) {
      files.set(`link-${i}-${mode}.svg`, await renderLinkCard(config.links[i], i, theme));
    }

    for (const [name, content] of files.entries()) {
      validateSvg(content, name);
      await fs.writeFile(path.join(CARDS_DIR, name), content, 'utf8');
      hashes.set(name, crypto.createHash('sha1').update(content).digest('hex').slice(0, 8));
      renderedCount += 1;
    }
  }

  const readme = buildReadme(config, hashes);
  await fs.writeFile(README_PATH, readme, 'utf8');
  console.log(`Rendered ${renderedCount} SVG cards to profile/cards/ and updated README.md`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
