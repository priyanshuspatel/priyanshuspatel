import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 4173);

function buildHtml(readmeHtml) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>GitHub Profile Cards Preview</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: #f6f8fa;
      color: #1f2328;
    }
    .bar {
      max-width: 896px;
      margin: 0 auto 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 16px;
      border-radius: 8px;
      border: 1px solid #d0d7de;
      background: #ffffff;
    }
    .modes { display: flex; gap: 8px; }
    button {
      padding: 6px 14px;
      border-radius: 6px;
      border: 1px solid #d0d7de;
      background: #f6f8fa;
      color: inherit;
      cursor: pointer;
      font-weight: 600;
    }
    button.active { background: #1f2328; color: #ffffff; border-color: #1f2328; }
    .readme {
      max-width: 896px;
      margin: 0 auto;
      padding: 32px;
      border-radius: 8px;
      border: 1px solid #d0d7de;
      background: #ffffff;
    }
    .readme p { margin: 0 0 12px; }
    .readme p:last-child { margin-bottom: 0; }
    .readme img { vertical-align: middle; max-width: 100%; height: auto; }
    body.dark { background: #0d1117; color: #e6edf3; }
    body.dark .bar, body.dark .readme { background: #0d1117; border-color: #30363d; }
    body.dark button { background: #21262d; border-color: #30363d; }
    body.dark button.active { background: #e6edf3; color: #0d1117; border-color: #e6edf3; }
  </style>
</head>
<body>
  <div class="bar">
    <strong>GitHub Profile README Preview (896px)</strong>
    <div class="modes">
      <button id="btn-light" class="active" onclick="setMode('light')">Light</button>
      <button id="btn-dark" onclick="setMode('dark')">Dark</button>
    </div>
  </div>
  <main class="readme" id="readme">${readmeHtml}</main>
  <script>
    function setMode(mode) {
      document.body.classList.toggle('dark', mode === 'dark');
      document.getElementById('btn-light').classList.toggle('active', mode === 'light');
      document.getElementById('btn-dark').classList.toggle('active', mode === 'dark');
      document.querySelectorAll('picture img').forEach((img) => {
        const src = img.getAttribute('src');
        img.setAttribute('src', src.replace(/-(light|dark)\\.svg(\\?.*)?$/, '-' + mode + '.svg'));
      });
    }
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/' || urlPath === '/index.html') {
    const readme = await fs.readFile(path.join(ROOT, 'README.md'), 'utf8');
    // Strip <picture> sources and map raw.githubusercontent.com URLs to local files in preview
    const cleanHtml = readme
      .replace(/<picture><source[^>]*><source[^>]*>(<img[^>]*>)<\/picture>/g, '<picture>$1</picture>')
      .replace(/https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[^/]+\/(profile\/cards\/[^"]+)/g, '/$1');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(buildHtml(cleanHtml));
    return;
  }

  const safePath = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(ROOT, safePath);
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const buf = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    const type = ext === '.svg' ? 'image/svg+xml' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type });
    res.end(buf);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Preview server running at http://127.0.0.1:${PORT}`);
});
