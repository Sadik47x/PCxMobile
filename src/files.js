import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ZipArchive } from 'archiver';

const CHUNK_SIZE = 1024 * 1024; // 1 MB stream buffer
const STALE_PART_MS = 24 * 60 * 60 * 1000;

const RESERVED_WIN_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
]);

const MIME_MAP = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.aac': 'audio/aac',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.zip': 'application/zip',
  '.apk': 'application/vnd.android.package-archive',
};

export function detectCategory(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.heic', '.avif', '.bmp', '.svg'].includes(ext)) {
    return 'image';
  }
  if (['.mp4', '.mkv', '.mov', '.webm', '.avi', '.m4v', '.3gp'].includes(ext)) {
    return 'video';
  }
  if (['.mp3', '.wav', '.m4a', '.flac', '.aac', '.ogg', '.opus'].includes(ext)) {
    return 'audio';
  }
  if (['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2'].includes(ext)) {
    return 'archive';
  }
  if (['.apk', '.exe', '.msi', '.dmg', '.ipa'].includes(ext)) {
    return 'app';
  }
  if (['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv'].includes(ext)) {
    return 'doc';
  }
  return 'other';
}

export function sanitizeFilename(rawName) {
  let name = path.basename(String(rawName || 'file').replace(/\\/g, '/'));
  name = name.replace(/[\x00-\x1f<>:"/\\|?*]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '');
  if (!name) name = 'file';

  const ext = path.extname(name);
  let base = path.basename(name, ext);
  if (RESERVED_WIN_NAMES.has(base.toUpperCase())) {
    base = `_${base}`;
  }
  if (base.length > 160) {
    base = base.slice(0, 160);
  }
  return `${base}${ext}`;
}

export function sanitizeRelativeSegments(rawRelPath) {
  const parts = String(rawRelPath || '')
    .replace(/\\/g, '/')
    .split('/')
    .map((p) => p.trim())
    .filter((p) => p && p !== '.' && p !== '..');
  if (parts.length === 0) return [];
  return parts.map((seg, i) =>
    i === parts.length - 1 ? sanitizeFilename(seg) : sanitizeFilename(seg).replace(/^\.+/, '_')
  );
}

export async function getUniqueFilePath(dir, rawName) {
  const safe = sanitizeFilename(rawName);
  const ext = path.extname(safe);
  const base = path.basename(safe, ext);
  let candidate = safe;
  let counter = 1;

  while (true) {
    const full = path.join(dir, candidate);
    try {
      await fs.promises.access(full);
      candidate = `${base} (${counter})${ext}`;
      counter += 1;
    } catch {
      return { filePath: full, fileName: candidate };
    }
  }
}

export function makeFileId(value) {
  return crypto.createHash('sha1').update(value).digest('hex').slice(0, 14);
}

async function getDirStats(dirPath) {
  let totalSize = 0;
  let fileCount = 0;
  const stack = [dirPath];

  while (stack.length > 0) {
    const cur = stack.pop();
    let entries;
    try {
      entries = await fs.promises.readdir(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          const st = await fs.promises.stat(full);
          totalSize += st.size;
          fileCount += 1;
        } catch {
          // Skip vanishing file
        }
      }
    }
  }
  return { totalSize, fileCount };
}

export class FileVault {
  constructor(rootDir, initialInboxDir) {
    this.rootDir = rootDir;
    this.inboxDir = initialInboxDir || path.join(rootDir, 'storage', 'inbox');
    this.outboxDir = path.join(rootDir, 'storage', 'outbox');
    this.linkedFiles = new Map(); // id -> { id, name, filePath, addedAt, downloads, isDir }
    this.outboxDownloads = new Map(); // id -> count
    this.chunkSessions = new Map(); // uploadId -> { uploadId, safeName, totalSize, receivedBytes, partPath, metaPath, fingerprint, createdAt }
  }

  async init() {
    await fs.promises.mkdir(this.inboxDir, { recursive: true });
    await fs.promises.mkdir(this.outboxDir, { recursive: true });
    await this.cleanupStaleParts(this.inboxDir);
    await this.cleanupStaleParts(this.outboxDir);
  }

  async setInboxDir(newDir) {
    const resolved = path.resolve(newDir);
    await fs.promises.mkdir(resolved, { recursive: true });
    this.inboxDir = resolved;
    await this.cleanupStaleParts(this.inboxDir);
    return this.inboxDir;
  }

  async cleanupStaleParts(dir) {
    try {
      const now = Date.now();
      const entries = await fs.promises.readdir(dir);
      for (const name of entries) {
        if (!name.startsWith('.part-') && !name.startsWith('.meta-')) continue;
        const full = path.join(dir, name);
        try {
          const st = await fs.promises.stat(full);
          // Keep recent .part/.meta (< 24h) in case user resumes right after quick restart, remove old ones.
          if (now - st.mtimeMs > STALE_PART_MS) {
            await fs.promises.unlink(full).catch(() => {});
          }
        } catch {
          // Ignore
        }
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  async listInbox() {
    const entries = await fs.promises.readdir(this.inboxDir, { withFileTypes: true });
    const items = [];
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.startsWith('.')) continue;
      const full = path.join(this.inboxDir, entry.name);
      try {
        const st = await fs.promises.stat(full);
        const id = makeFileId(`inbox:${entry.name}`);
        items.push({
          id,
          name: entry.name,
          size: st.size,
          category: detectCategory(entry.name),
          ext: path.extname(entry.name).toLowerCase().replace('.', '') || 'file',
          createdAt: st.mtimeMs,
          downloadUrl: `/api/inbox/${id}/download`,
          previewUrl: `/api/inbox/${id}/download?inline=1`,
        });
      } catch {
        // Skip vanished file
      }
    }
    items.sort((a, b) => b.createdAt - a.createdAt);
    return items;
  }

  async resolveInboxPath(id) {
    const items = await this.listInbox();
    const match = items.find((item) => item.id === id);
    if (!match) return null;
    return { name: match.name, filePath: path.join(this.inboxDir, match.name) };
  }

  async deleteInboxItem(id) {
    const target = await this.resolveInboxPath(id);
    if (!target) return false;
    await fs.promises.unlink(target.filePath);
    return true;
  }

  async listOutbox() {
    const items = [];

    // 1. Queued files and dropped folders inside storage/outbox
    const entries = await fs.promises.readdir(this.outboxDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(this.outboxDir, entry.name);
      try {
        const st = await fs.promises.stat(full);
        if (entry.isDirectory()) {
          const id = makeFileId(`outbox-dir:${entry.name}`);
          const stats = await getDirStats(full);
          items.push({
            id,
            name: entry.name,
            size: stats.totalSize,
            fileCount: stats.fileCount,
            isFolder: true,
            category: 'folder',
            ext: 'zip',
            createdAt: st.mtimeMs,
            source: 'folder-queued',
            downloads: this.outboxDownloads.get(id) || 0,
            downloadUrl: `/api/outbox/${id}/download`,
          });
        } else if (entry.isFile()) {
          const id = makeFileId(`outbox:${entry.name}`);
          items.push({
            id,
            name: entry.name,
            size: st.size,
            isFolder: false,
            category: detectCategory(entry.name),
            ext: path.extname(entry.name).toLowerCase().replace('.', '') || 'file',
            createdAt: st.mtimeMs,
            source: 'queued',
            downloads: this.outboxDownloads.get(id) || 0,
            downloadUrl: `/api/outbox/${id}/download`,
            previewUrl: `/api/outbox/${id}/download?inline=1`,
          });
        }
      } catch {
        // Skip disappearing entry
      }
    }

    // 2. Zero-copy linked native PC files & folders
    for (const [id, entry] of this.linkedFiles.entries()) {
      try {
        const st = await fs.promises.stat(entry.filePath);
        if (entry.isDir && st.isDirectory()) {
          const stats = await getDirStats(entry.filePath);
          items.push({
            id,
            name: entry.name,
            size: stats.totalSize,
            fileCount: stats.fileCount,
            isFolder: true,
            category: 'folder',
            ext: 'zip',
            createdAt: entry.addedAt,
            source: 'folder-linked',
            downloads: entry.downloads,
            downloadUrl: `/api/outbox/${id}/download`,
          });
        } else if (!entry.isDir && st.isFile()) {
          items.push({
            id,
            name: entry.name,
            size: st.size,
            isFolder: false,
            category: detectCategory(entry.name),
            ext: path.extname(entry.name).toLowerCase().replace('.', '') || 'file',
            createdAt: entry.addedAt,
            source: 'linked',
            downloads: entry.downloads,
            downloadUrl: `/api/outbox/${id}/download`,
            previewUrl: `/api/outbox/${id}/download?inline=1`,
          });
        } else {
          this.linkedFiles.delete(id);
        }
      } catch {
        this.linkedFiles.delete(id);
      }
    }

    items.sort((a, b) => b.createdAt - a.createdAt);
    return items;
  }

  async addLinkedPaths(targetPaths) {
    const added = [];
    for (const targetPath of targetPaths) {
      try {
        const resolved = path.resolve(targetPath);
        const st = await fs.promises.stat(resolved);
        const isDir = st.isDirectory();
        if (!isDir && !st.isFile()) continue;

        const id = makeFileId(`linked:${resolved}`);
        const name = path.basename(resolved) || resolved;
        this.linkedFiles.set(id, {
          id,
          name,
          filePath: resolved,
          isDir,
          addedAt: Date.now(),
          downloads: this.linkedFiles.get(id)?.downloads || 0,
        });
        added.push({ id, name, isDir, size: isDir ? 0 : st.size });
      } catch {
        // Skip invalid path
      }
    }
    return added;
  }

  async resolveOutboxTarget(id) {
    const linked = this.linkedFiles.get(id);
    if (linked) {
      return {
        id,
        name: linked.name,
        filePath: linked.filePath,
        isFolder: linked.isDir,
        source: linked.isDir ? 'folder-linked' : 'linked',
      };
    }

    const entries = await fs.promises.readdir(this.outboxDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory() && makeFileId(`outbox-dir:${entry.name}`) === id) {
        return {
          id,
          name: entry.name,
          filePath: path.join(this.outboxDir, entry.name),
          isFolder: true,
          source: 'folder-queued',
        };
      }
      if (entry.isFile() && makeFileId(`outbox:${entry.name}`) === id) {
        return {
          id,
          name: entry.name,
          filePath: path.join(this.outboxDir, entry.name),
          isFolder: false,
          source: 'queued',
        };
      }
    }
    return null;
  }

  incrementOutboxDownload(id) {
    const linked = this.linkedFiles.get(id);
    if (linked) {
      linked.downloads += 1;
      return;
    }
    this.outboxDownloads.set(id, (this.outboxDownloads.get(id) || 0) + 1);
  }

  async removeOutboxItem(id) {
    if (this.linkedFiles.has(id)) {
      this.linkedFiles.delete(id);
      return true;
    }
    const target = await this.resolveOutboxTarget(id);
    if (!target) return false;
    if (target.source === 'folder-queued') {
      await fs.promises.rm(target.filePath, { recursive: true, force: true });
    } else if (target.source === 'queued') {
      await fs.promises.unlink(target.filePath);
    }
    this.outboxDownloads.delete(id);
    return true;
  }

  async clearOutbox() {
    this.linkedFiles.clear();
    this.outboxDownloads.clear();
    const entries = await fs.promises.readdir(this.outboxDir, { withFileTypes: true });
    await Promise.all(
      entries
        .filter((e) => !e.name.startsWith('.'))
        .map((e) =>
          fs.promises.rm(path.join(this.outboxDir, e.name), { recursive: true, force: true }).catch(() => {})
        )
    );
  }

  async pruneExpiredOutbox(maxAgeMs) {
    const now = Date.now();
    let changed = false;

    for (const [id, entry] of this.linkedFiles.entries()) {
      if (now - entry.addedAt >= maxAgeMs) {
        this.linkedFiles.delete(id);
        changed = true;
      }
    }

    const entries = await fs.promises.readdir(this.outboxDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(this.outboxDir, entry.name);
      try {
        const st = await fs.promises.stat(full);
        if (now - st.mtimeMs >= maxAgeMs) {
          await fs.promises.rm(full, { recursive: true, force: true });
          changed = true;
        }
      } catch {
        // Ignore
      }
    }
    return changed;
  }

  // Single-shot streaming upload (used by PC dropzone, folder drop, & direct upload)
  async streamUpload(req, targetKind, onProgress) {
    const destRoot = targetKind === 'outbox' ? this.outboxDir : this.inboxDir;
    const rawHeaderName = req.headers['x-file-name'];
    let decodedName = 'file';
    if (typeof rawHeaderName === 'string' && rawHeaderName.length > 0) {
      try {
        decodedName = decodeURIComponent(rawHeaderName);
      } catch {
        decodedName = rawHeaderName;
      }
    }

    const rawRelPath = req.headers['x-relative-path'];
    let relSegments = [];
    if (targetKind === 'outbox' && typeof rawRelPath === 'string' && rawRelPath.trim()) {
      try {
        relSegments = sanitizeRelativeSegments(decodeURIComponent(rawRelPath));
      } catch {
        relSegments = sanitizeRelativeSegments(rawRelPath);
      }
    }

    const expectedSize = Number(req.headers['x-file-size'] || 0);
    const uploadId = String(req.headers['x-upload-id'] || crypto.randomUUID());
    const safeName = sanitizeFilename(decodedName);
    const partPath = path.join(destRoot, `.part-${crypto.randomUUID()}-${safeName}`);

    let loaded = 0;
    const startedAt = Date.now();
    let lastEmit = 0;

    const meter = new Transform({
      transform(chunk, _encoding, callback) {
        loaded += chunk.length;
        const now = Date.now();
        if (onProgress && now - lastEmit >= 120) {
          lastEmit = now;
          const elapsedSec = Math.max((now - startedAt) / 1000, 0.05);
          onProgress({
            id: uploadId,
            name: safeName,
            loaded,
            total: expectedSize || loaded,
            speedBps: Math.round(loaded / elapsedSec),
            target: targetKind,
          });
        }
        callback(null, chunk);
      },
    });

    const writeStream = fs.createWriteStream(partPath, { highWaterMark: CHUNK_SIZE });

    try {
      await pipeline(req, meter, writeStream);

      let finalPath;
      let finalName;
      if (relSegments.length >= 2) {
        const subDir = path.join(destRoot, ...relSegments.slice(0, -1));
        await fs.promises.mkdir(subDir, { recursive: true });
        const leafName = relSegments[relSegments.length - 1];
        const unique = await getUniqueFilePath(subDir, leafName);
        finalPath = unique.filePath;
        finalName = unique.fileName;
      } else {
        const unique = await getUniqueFilePath(destRoot, safeName);
        finalPath = unique.filePath;
        finalName = unique.fileName;
      }

      await fs.promises.rename(partPath, finalPath);
      const elapsedSec = Math.max((Date.now() - startedAt) / 1000, 0.01);
      return {
        id: makeFileId(`${targetKind}:${finalName}`),
        uploadId,
        name: finalName,
        size: loaded,
        speedBps: Math.round(loaded / elapsedSec),
      };
    } catch (err) {
      await fs.promises.unlink(partPath).catch(() => {});
      throw err;
    }
  }

  // Resumable Chunked Upload Protocol (Mobile -> PC Inbox)
  async initChunkedUpload({ fileName, totalSize, fingerprint }) {
    const safeName = sanitizeFilename(fileName);
    const size = Math.max(0, Number(totalSize || 0));

    // Check if an active or disk-backed resumable session matches this fingerprint
    if (fingerprint) {
      for (const session of this.chunkSessions.values()) {
        if (session.fingerprint === fingerprint && session.totalSize === size) {
          try {
            const st = await fs.promises.stat(session.partPath);
            session.receivedBytes = st.size;
            return {
              uploadId: session.uploadId,
              offset: session.receivedBytes,
              resumed: session.receivedBytes > 0,
            };
          } catch {
            this.chunkSessions.delete(session.uploadId);
          }
        }
      }

      // Check leftover .meta-* files on disk if server restarted
      try {
        const entries = await fs.promises.readdir(this.inboxDir);
        for (const name of entries) {
          if (!name.startsWith('.meta-') || !name.endsWith('.json')) continue;
          const metaPath = path.join(this.inboxDir, name);
          try {
            const meta = JSON.parse(await fs.promises.readFile(metaPath, 'utf8'));
            if (meta.fingerprint === fingerprint && meta.totalSize === size) {
              const st = await fs.promises.stat(meta.partPath);
              const restored = {
                uploadId: meta.uploadId,
                safeName: meta.safeName,
                totalSize: size,
                receivedBytes: st.size,
                partPath: meta.partPath,
                metaPath,
                fingerprint,
                createdAt: meta.createdAt || Date.now(),
              };
              this.chunkSessions.set(meta.uploadId, restored);
              return {
                uploadId: restored.uploadId,
                offset: restored.receivedBytes,
                resumed: restored.receivedBytes > 0,
              };
            }
          } catch {
            // Skip broken metadata
          }
        }
      } catch {
        // Ignore
      }
    }

    const uploadId = crypto.randomBytes(8).toString('hex');
    const partPath = path.join(this.inboxDir, `.part-${uploadId}-${safeName}`);
    const metaPath = path.join(this.inboxDir, `.meta-${uploadId}.json`);

    await fs.promises.writeFile(partPath, Buffer.alloc(0));
    const session = {
      uploadId,
      safeName,
      totalSize: size,
      receivedBytes: 0,
      partPath,
      metaPath,
      fingerprint: fingerprint || null,
      createdAt: Date.now(),
    };
    await fs.promises.writeFile(metaPath, JSON.stringify(session), 'utf8');
    this.chunkSessions.set(uploadId, session);

    return { uploadId, offset: 0, resumed: false };
  }

  async getChunkedStatus(uploadId) {
    const session = this.chunkSessions.get(uploadId);
    if (!session) return null;
    try {
      const st = await fs.promises.stat(session.partPath);
      session.receivedBytes = st.size;
      return {
        uploadId,
        offset: st.size,
        totalSize: session.totalSize,
        name: session.safeName,
      };
    } catch {
      this.chunkSessions.delete(uploadId);
      return null;
    }
  }

  async appendUploadChunk(uploadId, offset, req, onProgress) {
    const session = this.chunkSessions.get(uploadId);
    if (!session) {
      const err = new Error('Upload session not found');
      err.statusCode = 404;
      throw err;
    }

    const st = await fs.promises.stat(session.partPath);
    session.receivedBytes = st.size;

    if (offset !== session.receivedBytes) {
      const err = new Error(`Offset mismatch (expected ${session.receivedBytes}, got ${offset})`);
      err.statusCode = 409;
      err.expectedOffset = session.receivedBytes;
      throw err;
    }

    let chunkBytes = 0;
    const startedAt = Date.now();
    let lastEmit = 0;

    const meter = new Transform({
      transform(chunk, _enc, cb) {
        chunkBytes += chunk.length;
        const now = Date.now();
        if (onProgress && now - lastEmit >= 120) {
          lastEmit = now;
          const elapsed = Math.max((now - startedAt) / 1000, 0.05);
          onProgress({
            id: uploadId,
            name: session.safeName,
            loaded: session.receivedBytes + chunkBytes,
            total: session.totalSize,
            speedBps: Math.round(chunkBytes / elapsed),
            target: 'inbox',
          });
        }
        cb(null, chunk);
      },
    });

    const writeStream = fs.createWriteStream(session.partPath, {
      flags: 'a',
      highWaterMark: CHUNK_SIZE,
    });

    try {
      await pipeline(req, meter, writeStream);
      session.receivedBytes += chunkBytes;
      return { offset: session.receivedBytes, totalSize: session.totalSize };
    } catch (err) {
      // On abort/pause, truncate back cleanly to exact flushed bytes on disk so resume stays exact!
      try {
        const currentStat = await fs.promises.stat(session.partPath);
        session.receivedBytes = currentStat.size;
      } catch {
        // Ignore
      }
      throw err;
    }
  }

  async finishChunkedUpload(uploadId) {
    const session = this.chunkSessions.get(uploadId);
    if (!session) {
      const err = new Error('Upload session not found');
      err.statusCode = 404;
      throw err;
    }
    const st = await fs.promises.stat(session.partPath);
    if (st.size !== session.totalSize) {
      const err = new Error(`Incomplete upload (${st.size}/${session.totalSize} bytes)`);
      err.statusCode = 400;
      throw err;
    }

    const { filePath: finalPath, fileName: finalName } = await getUniqueFilePath(
      this.inboxDir,
      session.safeName
    );
    await fs.promises.rename(session.partPath, finalPath);
    await fs.promises.unlink(session.metaPath).catch(() => {});
    this.chunkSessions.delete(uploadId);

    return {
      id: makeFileId(`inbox:${finalName}`),
      uploadId,
      name: finalName,
      size: st.size,
    };
  }

  async cancelChunkedUpload(uploadId) {
    const session = this.chunkSessions.get(uploadId);
    if (!session) return false;
    this.chunkSessions.delete(uploadId);
    await fs.promises.unlink(session.partPath).catch(() => {});
    await fs.promises.unlink(session.metaPath).catch(() => {});
    return true;
  }

  async streamDownload(req, res, filePath, displayName, onComplete, { inline = false } = {}) {
    const stat = await fs.promises.stat(filePath);
    const total = stat.size;
    const ext = path.extname(displayName).toLowerCase();
    const mime = MIME_MAP[ext] || 'application/octet-stream';

    const asciiFallback = displayName.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, "'");
    const encodedUtf8 = encodeURIComponent(displayName).replace(/['()*]/g, (c) =>
      `%${c.charCodeAt(0).toString(16).toUpperCase()}`
    );

    const disposition = inline ? 'inline' : 'attachment';
    const commonHeaders = {
      'Accept-Ranges': 'bytes',
      'Content-Type': mime,
      'Content-Disposition': `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`,
      'Cache-Control': inline ? 'private, max-age=60' : 'no-store',
    };

    if (inline && ext === '.svg') {
      commonHeaders['Content-Security-Policy'] = 'sandbox';
    }

    const rangeHeader = req.headers.range;
    let start = 0;
    let end = total > 0 ? total - 1 : 0;
    let statusCode = 200;

    if (rangeHeader && total > 0) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (!match) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      const startStr = match[1];
      const endStr = match[2];
      if (startStr === '' && endStr === '') {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      if (startStr === '') {
        const suffix = Number(endStr);
        start = Math.max(total - suffix, 0);
        end = total - 1;
      } else {
        start = Number(startStr);
        end = endStr === '' ? total - 1 : Math.min(Number(endStr), total - 1);
      }

      if (start > end || start >= total) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }

      statusCode = 206;
      commonHeaders['Content-Range'] = `bytes ${start}-${end}/${total}`;
      commonHeaders['Content-Length'] = String(end - start + 1);
    } else {
      commonHeaders['Content-Length'] = String(total);
    }

    res.writeHead(statusCode, commonHeaders);

    if (total === 0) {
      res.end();
      if (onComplete) onComplete();
      return;
    }

    const readStream = fs.createReadStream(filePath, {
      start,
      end,
      highWaterMark: CHUNK_SIZE,
    });

    try {
      await pipeline(readStream, res);
      if (onComplete && !inline && start === 0 && end === total - 1) {
        onComplete();
      }
    } catch (err) {
      if (err?.code !== 'ERR_STREAM_PREMATURE_CLOSE' && err?.code !== 'ECONNRESET') {
        throw err;
      }
    }
  }

  async streamFolderZip(req, res, folderPath, folderName, onComplete) {
    const safeZipName = `${sanitizeFilename(folderName)}.zip`;
    const asciiFallback = safeZipName.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, "'");
    const encodedUtf8 = encodeURIComponent(safeZipName);

    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`,
      'Cache-Control': 'no-store',
    });

    const archive = new ZipArchive({ zlib: { level: 1 } });
    let aborted = false;

    const onClose = () => {
      if (!res.writableEnded) {
        aborted = true;
        archive.abort();
      }
    };
    req.on('close', onClose);

    await new Promise((resolve, reject) => {
      archive.on('error', reject);
      res.on('finish', resolve);
      res.on('error', reject);
      archive.pipe(res);
      archive.directory(folderPath, sanitizeFilename(folderName));
      archive.finalize().catch(reject);
    }).catch((err) => {
      if (!aborted) throw err;
    });

    req.off('close', onClose);
    if (!aborted && onComplete) onComplete();
  }

  async streamZipBundle(req, res, entries, bundleFilename, onComplete) {
    const safeZipName = sanitizeFilename(bundleFilename);
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${safeZipName}"`,
      'Cache-Control': 'no-store',
    });

    const archive = new ZipArchive({ zlib: { level: 1 } });
    let aborted = false;

    const onClose = () => {
      if (!res.writableEnded) {
        aborted = true;
        archive.abort();
      }
    };
    req.on('close', onClose);

    await new Promise((resolve, reject) => {
      archive.on('error', reject);
      res.on('finish', resolve);
      res.on('error', reject);
      archive.pipe(res);

      for (const entry of entries) {
        if (entry.isFolder) {
          archive.directory(entry.filePath, entry.name);
        } else {
          archive.file(entry.filePath, { name: entry.name });
        }
      }
      archive.finalize().catch(reject);
    }).catch((err) => {
      if (!aborted) throw err;
    });

    req.off('close', onClose);
    if (!aborted && onComplete) onComplete();
  }
}
