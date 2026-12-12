import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';
import { DeviceApprovalManager } from './approval.js';
import { browseDirectory } from './browser.js';
import { AppConfig } from './config.js';
import { FileVault } from './files.js';
import { getDeviceHint, getLocalInterfaces, isLoopbackRequest } from './network.js';
import { PinManager } from './pin.js';

const APP_VERSION = '1.0.0';

function peerGroupKey(peer) {
  return `${peer.ip}::${peer.deviceName}`;
}

export async function createServerContext({
  rootDir,
  dataDir = rootDir,
  basePort = 4321,
  maxPortFallbacks = 15,
}) {
  const publicDir = path.join(rootDir, 'public');
  const fredokaDir = path.join(rootDir, 'node_modules', '@fontsource', 'fredoka');
  const nunitoDir = path.join(rootDir, 'node_modules', '@fontsource', 'nunito');

  const app = express();
  const server = http.createServer(app);
  server.requestTimeout = 0;
  server.timeout = 0;
  server.headersTimeout = 60_000;

  const wss = new WebSocketServer({ server, path: '/ws' });
  const config = new AppConfig(dataDir);
  const vault = new FileVault(dataDir);
  const pinManager = new PinManager();
  const approvalManager = new DeviceApprovalManager();

  await config.load();
  await vault.init();
  approvalManager.setRequired(config.data.approvalRequired);

  let activePort = basePort;
  let selectedIp = null;
  const startedAt = Date.now();
  const notes = [];
  const mobilePeers = new Map();

  function pickSelectedIp(interfaces) {
    if (selectedIp && interfaces.some((i) => i.address === selectedIp)) {
      return selectedIp;
    }
    selectedIp = interfaces[0]?.address || '127.0.0.1';
    return selectedIp;
  }

  async function buildShareInfo() {
    const interfaces = getLocalInterfaces();
    const ip = pickSelectedIp(interfaces);
    const shareUrl = `http://${ip}:${activePort}/transfer`;
    const qrSvg = await QRCode.toString(shareUrl, {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#3D312B',
        light: '#FFFFFF',
      },
    });
    return { interfaces, selectedIp: ip, shareUrl, qrSvg };
  }

  function getRemoteDevicesSummary() {
    const seenKeys = new Set();
    const unique = [];
    for (const [ws, peer] of mobilePeers.entries()) {
      if (ws.approvalStatus !== 'allowed') continue;
      const key = peerGroupKey(peer);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      unique.push({
        id: key,
        deviceId: peer.deviceId,
        ip: peer.ip,
        deviceName: peer.deviceName,
        connectedAt: peer.connectedAt,
      });
    }
    return unique;
  }

  function cleanupPendingIfGone(deviceId) {
    if (!deviceId) return;
    for (const peer of mobilePeers.values()) {
      if (peer.deviceId === deviceId) return;
    }
    const rec = approvalManager.devices.get(deviceId);
    if (rec && rec.status === 'pending') {
      approvalManager.removeDevice(deviceId);
      broadcast(
        { type: 'approval_list_updated', approvals: approvalManager.listAll() },
        { hostOnly: true }
      );
    }
  }

  function broadcast(event, { hostOnly = false } = {}) {
    const payload = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState !== 1) continue;
      if (hostOnly && !client.isHost) continue;
      if (!client.isHost && (!client.isAuthorized || client.approvalStatus !== 'allowed')) continue;
      client.send(payload);
    }
  }

  function notifyDeviceClients(deviceId, event) {
    const payload = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState !== 1) continue;
      if (!client.isHost && client.deviceId === deviceId) {
        client.approvalStatus = event.type === 'approval_granted' ? 'allowed' : 'blocked';
        client.send(payload);
      }
    }
  }

  function requireHost(req, res, next) {
    if (!isLoopbackRequest(req)) {
      return res.status(403).json({ error: 'Host PC only' });
    }
    next();
  }

  function requireAuthorized(req, res, next) {
    if (!pinManager.isAuthorized(req)) {
      return res.status(401).json({ error: 'PIN required', authRequired: true });
    }
    const dev = approvalManager.ensureDevice(req, res);
    if (dev.isNew && dev.status === 'pending') {
      broadcast(
        { type: 'approval_list_updated', approvals: approvalManager.listAll() },
        { hostOnly: true }
      );
    }
    if (dev.status !== 'allowed') {
      return res.status(403).json({
        error: dev.status === 'blocked' ? 'Device blocked by PC host' : 'Waiting for PC approval',
        approvalStatus: dev.status,
        deviceId: dev.id,
      });
    }
    next();
  }

  // Standard hardening headers for local web server
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.use(express.json({ limit: '512kb' }));
  app.use('/fonts/fredoka', express.static(fredokaDir, { maxAge: '7d' }));
  app.use('/fonts/nunito', express.static(nunitoDir, { maxAge: '7d' }));
  app.use('/static', express.static(publicDir, { etag: true }));

  // 3-page website routes
  app.get('/', (_req, res) => {
    res.sendFile(path.join(publicDir, 'home.html'));
  });

  app.get('/transfer', (req, res) => {
    if (isLoopbackRequest(req)) {
      return res.sendFile(path.join(publicDir, 'pc.html'));
    }
    return res.sendFile(path.join(publicDir, 'mobile.html'));
  });

  app.get('/guide', (_req, res) => {
    res.sendFile(path.join(publicDir, 'guide.html'));
  });

  app.get('/pc', requireHost, (_req, res) => {
    res.sendFile(path.join(publicDir, 'pc.html'));
  });

  app.get('/mobile', (_req, res) => {
    res.sendFile(path.join(publicDir, 'mobile.html'));
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      version: APP_VERSION,
      uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
    });
  });

  app.get('/api/status', async (req, res) => {
    const isHost = isLoopbackRequest(req);
    const authorized = pinManager.isAuthorized(req);

    if (!authorized) {
      return res.json({
        isHost: false,
        authRequired: true,
        hostName: os.hostname(),
        pin: { enabled: true },
      });
    }

    const dev = approvalManager.ensureDevice(req, res);
    if (dev.isNew && dev.status === 'pending') {
      broadcast(
        { type: 'approval_list_updated', approvals: approvalManager.listAll() },
        { hostOnly: true }
      );
    }

    if (!isHost && dev.status !== 'allowed') {
      return res.json({
        isHost: false,
        authRequired: false,
        approvalStatus: dev.status,
        deviceId: dev.id,
        hostName: os.hostname(),
        pin: pinManager.getState(false),
      });
    }

    const share = isHost ? await buildShareInfo() : null;
    res.json({
      isHost,
      authRequired: false,
      approvalStatus: 'allowed',
      hostName: os.hostname(),
      port: activePort,
      pin: pinManager.getState(isHost),
      ...(share || {}),
      ...(isHost
        ? {
            settings: {
              autoExpireMode: config.data.autoExpireMode,
              approvalRequired: config.data.approvalRequired,
            },
            approvals: approvalManager.listAll(),
            devices: getRemoteDevicesSummary(),
          }
        : {}),
      notes,
    });
  });

  app.post('/api/auth/unlock', (req, res) => {
    const ip = req.socket?.remoteAddress || 'unknown';
    const result = pinManager.verifyAttempt(ip, req.body?.code);
    if (!result.ok) {
      return res.status(401).json({ ok: false, error: result.error });
    }
    res.append('Set-Cookie', result.cookieHeader);
    return res.json({ ok: true });
  });

  app.post('/api/host/pin', requireHost, (req, res) => {
    const state = req.body?.regenerate
      ? pinManager.regenerate()
      : pinManager.setPin({ enabled: req.body?.enabled, code: req.body?.code });

    if (state.enabled) {
      for (const client of wss.clients) {
        if (!client.isHost) {
          client.isAuthorized = false;
          if (client.readyState === 1) {
            client.send(JSON.stringify({ type: 'auth_required' }));
            client.close(4401, 'PIN updated');
          }
        }
      }
    }
    res.json(state);
  });

  app.post('/api/host/settings', requireHost, async (req, res) => {
    const updated = await config.update({
      autoExpireMode: req.body?.autoExpireMode,
      approvalRequired: req.body?.approvalRequired,
    });

    approvalManager.setRequired(updated.approvalRequired);
    if (!updated.approvalRequired) {
      for (const dev of approvalManager.listAll()) {
        if (dev.status === 'pending') {
          approvalManager.setDecision(dev.id, 'allowed');
          notifyDeviceClients(dev.id, { type: 'approval_granted' });
        }
      }
    }

    broadcast(
      { type: 'approval_list_updated', approvals: approvalManager.listAll() },
      { hostOnly: true }
    );
    broadcast({ type: 'devices_updated', devices: getRemoteDevicesSummary() }, { hostOnly: true });
    res.json({ ok: true, settings: updated });
  });

  app.post('/api/host/devices/:id/allow', requireHost, (req, res) => {
    const rec = approvalManager.setDecision(req.params.id, 'allowed');
    if (!rec) return res.status(404).json({ error: 'Device not found' });
    notifyDeviceClients(rec.id, { type: 'approval_granted' });
    broadcast(
      { type: 'approval_list_updated', approvals: approvalManager.listAll() },
      { hostOnly: true }
    );
    broadcast({ type: 'devices_updated', devices: getRemoteDevicesSummary() }, { hostOnly: true });
    res.json({ ok: true, device: rec });
  });

  app.post('/api/host/devices/:id/block', requireHost, (req, res) => {
    const rec = approvalManager.setDecision(req.params.id, 'blocked');
    if (!rec) return res.status(404).json({ error: 'Device not found' });
    notifyDeviceClients(rec.id, { type: 'approval_blocked' });
    broadcast(
      { type: 'approval_list_updated', approvals: approvalManager.listAll() },
      { hostOnly: true }
    );
    broadcast({ type: 'devices_updated', devices: getRemoteDevicesSummary() }, { hostOnly: true });
    res.json({ ok: true, device: rec });
  });

  app.delete('/api/host/devices/:id', requireHost, (req, res) => {
    approvalManager.removeDevice(req.params.id);
    broadcast(
      { type: 'approval_list_updated', approvals: approvalManager.listAll() },
      { hostOnly: true }
    );
    res.json({ ok: true });
  });

  app.post('/api/host/devices/:key/disconnect', requireHost, (req, res) => {
    const targetKey = decodeURIComponent(req.params.key || '');
    let disconnected = 0;

    for (const [ws, peer] of Array.from(mobilePeers.entries())) {
      const key = peerGroupKey(peer);
      if (key === targetKey || peer.deviceId === targetKey) {
        mobilePeers.delete(ws);
        disconnected += 1;
        try {
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ type: 'force_disconnected', reason: 'Disconnected by PC' }));
          }
          ws.close(4403, 'Disconnected by PC');
        } catch {
          try { ws.terminate(); } catch {}
        }
      }
    }

    broadcast({ type: 'devices_updated', devices: getRemoteDevicesSummary() }, { hostOnly: true });
    res.json({ ok: true, disconnected });
  });

  app.post('/api/mobile/bye', (req, res) => {
    if (isLoopbackRequest(req)) return res.json({ ok: true });
    const tabId = String(req.query.tabId || '');
    const disconnectAll = req.query.all === '1';
    const ip = (req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '');
    const devName = getDeviceHint(req.headers['user-agent']);
    const reqGroupKey = `${ip}::${devName}`;

    let changed = false;
    for (const [ws, peer] of Array.from(mobilePeers.entries())) {
      if (peerGroupKey(peer) !== reqGroupKey) continue;
      const matchesTab = tabId && peer.tabId === tabId;
      if (matchesTab || disconnectAll) {
        mobilePeers.delete(ws);
        changed = true;
        try {
          ws.close(1000, 'Client disconnected');
        } catch {
          try { ws.terminate(); } catch {}
        }
      }
    }

    if (changed) {
      broadcast({ type: 'devices_updated', devices: getRemoteDevicesSummary() }, { hostOnly: true });
      for (const dev of approvalManager.listAll()) {
        if (dev.status === 'pending') cleanupPendingIfGone(dev.id);
      }
    }
    res.json({ ok: true });
  });

  app.post('/api/host/interface', requireHost, async (req, res) => {
    const candidate = String(req.body?.address || '');
    const interfaces = getLocalInterfaces();
    if (interfaces.some((i) => i.address === candidate)) {
      selectedIp = candidate;
    }
    res.json(await buildShareInfo());
  });

  app.get('/api/host/refresh-network', requireHost, async (_req, res) => {
    res.json(await buildShareInfo());
  });

  app.get('/api/host/browse', requireHost, async (req, res) => {
    try {
      const data = await browseDirectory(req.query.path);
      res.json({ ok: true, ...data });
    } catch (err) {
      res.status(400).json({ ok: false, error: err?.message || 'Cannot open folder' });
    }
  });

  app.post('/api/outbox/link-paths', requireHost, async (req, res) => {
    const paths = Array.isArray(req.body?.paths) ? req.body.paths.map(String).filter(Boolean) : [];
    if (paths.length === 0) {
      return res.status(400).json({ ok: false, error: 'No paths selected' });
    }
    const added = await vault.addLinkedPaths(paths);
    if (added.length === 0) {
      return res.status(400).json({ ok: false, error: 'Selected paths could not be accessed' });
    }
    broadcast({ type: 'outbox_updated' });
    res.json({ ok: true, added });
  });

  app.get('/api/files', requireAuthorized, async (_req, res) => {
    const [inbox, outbox] = await Promise.all([vault.listInbox(), vault.listOutbox()]);
    res.json({ inbox, outbox });
  });

  app.post('/api/upload', requireAuthorized, async (req, res) => {
    try {
      const result = await vault.streamUpload(req, 'inbox', (progress) => {
        broadcast({ type: 'upload_progress', ...progress }, { hostOnly: true });
      });
      broadcast({ type: 'inbox_updated', added: result });
      res.json({ ok: true, file: result });
    } catch (err) {
      if (req.aborted) return;
      res.status(500).json({ ok: false, error: err?.message || 'Upload failed' });
    }
  });

  app.post('/api/upload/init', requireAuthorized, async (req, res) => {
    try {
      const info = await vault.initChunkedUpload({
        fileName: req.body?.fileName,
        totalSize: req.body?.totalSize,
        fingerprint: req.body?.fingerprint,
      });
      res.json({ ok: true, ...info });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'Init failed' });
    }
  });

  app.get('/api/upload/:uploadId/status', requireAuthorized, async (req, res) => {
    const status = await vault.getChunkedStatus(req.params.uploadId);
    if (!status) return res.status(404).json({ ok: false, error: 'Session not found' });
    res.json({ ok: true, ...status });
  });

  app.post('/api/upload/:uploadId/chunk', requireAuthorized, async (req, res) => {
    const offset = Number(req.query.offset ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0) {
      return res.status(400).json({ ok: false, error: 'Invalid offset' });
    }
    try {
      const result = await vault.appendUploadChunk(req.params.uploadId, offset, req, (progress) => {
        broadcast({ type: 'upload_progress', ...progress }, { hostOnly: true });
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      if (req.aborted) return;
      res.status(err.statusCode || 500).json({
        ok: false,
        error: err?.message || 'Chunk failed',
        expectedOffset: err.expectedOffset,
      });
    }
  });

  app.post('/api/upload/:uploadId/finish', requireAuthorized, async (req, res) => {
    try {
      const result = await vault.finishChunkedUpload(req.params.uploadId);
      broadcast({ type: 'inbox_updated', added: result });
      res.json({ ok: true, file: result });
    } catch (err) {
      res.status(err.statusCode || 500).json({ ok: false, error: err?.message || 'Finish failed' });
    }
  });

  app.delete('/api/upload/:uploadId', requireAuthorized, async (req, res) => {
    const ok = await vault.cancelChunkedUpload(req.params.uploadId);
    broadcast({ type: 'upload_cancelled', id: req.params.uploadId }, { hostOnly: true });
    res.json({ ok });
  });

  app.post('/api/outbox/upload', requireHost, async (req, res) => {
    try {
      const result = await vault.streamUpload(req, 'outbox', (progress) => {
        broadcast({ type: 'outbox_progress', ...progress }, { hostOnly: true });
      });
      broadcast({ type: 'outbox_updated' });
      res.json({ ok: true, file: result });
    } catch (err) {
      if (req.aborted) return;
      res.status(500).json({ ok: false, error: err?.message || 'Outbox queue failed' });
    }
  });

  app.get('/api/outbox/download-all.zip', requireAuthorized, async (req, res) => {
    const list = await vault.listOutbox();
    if (list.length === 0) return res.status(404).json({ error: 'Outbox is empty' });

    const resolved = [];
    for (const item of list) {
      const target = await vault.resolveOutboxTarget(item.id);
      if (target) resolved.push(target);
    }
    if (resolved.length === 0) return res.status(404).json({ error: 'No files found' });

    await vault.streamZipBundle(req, res, resolved, 'PCxMobile-Outbox.zip', async () => {
      for (const target of resolved) {
        vault.incrementOutboxDownload(target.id);
        if (config.data.autoExpireMode === 'after_download') {
          await vault.removeOutboxItem(target.id);
        }
      }
      broadcast({ type: 'outbox_updated' });
    });
  });

  app.get('/api/inbox/download-all.zip', requireAuthorized, async (req, res) => {
    const list = await vault.listInbox();
    if (list.length === 0) return res.status(404).json({ error: 'Inbox is empty' });

    const entries = list.map((item) => ({
      name: item.name,
      filePath: path.join(vault.inboxDir, item.name),
      isFolder: false,
    }));
    await vault.streamZipBundle(req, res, entries, 'PCxMobile-Inbox.zip');
  });

  app.get('/api/outbox/:id/download', requireAuthorized, async (req, res) => {
    const target = await vault.resolveOutboxTarget(req.params.id);
    if (!target) return res.status(404).json({ error: 'File not found' });

    const onComplete = async () => {
      vault.incrementOutboxDownload(target.id);
      if (config.data.autoExpireMode === 'after_download') {
        await vault.removeOutboxItem(target.id);
        broadcast({ type: 'outbox_updated' });
      } else {
        broadcast({ type: 'outbox_updated' }, { hostOnly: true });
      }
    };

    if (target.isFolder) {
      await vault.streamFolderZip(req, res, target.filePath, target.name, onComplete);
    } else {
      const inline = req.query.inline === '1';
      await vault.streamDownload(req, res, target.filePath, target.name, onComplete, { inline });
    }
  });

  app.get('/api/inbox/:id/download', requireAuthorized, async (req, res) => {
    const target = await vault.resolveInboxPath(req.params.id);
    if (!target) return res.status(404).json({ error: 'File not found' });
    const inline = req.query.inline === '1';
    await vault.streamDownload(req, res, target.filePath, target.name, null, { inline });
  });

  app.delete('/api/outbox/:id', requireHost, async (req, res) => {
    const ok = await vault.removeOutboxItem(req.params.id);
    if (ok) broadcast({ type: 'outbox_updated' });
    res.json({ ok });
  });

  app.delete('/api/outbox', requireHost, async (_req, res) => {
    await vault.clearOutbox();
    broadcast({ type: 'outbox_updated' });
    res.json({ ok: true });
  });

  app.delete('/api/inbox/:id', requireHost, async (req, res) => {
    const ok = await vault.deleteInboxItem(req.params.id);
    if (ok) broadcast({ type: 'inbox_updated' });
    res.json({ ok });
  });

  app.post('/api/notes', requireAuthorized, (req, res) => {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Note text cannot be empty' });
    if (text.length > 20_000) return res.status(400).json({ error: 'Note too long (max 20,000 chars)' });

    const isHost = isLoopbackRequest(req);
    const entry = {
      id: crypto.randomUUID().slice(0, 10),
      text,
      from: isHost ? 'PC' : 'Mobile',
      deviceName: isHost ? os.hostname() : getDeviceHint(req.headers['user-agent']),
      createdAt: Date.now(),
    };
    notes.unshift(entry);
    if (notes.length > 20) notes.length = 20;
    broadcast({ type: 'notes_updated', notes });
    res.json({ ok: true, note: entry });
  });

  app.delete('/api/notes/:id', requireHost, (req, res) => {
    const idx = notes.findIndex((n) => n.id === req.params.id);
    if (idx !== -1) {
      notes.splice(idx, 1);
      broadcast({ type: 'notes_updated', notes });
    }
    res.json({ ok: true });
  });

  // Clean error handler (never expose internal stack traces to network clients)
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ ok: false, error: 'Invalid JSON payload' });
    }
    res.status(err?.status || 500).json({ ok: false, error: 'Internal server error' });
  });

  wss.on('connection', (ws, req) => {
    const isHost = isLoopbackRequest(req);
    const authorized = pinManager.isAuthorized(req);
    const reqUrl = new URL(req.url || '/ws', 'http://localhost');
    const tabId = reqUrl.searchParams.get('tabId') || '';

    ws.isHost = isHost;
    ws.isAuthorized = authorized;
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    if (!authorized) {
      ws.send(JSON.stringify({ type: 'auth_required' }));
      ws.close(4401, 'PIN required');
      return;
    }

    if (isHost) {
      ws.send(JSON.stringify({ type: 'devices_updated', devices: getRemoteDevicesSummary() }));
    } else {
      const dev = approvalManager.ensureDevice(req);
      ws.deviceId = dev.id;
      ws.approvalStatus = dev.status;

      if (dev.isNew && dev.status === 'pending') {
        broadcast(
          { type: 'approval_list_updated', approvals: approvalManager.listAll() },
          { hostOnly: true }
        );
      }

      if (tabId) {
        for (const [oldWs, oldPeer] of Array.from(mobilePeers.entries())) {
          if (oldPeer.tabId === tabId) {
            mobilePeers.delete(oldWs);
            try { oldWs.terminate(); } catch {}
          }
        }
      }

      mobilePeers.set(ws, {
        deviceId: dev.id,
        tabId,
        ip: dev.ip,
        deviceName: dev.deviceName,
        connectedAt: Date.now(),
      });
      broadcast({ type: 'devices_updated', devices: getRemoteDevicesSummary() }, { hostOnly: true });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg?.type === 'bye') {
            if (mobilePeers.delete(ws)) {
              broadcast({ type: 'devices_updated', devices: getRemoteDevicesSummary() }, { hostOnly: true });
              cleanupPendingIfGone(ws.deviceId);
            }
            ws.close(1000, 'Bye');
          }
        } catch {
          // Ignore malformed client message
        }
      });
    }

    ws.on('close', () => {
      if (mobilePeers.delete(ws)) {
        broadcast({ type: 'devices_updated', devices: getRemoteDevicesSummary() }, { hostOnly: true });
        cleanupPendingIfGone(ws.deviceId);
      }
    });
  });

  const heartbeatTimer = setInterval(() => {
    let droppedPeer = false;
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        if (mobilePeers.delete(ws)) droppedPeer = true;
        try { ws.terminate(); } catch {}
        continue;
      }
      ws.isAlive = false;
      try { ws.ping(); } catch {}
    }
    if (droppedPeer) {
      broadcast({ type: 'devices_updated', devices: getRemoteDevicesSummary() }, { hostOnly: true });
    }
  }, 2500);
  heartbeatTimer.unref();

  const expiryTimer = setInterval(async () => {
    if (config.data.autoExpireMode !== '1h') return;
    try {
      const changed = await vault.pruneExpiredOutbox(60 * 60 * 1000);
      if (changed) broadcast({ type: 'outbox_updated' });
    } catch {
      // Ignore sweep errors
    }
  }, 60_000);
  expiryTimer.unref();

  async function listen() {
    let currentPort = basePort;
    let attempts = 0;

    activePort = await new Promise((resolve, reject) => {
      const tryListen = () => {
        const onError = (err) => {
          if (err.code === 'EADDRINUSE' && basePort !== 0 && attempts < maxPortFallbacks) {
            attempts += 1;
            currentPort += 1;
            server.removeListener('error', onError);
            tryListen();
          } else {
            reject(err);
          }
        };
        server.once('error', onError);
        server.listen(currentPort, '0.0.0.0', () => {
          server.removeListener('error', onError);
          resolve(server.address().port);
        });
      };
      tryListen();
    });

    const share = await buildShareInfo();
    return { port: activePort, ...share };
  }

  async function close() {
    clearInterval(heartbeatTimer);
    clearInterval(expiryTimer);
    for (const client of wss.clients) {
      try { client.terminate(); } catch {}
    }
    await new Promise((resolve) => wss.close(() => resolve()));
    if (server.listening) {
      await new Promise((resolve) => server.close(() => resolve()));
    }
  }

  return {
    app,
    server,
    wss,
    vault,
    config,
    pinManager,
    approvalManager,
    listen,
    close,
  };
}
