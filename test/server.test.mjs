import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

test('patterns and progress persist, with invalid input rejected', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'shade-knitter-'));
  const port = 31000 + Math.floor(Math.random() * 20000);
  const base = `http://127.0.0.1:${port}`;
  let server;
  async function start() {
    server = spawn(process.execPath, ['server.mjs'], {
      env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DATA_DIR: dir },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    await once(server.stdout, 'data');
  }
  async function stop() {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
  try {
    await start();
    let response = await fetch(`${base}/api/patterns?name=Bad`, { method: 'POST', body: 'not a pdf' });
    assert.equal(response.status, 400);
    response = await fetch(`${base}/api/patterns?name=My%20pattern`, { method: 'POST', body: '%PDF-1.4\nexample' });
    assert.equal(response.status, 201);
    const item = await response.json();
    const path = `${base}/api/patterns/${item.id}`;
    response = await fetch(path, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page: 2, row: 17, line: 42.5, notes: 'Repeat lace' })
    });
    assert.equal(response.status, 200);
    response = await fetch(path, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page: 0, row: 17, line: 42.5, notes: '' })
    });
    assert.equal(response.status, 400);
    response = await fetch(path, { method: 'DELETE', headers: { Origin: 'https://other.example' } });
    assert.equal(response.status, 403);
    await stop();
    await start();
    const items = await (await fetch(`${base}/api/patterns`)).json();
    assert.deepEqual(items.map(({ name, page, row, line, notes }) => ({ name, page, row, line, notes })),
      [{ name: 'My pattern', page: 2, row: 17, line: 42.5, notes: 'Repeat lace' }]);
    response = await fetch(`${path}/file`);
    assert.equal(await response.text(), '%PDF-1.4\nexample');
    assert.equal((await fetch(path, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(`${path}/file`)).status, 404);
  } finally {
    if (server && server.exitCode === null && server.signalCode === null) await stop();
    await rm(dir, { recursive: true, force: true });
  }
});
