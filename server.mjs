import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || join(root, 'data');
const indexPath = join(dataDir, 'patterns.json');
const maxBytes = 50 * 1024 * 1024;
mkdirSync(dataDir, { recursive: true });

function patterns() {
  return existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, 'utf8')) : [];
}

function savePatterns(items) {
  const tmp = `${indexPath}.tmp`;
  writeFileSync(tmp, JSON.stringify(items, null, 2));
  renameSync(tmp, indexPath);
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store'
  });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

async function body(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('File is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const assets = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/app.js': ['public/app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['public/style.css', 'text/css; charset=utf-8'],
  '/pdf.mjs': ['node_modules/pdfjs-dist/build/pdf.mjs', 'text/javascript; charset=utf-8'],
  '/pdf.worker.mjs': ['node_modules/pdfjs-dist/build/pdf.worker.mjs', 'text/javascript; charset=utf-8']
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin) {
      const origin = new URL(req.headers.origin);
      if (origin.host !== req.headers.host || !['http:', 'https:'].includes(origin.protocol)) {
        return send(res, 403, { error: 'Request origin does not match this server.' });
      }
    }

    if (req.method === 'GET' && assets[url.pathname]) {
      const [path, type] = assets[url.pathname];
      return send(res, 200, readFileSync(join(root, path)), type);
    }
    if (url.pathname === '/api/patterns' && req.method === 'GET') {
      return send(res, 200, patterns());
    }
    if (url.pathname === '/api/patterns' && req.method === 'POST') {
      const name = (url.searchParams.get('name') || '').trim();
      if (!name || name.length > 200) return send(res, 400, { error: 'Choose a name of at most 200 characters.' });
      const pdf = await body(req, maxBytes);
      if (pdf.subarray(0, 5).toString() !== '%PDF-') return send(res, 400, { error: 'Please select a PDF file.' });
      const item = { id: randomUUID(), name, page: 1, row: 0, line: 50, notes: '' };
      writeFileSync(join(dataDir, `${item.id}.pdf`), pdf);
      try {
        savePatterns([item, ...patterns()]);
      } catch (error) {
        unlinkSync(join(dataDir, `${item.id}.pdf`));
        throw error;
      }
      return send(res, 201, item);
    }
    const match = url.pathname.match(/^\/api\/patterns\/([0-9a-f-]{36})(\/file)?$/);
    if (match) {
      const items = patterns();
      const item = items.find(entry => entry.id === match[1]);
      if (!item) return send(res, 404, { error: 'Pattern not found.' });
      if (req.method === 'GET' && match[2]) {
        return send(res, 200, readFileSync(join(dataDir, `${item.id}.pdf`)), 'application/pdf');
      }
      if (!match[2] && req.method === 'PATCH') {
        const update = JSON.parse((await body(req, 16 * 1024)).toString());
        if (!update || typeof update !== 'object' ||
            !Number.isSafeInteger(update.page) || update.page < 1 ||
            !Number.isSafeInteger(update.row) || update.row < 0 ||
            typeof update.line !== 'number' || !Number.isFinite(update.line) || update.line < 0 || update.line > 100 ||
            typeof update.notes !== 'string' || update.notes.length > 10000) {
          return send(res, 400, { error: 'Invalid progress.' });
        }
        const latest = patterns();
        const target = latest.find(entry => entry.id === match[1]);
        if (!target) return send(res, 404, { error: 'Pattern not found.' });
        Object.assign(target, { page: update.page, row: update.row, line: update.line, notes: update.notes });
        savePatterns(latest);
        return send(res, 200, target);
      }
      if (!match[2] && req.method === 'DELETE') {
        savePatterns(items.filter(entry => entry.id !== item.id));
        unlinkSync(join(dataDir, `${item.id}.pdf`));
        return send(res, 200, { ok: true });
      }
    }
    return send(res, 404, { error: 'Not found.' });
  } catch (error) {
    if (!res.headersSent) send(res, error instanceof SyntaxError || error.message === 'File is too large.' ? 400 : 500, { error: error.message === 'File is too large.' ? error.message : 'Unable to complete request.' });
  }
});

server.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () => {
  console.log(`Shade Knitter listening on http://${process.env.HOST || '127.0.0.1'}:${process.env.PORT || 3000}`);
});
