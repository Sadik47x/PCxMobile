import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectCategory } from './files.js';

const SKIP_NAMES = new Set([
  '$recycle.bin',
  'system volume information',
  'recovery',
  'config.msi',
  'pagefile.sys',
  'hiberfil.sys',
  'swapfile.sys',
  'dumpstack.log.tmp',
]);

export async function getAvailableDrives() {
  if (process.platform !== 'win32') return ['/'];
  const letters = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const checks = await Promise.all(
    letters.map(async (letter) => {
      const root = `${letter}:\\`;
      try {
        await fs.promises.access(root);
        return root;
      } catch {
        return null;
      }
    })
  );
  return checks.filter(Boolean);
}

export async function getQuickLocations() {
  const home = os.homedir();
  const candidates = [
    { label: 'Desktop', path: path.join(home, 'Desktop') },
    { label: 'Downloads', path: path.join(home, 'Downloads') },
    { label: 'Documents', path: path.join(home, 'Documents') },
    { label: 'Pictures', path: path.join(home, 'Pictures') },
    { label: 'Videos', path: path.join(home, 'Videos') },
    { label: 'Music', path: path.join(home, 'Music') },
  ];

  const out = [];
  for (const c of candidates) {
    try {
      const st = await fs.promises.stat(c.path);
      if (st.isDirectory()) out.push(c);
    } catch {
      // Skip non-existent directory
    }
  }
  return out;
}

export async function browseDirectory(rawPath) {
  const target = rawPath && String(rawPath).trim() ? path.resolve(String(rawPath).trim()) : os.homedir();
  const stat = await fs.promises.stat(target);
  if (!stat.isDirectory()) {
    throw new Error('Selected path is not a folder');
  }

  const [entries, drives, quickLinks] = await Promise.all([
    fs.promises.readdir(target, { withFileTypes: true }),
    getAvailableDrives(),
    getQuickLocations(),
  ]);

  const dirs = [];
  const files = [];

  for (const entry of entries) {
    if (entry.name.startsWith('.') || SKIP_NAMES.has(entry.name.toLowerCase())) continue;
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) {
      dirs.push({
        name: entry.name,
        path: full,
        isDir: true,
        size: 0,
        category: 'folder',
      });
    } else if (entry.isFile()) {
      try {
        const st = await fs.promises.stat(full);
        files.push({
          name: entry.name,
          path: full,
          isDir: false,
          size: st.size,
          category: detectCategory(entry.name),
        });
      } catch {
        // Skip unreadable protected file
      }
    }
  }

  dirs.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  const parent = path.dirname(target);
  return {
    currentPath: target,
    parentPath: parent !== target ? parent : null,
    drives,
    quickLinks,
    items: [...dirs, ...files],
  };
}
