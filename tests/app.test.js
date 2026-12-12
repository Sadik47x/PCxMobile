import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DeviceApprovalManager } from '../src/approval.js';
import { createServerContext } from '../src/app.js';
import { sanitizeFilename, sanitizeRelativeSegments } from '../src/files.js';
import { getLocalInterfaces } from '../src/network.js';
import { PinManager } from '../src/pin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

describe('Security & Sanitization Units', () => {
  it('sanitizes traversal and reserved Windows filenames', () => {
    assert.equal(sanitizeFilename('../../evil<file>:name?.mp4'), 'evil_file__name_.mp4');
    assert.equal(sanitizeFilename('CON.txt'), '_CON.txt');
    assert.deepEqual(sanitizeRelativeSegments('../Trip/../Day1/img.jpg'), ['Trip', 'Day1', 'img.jpg']);
  });

  it('enforces PIN lock, HMAC cookies, and PIN rotation invalidation', () => {
    const pm = new PinManager();
    const remoteReq = { socket: { remoteAddress: '192.168.1.50' }, headers: {} };
    assert.equal(pm.isAuthorized(remoteReq), true);

    pm.setPin({ enabled: true, code: '4829' });
    assert.equal(pm.isAuthorized(remoteReq), false);

    assert.equal(pm.verifyAttempt('192.168.1.50', '0000').ok, false);
    const okRes = pm.verifyAttempt('192.168.1.50', '4829');
    assert.equal(okRes.ok, true);

    const cookie = okRes.cookieHeader.split(';')[0];
    assert.equal(pm.isAuthorized({ ...remoteReq, headers: { cookie } }), true);

    pm.regenerate();
    assert.equal(pm.isAuthorized({ ...remoteReq, headers: { cookie } }), false);
  });

  it('enforces DeviceApprovalManager pending -> allowed -> blocked transitions', () => {
    const am = new DeviceApprovalManager();
    assert.equal(am.required, true);

    const req = { socket: { remoteAddress: '192.168.1.77' }, headers: { 'user-agent': 'Android' } };
    const dev = am.ensureDevice(req);
    assert.equal(dev.status, 'pending');

    const cookie = dev.cookieHeader.split(';')[0];
    am.setDecision(dev.id, 'allowed');
    assert.equal(am.getStatus({ ...req, headers: { ...req.headers, cookie } }), 'allowed');

    am.setDecision(dev.id, 'blocked');
    assert.equal(am.getStatus({ ...req, headers: { ...req.headers, cookie } }), 'blocked');
  });
});

describe('Server Integration Suite', () => {
  let ctx;
  let tempRoot;
  let baseUrl;
  let port;

  before(async () => {
    tempRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'pcxmobile-test-'));
    await fs.promises.symlink(
      path.join(PROJECT_ROOT, 'public'),
      path.join(tempRoot, 'public'),
      'junction'
    );
    await fs.promises.symlink(
      path.join(PROJECT_ROOT, 'node_modules'),
      path.join(tempRoot, 'node_modules'),
      'junction'
    );

    ctx = await createServerContext({ rootDir: tempRoot, basePort: 0 });
    const info = await ctx.listen();
    port = info.port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    if (ctx) await ctx.close();
    if (tempRoot) await fs.promises.rm(tempRoot, { recursive: true, force: true });
  });

  it('serves health, all 3 pages, bundled offline fonts, and security headers', async () => {
    const health = await (await fetch(`${baseUrl}/api/health`)).json();
    assert.equal(health.status, 'ok');

    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    assert.equal(homeRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(homeRes.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(homeRes.headers.get('referrer-policy'), 'no-referrer');
    assert((await homeRes.text()).includes('Open Transfer Studio'));

    assert.equal((await fetch(`${baseUrl}/transfer`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/guide`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/mobile`)).status, 200);

    const fontCss = await (await fetch(`${baseUrl}/fonts/fredoka/latin-600.css`)).text();
    const match = /url\(([^)]+\.woff2)\)/.exec(fontCss);
    assert(match);
    const woffRes = await fetch(`${baseUrl}/fonts/fredoka/${match[1].replace(/['"./]+/, '')}`);
    assert.equal(woffRes.status, 200);
  });

  it('handles malformed JSON cleanly without stack leaks', async () => {
    const res = await fetch(`${baseUrl}/api/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{broken-json',
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.error, 'Invalid JSON payload');
  });

  it('streams binary upload/download with SHA-256 verification and HTTP 206 ranges', async () => {
    const buf = crypto.randomBytes(5 * 1024 * 1024 + 123);
    const expectedHash = crypto.createHash('sha256').update(buf).digest('hex');

    const up = await (
      await fetch(`${baseUrl}/api/upload`, {
        method: 'POST',
        headers: {
          'X-File-Name': encodeURIComponent('test movie (cute).bin'),
          'X-File-Size': String(buf.length),
          'Content-Type': 'application/octet-stream',
        },
        body: buf,
      })
    ).json();
    assert.equal(up.ok, true);

    const files = await (await fetch(`${baseUrl}/api/files`)).json();
    const item = files.inbox.find((f) => f.name === up.file.name);
    assert(item);

    const dl = Buffer.from(await (await fetch(`${baseUrl}${item.downloadUrl}`)).arrayBuffer());
    assert.equal(crypto.createHash('sha256').update(dl).digest('hex'), expectedHash);

    const rangeRes = await fetch(`${baseUrl}${item.downloadUrl}`, {
      headers: { Range: 'bytes=500-999' },
    });
    assert.equal(rangeRes.status, 206);
    const slice = Buffer.from(await rangeRes.arrayBuffer());
    assert.equal(Buffer.compare(slice, buf.subarray(500, 1000)), 0);

    await fetch(`${baseUrl}/api/inbox/${item.id}`, { method: 'DELETE' });
  });

  it('supports resumable chunked uploads across pause/reconnect', async () => {
    const payload = crypto.randomBytes(6 * 1024 * 1024 + 999);
    const expectedHash = crypto.createHash('sha256').update(payload).digest('hex');
    const fingerprint = `fp-${payload.length}`;

    const init1 = await (
      await fetch(`${baseUrl}/api/upload/init`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: 'chunked.mp4', totalSize: payload.length, fingerprint }),
      })
    ).json();
    assert.equal(init1.offset, 0);

    const split = 2 * 1024 * 1024;
    await fetch(`${baseUrl}/api/upload/${init1.uploadId}/chunk?offset=0`, {
      method: 'POST',
      body: payload.subarray(0, split),
    });

    const init2 = await (
      await fetch(`${baseUrl}/api/upload/init`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: 'chunked.mp4', totalSize: payload.length, fingerprint }),
      })
    ).json();
    assert.equal(init2.resumed, true);
    assert.equal(init2.offset, split);

    await fetch(`${baseUrl}/api/upload/${init2.uploadId}/chunk?offset=${split}`, {
      method: 'POST',
      body: payload.subarray(split),
    });

    const fin = await (
      await fetch(`${baseUrl}/api/upload/${init2.uploadId}/finish`, { method: 'POST' })
    ).json();
    assert.equal(fin.ok, true);

    const dl = Buffer.from(
      await (await fetch(`${baseUrl}/api/inbox/${fin.file.id}/download`)).arrayBuffer()
    );
    assert.equal(crypto.createHash('sha256').update(dl).digest('hex'), expectedHash);
    await fetch(`${baseUrl}/api/inbox/${fin.file.id}`, { method: 'DELETE' });
  });

  it('supports dropped folders, direct linking, streaming ZIPs, inline preview, and auto-expire', async () => {
    const directDir = path.join(tempRoot, 'sample-folder');
    await fs.promises.mkdir(directDir, { recursive: true });
    await fs.promises.writeFile(path.join(directDir, 'hello.txt'), 'Direct file data');

    const browse = await (
      await fetch(`${baseUrl}/api/host/browse?path=${encodeURIComponent(tempRoot)}`)
    ).json();
    assert.equal(browse.ok, true);
    assert(browse.items.some((i) => i.name === 'sample-folder'));

    const link = await (
      await fetch(`${baseUrl}/api/outbox/link-paths`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: [directDir, path.join(directDir, 'hello.txt')] }),
      })
    ).json();
    assert.equal(link.added.length, 2);

    const files = await (await fetch(`${baseUrl}/api/files`)).json();
    const folderItem = files.outbox.find((x) => x.isFolder && x.name === 'sample-folder');
    const fileItem = files.outbox.find((x) => !x.isFolder && x.name === 'hello.txt');
    assert(folderItem && fileItem);

    // Inline preview must not increment download count
    const prev = await fetch(`${baseUrl}${fileItem.previewUrl}`);
    assert.equal(prev.status, 200);
    assert(prev.headers.get('content-disposition')?.startsWith('inline'));

    // Folder & Bundle ZIP signatures ('PK')
    const folderZip = Buffer.from(await (await fetch(`${baseUrl}${folderItem.downloadUrl}`)).arrayBuffer());
    assert.equal(folderZip[0], 0x50);
    assert.equal(folderZip[1], 0x4b);

    const allZip = Buffer.from(await (await fetch(`${baseUrl}/api/outbox/download-all.zip`)).arrayBuffer());
    assert.equal(allZip[0], 0x50);
    assert.equal(allZip[1], 0x4b);

    // Auto-expire after download
    await fetch(`${baseUrl}/api/host/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoExpireMode: 'after_download' }),
    });
    await fetch(`${baseUrl}${fileItem.downloadUrl}`);
    await wait(100);
    const afterExpire = await (await fetch(`${baseUrl}/api/files`)).json();
    assert(!afterExpire.outbox.some((x) => x.id === fileItem.id));

    await fetch(`${baseUrl}/api/host/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoExpireMode: 'off' }),
    });
    await fetch(`${baseUrl}/api/outbox`, { method: 'DELETE' });
    assert.equal(fs.existsSync(path.join(directDir, 'hello.txt')), true);
  });

  it('enforces default approval, 2-tab deduplication, /bye disconnect, and host disconnect over LAN', async () => {
    const lanIp = getLocalInterfaces()[0]?.address;
    if (!lanIp) return;

    const status = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.equal(status.settings.approvalRequired, true);

    const hostWs = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const deviceUpdates = [];
    const approvalUpdates = [];
    await new Promise((res, rej) => {
      hostWs.addEventListener('open', res, { once: true });
      hostWs.addEventListener('error', rej, { once: true });
    });
    hostWs.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.type === 'devices_updated') deviceUpdates.push(msg.devices);
      if (msg.type === 'approval_list_updated') approvalUpdates.push(msg.approvals);
    });

    const mInit = await fetch(`http://${lanIp}:${port}/api/status`);
    const mJson = await mInit.json();
    assert.equal(mJson.approvalStatus, 'pending');
    const cookie = mInit.headers.get('set-cookie')?.split(';')[0];
    assert(cookie);

    await wait(120);
    const pending = approvalUpdates.at(-1)?.filter((d) => d.status === 'pending') || [];
    assert.equal(pending.length, 1);

    const m1 = new WebSocket(`ws://${lanIp}:${port}/ws?tabId=t1`, { headers: { Cookie: cookie } });
    const m2 = new WebSocket(`ws://${lanIp}:${port}/ws?tabId=t2`, { headers: { Cookie: cookie } });
    await Promise.all([
      new Promise((res) => m1.addEventListener('open', res, { once: true })),
      new Promise((res) => m2.addEventListener('open', res, { once: true })),
    ]);
    await wait(100);
    assert.equal(deviceUpdates.at(-1)?.length || 0, 0);

    await fetch(`${baseUrl}/api/host/devices/${encodeURIComponent(pending[0].id)}/allow`, {
      method: 'POST',
    });
    await wait(120);
    assert.equal(deviceUpdates.at(-1).length, 1);

    await fetch(`http://${lanIp}:${port}/api/mobile/bye?tabId=t1`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    await wait(100);
    assert.equal(deviceUpdates.at(-1).length, 1);

    m2.send(JSON.stringify({ type: 'bye' }));
    await wait(120);
    assert.equal(deviceUpdates.at(-1).length, 0);

    const m3 = new WebSocket(`ws://${lanIp}:${port}/ws?tabId=t3`, { headers: { Cookie: cookie } });
    const m3Msgs = [];
    await new Promise((res) => m3.addEventListener('open', res, { once: true }));
    m3.addEventListener('message', (ev) => m3Msgs.push(JSON.parse(String(ev.data))));
    await wait(100);

    const discKey = deviceUpdates.at(-1)[0].id;
    await fetch(`${baseUrl}/api/host/devices/${encodeURIComponent(discKey)}/disconnect`, {
      method: 'POST',
    });
    await wait(120);
    assert(m3Msgs.some((e) => e.type === 'force_disconnected'));
    assert.equal(deviceUpdates.at(-1).length, 0);

    hostWs.close();
  });
});
