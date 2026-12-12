export const THEMES = [
  { id: 'butter', name: 'Buttercream', color: '#FFE79A' },
  { id: 'matcha', name: 'Matcha Mint', color: '#B9F1DF' },
  { id: 'sakura', name: 'Strawberry Milk', color: '#FFD2E6' },
  { id: 'cocoa', name: 'Cozy Night Cocoa', color: '#3D3029' },
];

const THEME_KEY = 'pcxmobile_theme';

export function getSavedTheme() {
  return localStorage.getItem(THEME_KEY) || 'butter';
}

export function applyTheme(themeId) {
  const valid = THEMES.some((t) => t.id === themeId) ? themeId : 'butter';
  document.documentElement.setAttribute('data-theme', valid);
  localStorage.setItem(THEME_KEY, valid);
  document.querySelectorAll('[data-theme-dot]').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-theme-dot') === valid);
  });
  return valid;
}

export function renderThemeDots(container, onPick) {
  if (!container) return;
  container.innerHTML = '';
  const current = getSavedTheme();
  for (const t of THEMES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `theme-dot${t.id === current ? ' active' : ''}`;
    btn.style.background = t.color;
    btn.title = t.name;
    btn.setAttribute('aria-label', `Theme: ${t.name}`);
    btn.setAttribute('data-theme-dot', t.id);
    btn.addEventListener('click', () => {
      applyTheme(t.id);
      if (onPick) onPick(t);
    });
    container.appendChild(btn);
  }
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatBytes(bytes) {
  const num = Number(bytes || 0);
  if (num < 1024) return `${num} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let idx = -1;
  let val = num;
  do {
    val /= 1024;
    idx += 1;
  } while (val >= 1024 && idx < units.length - 1);
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export function formatSpeed(bps) {
  const num = Number(bps || 0);
  if (num <= 0) return '0 MB/s';
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(0)} KB/s`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB/s`;
}

export function formatEta(remainingBytes, bps) {
  if (!bps || bps <= 0 || remainingBytes <= 0) return '';
  const sec = Math.ceil(remainingBytes / bps);
  if (sec < 60) return `${sec}s left`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${min}m ${rem}s left`;
}

export function timeAgo(ts) {
  const diff = Math.max(0, Math.floor((Date.now() - Number(ts || Date.now())) / 1000));
  if (diff < 10) return 'just now';
  if (diff < 60) return `${diff}s ago`;
  const min = Math.floor(diff / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

export async function copyTextSafe(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  ta.style.top = '0';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

export function showToast(message) {
  let wrap = document.getElementById('toast-wrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'toast-wrap';
    wrap.className = 'toast-wrap';
    document.body.appendChild(wrap);
  }
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  wrap.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    el.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, 2400);
}

const STICKER_PATHS = {
  image: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="4"/><circle cx="9" cy="10" r="1.7" fill="currentColor"/><path d="M4 17l5-4.5 3.5 3 3-2.5L20 17"/></svg>`,
  video: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="4"/><polygon points="10,9 16,12 10,15" fill="currentColor"/></svg>`,
  audio: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17V6l10-2v11"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/></svg>`,
  doc: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l5 5v12a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20.5v-16A1.5 1.5 0 0 1 6.5 3z"/><path d="M9 12h6M9 16h4"/></svg>`,
  archive: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="6" width="16" height="14" rx="3.5"/><path d="M4 10.5h16M12 6v14M9 3.5c1.5 0 3 2.5 3 2.5s1.5-2.5 3-2.5"/></svg>`,
  app: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><path d="M16.5 13v7M13 16.5h7"/></svg>`,
  folder: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>`,
  other: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4.2v9.6L12 21l-8-4.2V7.2L12 3z"/><path d="M4 7.2L12 11.5l8-4.3M12 11.5V21"/></svg>`,
};

export function getCategorySvg(category) {
  return STICKER_PATHS[category] || STICKER_PATHS.other;
}

export function canPreviewItem(item) {
  if (!item || item.isFolder || !item.previewUrl) return false;
  if (item.category === 'image' || item.category === 'video' || item.category === 'audio') return true;
  const ext = (item.ext || '').toLowerCase();
  return ['pdf', 'txt', 'md', 'json', 'csv'].includes(ext);
}

export function buildThumbnailOrSticker(item) {
  if (item.category === 'image' && item.previewUrl) {
    return `<img class="thumb" loading="lazy" src="${escapeHtml(item.previewUrl)}" alt="" />`;
  }
  return getCategorySvg(item.category);
}

// Single-shot streaming upload (used by PC dropzone + folders)
export function uploadRawFile(url, file, onProgress, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const uploadId =
      (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`).slice(0, 14);
    const startedAt = Date.now();

    xhr.open('POST', url, true);
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.setRequestHeader('X-File-Size', String(file.size));
    xhr.setRequestHeader('X-Upload-Id', uploadId);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    for (const [k, v] of Object.entries(extraHeaders)) {
      if (v !== undefined && v !== null) xhr.setRequestHeader(k, String(v));
    }

    xhr.upload.onprogress = (ev) => {
      if (!ev.lengthComputable || !onProgress) return;
      const elapsedSec = Math.max((Date.now() - startedAt) / 1000, 0.05);
      const speedBps = ev.loaded / elapsedSec;
      onProgress({
        id: uploadId,
        loaded: ev.loaded,
        total: ev.total,
        percent: ev.total > 0 ? Math.min(100, Math.round((ev.loaded / ev.total) * 100)) : 100,
        speedBps,
        eta: formatEta(ev.total - ev.loaded, speedBps),
      });
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          resolve({ ok: true });
        }
      } else {
        let msg = `Upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (parsed?.error) msg = parsed.error;
        } catch {
          // Ignore
        }
        reject(new Error(msg));
      }
    };

    xhr.onerror = () => reject(new Error('Network connection lost'));
    xhr.onabort = () => reject(new Error('Upload cancelled'));
    xhr.send(file);

    if (onProgress) {
      onProgress({ id: uploadId, loaded: 0, total: file.size, percent: 0, speedBps: 0, eta: '', xhr });
    }
  });
}

// Resumable Chunked Upload Controller (Pause / Resume / Cancel safe across Wi-Fi drops)
const CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB chunks for smooth resume + high throughput

export function createResumableUpload(file, onUpdate) {
  const fingerprint = `${file.name}::${file.size}::${file.lastModified || 0}`;
  let paused = false;
  let cancelled = false;
  let activeXhr = null;
  let uploadId = null;

  async function run() {
    const initRes = await fetch('/api/upload/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: file.name,
        totalSize: file.size,
        fingerprint,
      }),
    });
    if (!initRes.ok) {
      const errData = await initRes.json().catch(() => ({}));
      throw new Error(errData.error || 'Could not initialize upload');
    }
    const initData = await initRes.json();
    uploadId = initData.uploadId;
    let offset = initData.offset || 0;
    const sessionStart = Date.now();
    const initialOffset = offset;

    if (initData.resumed && offset > 0) {
      showToast(`Resuming ${file.name} from ${Math.round((offset / Math.max(file.size, 1)) * 100)}%`);
    }

    while (offset < file.size) {
      if (cancelled) throw new Error('Cancelled');
      if (paused) return { paused: true };

      const end = Math.min(offset + CHUNK_BYTES, file.size);
      const slice = file.slice(offset, end);

      const chunkResult = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        activeXhr = xhr;
        xhr.open('POST', `/api/upload/${encodeURIComponent(uploadId)}/chunk?offset=${offset}`, true);
        xhr.setRequestHeader('Content-Type', 'application/octet-stream');

        xhr.upload.onprogress = (ev) => {
          if (!ev.lengthComputable || paused || cancelled) return;
          const loaded = offset + ev.loaded;
          const elapsed = Math.max((Date.now() - sessionStart) / 1000, 0.05);
          const speedBps = (loaded - initialOffset) / elapsed;
          onUpdate({
            loaded,
            total: file.size,
            percent: file.size > 0 ? Math.min(100, Math.round((loaded / file.size) * 100)) : 100,
            speedBps,
            eta: formatEta(file.size - loaded, speedBps),
          });
        };

        xhr.onload = () => {
          activeXhr = null;
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(JSON.parse(xhr.responseText));
          } else {
            let parsed = {};
            try { parsed = JSON.parse(xhr.responseText); } catch {}
            const err = new Error(parsed.error || `Chunk error ${xhr.status}`);
            err.expectedOffset = parsed.expectedOffset;
            reject(err);
          }
        };

        xhr.onerror = () => {
          activeXhr = null;
          reject(new Error('Network interrupted — tap Resume'));
        };

        xhr.onabort = () => {
          activeXhr = null;
          reject(new Error(paused ? 'Paused' : 'Cancelled'));
        };

        xhr.send(slice);
      }).catch(async (err) => {
        if (paused) return { paused: true };
        if (typeof err.expectedOffset === 'number') {
          return { offset: err.expectedOffset };
        }
        throw err;
      });

      if (chunkResult.paused) return { paused: true };
      offset = chunkResult.offset;
      const elapsed = Math.max((Date.now() - sessionStart) / 1000, 0.05);
      const speedBps = (offset - initialOffset) / elapsed;
      onUpdate({
        loaded: offset,
        total: file.size,
        percent: file.size > 0 ? Math.min(100, Math.round((offset / file.size) * 100)) : 100,
        speedBps,
        eta: formatEta(file.size - offset, speedBps),
      });
    }

    if (cancelled) throw new Error('Cancelled');
    if (paused) return { paused: true };

    const finRes = await fetch(`/api/upload/${encodeURIComponent(uploadId)}/finish`, {
      method: 'POST',
    });
    if (!finRes.ok) {
      const errData = await finRes.json().catch(() => ({}));
      throw new Error(errData.error || 'Could not finalize upload');
    }
    return await finRes.json();
  }

  return {
    start: () => {
      paused = false;
      return run();
    },
    pause: () => {
      paused = true;
      if (activeXhr) activeXhr.abort();
    },
    cancel: async () => {
      cancelled = true;
      if (activeXhr) activeXhr.abort();
      if (uploadId) {
        await fetch(`/api/upload/${encodeURIComponent(uploadId)}`, { method: 'DELETE' }).catch(() => {});
      }
    },
  };
}

// Recursive folder + file drop helper
export async function readDroppedItems(dataTransfer) {
  const entries = [];
  const items = dataTransfer?.items ? Array.from(dataTransfer.items) : [];

  if (items.length > 0 && typeof items[0].webkitGetAsEntry === 'function') {
    const roots = items.map((i) => i.webkitGetAsEntry()).filter(Boolean);

    async function walk(entry, prefix = '') {
      if (entry.isFile) {
        const file = await new Promise((res, rej) => entry.file(res, rej));
        entries.push({
          file,
          relativePath: prefix ? `${prefix}/${file.name}` : null,
        });
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
        while (true) {
          const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
          if (!batch || batch.length === 0) break;
          for (const child of batch) {
            await walk(child, nextPrefix);
          }
        }
      }
    }

    for (const root of roots) {
      await walk(root, '');
    }
    return entries;
  }

  const files = dataTransfer?.files ? Array.from(dataTransfer.files) : [];
  return files.map((file) => ({ file, relativePath: null }));
}

// Shared Preview Modal
export function openPreviewModal(item) {
  closeExistingModal('pcx-preview-modal');
  const backdrop = document.createElement('div');
  backdrop.id = 'pcx-preview-modal';
  backdrop.className = 'modal-backdrop';

  const ext = (item.ext || '').toLowerCase();
  let stageHtml = '';
  if (item.category === 'image') {
    stageHtml = `<img src="${escapeHtml(item.previewUrl)}" alt="${escapeHtml(item.name)}" />`;
  } else if (item.category === 'video') {
    stageHtml = `<video src="${escapeHtml(item.previewUrl)}" controls autoplay playsinline></video>`;
  } else if (item.category === 'audio') {
    stageHtml = `<audio src="${escapeHtml(item.previewUrl)}" controls autoplay style="width:100%;"></audio>`;
  } else if (['pdf', 'txt', 'md', 'json', 'csv'].includes(ext)) {
    stageHtml = `<iframe src="${escapeHtml(item.previewUrl)}" title="${escapeHtml(item.name)}"></iframe>`;
  } else {
    stageHtml = `<p style="font-weight:700;">Preview not available for this file type.</p>`;
  }

  backdrop.innerHTML = `
    <div class="modal-card" role="dialog" aria-modal="true" aria-label="File preview">
      <div class="modal-head">
        <h3 class="modal-title" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(item.name)}</h3>
        <button class="btn btn-icon btn-sm" data-close-modal type="button" aria-label="Close">✕</button>
      </div>
      <div class="preview-stage">${stageHtml}</div>
      <div style="display:flex; justify-content:space-between; align-items:center; margin-top:14px; gap:10px;">
        <span class="pill pill-butter">${formatBytes(item.size)}</span>
        <a class="btn btn-mint" href="${escapeHtml(item.downloadUrl)}" download="${escapeHtml(item.name)}">Download File</a>
      </div>
    </div>
  `;

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target.closest('[data-close-modal]')) {
      backdrop.remove();
    }
  });
  document.body.appendChild(backdrop);
}

// Shared Website Footer Legal & Help Modals
const LEGAL_SECTIONS = {
  about: {
    title: 'About PC×Mobile',
    html: `
      <h4>What is PC×Mobile?</h4>
      <p>PC×Mobile is a free, zero-internet, local Wi-Fi file bridge designed to move photos, videos, folders, documents, and quick notes between your Windows PC and any Smartphone at full LAN speed.</p>
      <h4>How It Works</h4>
      <ul>
        <li>Your PC runs a lightweight local web &amp; streaming server over your Wi-Fi router or Mobile Hotspot.</li>
        <li>Your phone connects using its built-in browser (Chrome/Safari) by scanning the QR code — no app store download needed.</li>
        <li>Files stream straight between devices without touching any external cloud server.</li>
      </ul>
    `,
  },
  privacy: {
    title: 'Privacy Policy',
    html: `
      <h4>100% Local &amp; Private by Design</h4>
      <p>PC×Mobile operates strictly inside your own local network (LAN). Zero data is sent to the internet, third-party servers, or analytics tools.</p>
      <ul>
        <li><strong>No Cloud Storage:</strong> All files travel directly between your phone and your PC browser on your local network.</li>
        <li><strong>No Tracking or Telemetry:</strong> Zero cookies for ads, zero accounts, zero logins, zero usage tracking.</li>
        <li><strong>Optional Controls:</strong> You can turn on the 4-Digit PIN Lock and Device Approval popup anytime when using shared Wi-Fi networks.</li>
      </ul>
    `,
  },
  terms: {
    title: 'Terms & Conditions',
    html: `
      <h4>Acceptable &amp; Safe Local Usage</h4>
      <ul>
        <li><strong>Your Network Responsibility:</strong> Anyone connected to the same Wi-Fi network can reach the local link unless you enable the <strong>PIN Lock</strong> or <strong>Approve New Devices</strong> guard. Always use PIN or Approval on public/college/office Wi-Fi.</li>
        <li><strong>File Ownership:</strong> You are solely responsible for the files you transfer. Files shared via <strong>Browse PC Drives</strong> stay untouched on your PC; removing them from the share list only unlinks them.</li>
        <li><strong>No Warranty:</strong> Provided "as-is" as a free local utility. Always keep backups of critical files before deleting originals.</li>
      </ul>
    `,
  },
  faq: {
    title: 'Troubleshooting & Tips',
    html: `
      <h4>Cannot open the page on your phone?</h4>
      <ul>
        <li>Verify that both your PC and phone are connected to the same Wi-Fi network or Mobile Hotspot.</li>
        <li>On first launch, allow Node.js through <strong>Windows Defender Firewall</strong> when prompted.</li>
        <li>Use the <strong>Adapter Dropdown</strong> or Refresh button under the QR card to verify the active Wi-Fi or Hotspot IP address.</li>
      </ul>
      <h4>How to get maximum transfer speed?</h4>
      <ul>
        <li>Prefer a 5 GHz Wi-Fi router or 5 GHz Hotspot (typically 30–80+ MB/s vs 5–15 MB/s on 2.4 GHz).</li>
        <li>For large videos or full directories on PC, use <strong>Browse PC Drives</strong> to stream directly from disk without duplicating files.</li>
      </ul>
    `,
  },
};

export function openSiteInfoModal(sectionKey = 'about') {
  closeExistingModal('pcx-legal-modal');
  const backdrop = document.createElement('div');
  backdrop.id = 'pcx-legal-modal';
  backdrop.className = 'modal-backdrop';

  function renderModal(key) {
    const data = LEGAL_SECTIONS[key] || LEGAL_SECTIONS.about;
    backdrop.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="${escapeHtml(data.title)}">
        <div class="modal-head">
          <h3 class="modal-title">${escapeHtml(data.title)}</h3>
          <button class="btn btn-icon btn-sm" data-close-modal type="button" aria-label="Close">✕</button>
        </div>
        <div class="guide-tabs">
          <button class="btn btn-sm ${key === 'about' ? 'btn-butter' : ''}" data-legal-tab="about" type="button">About</button>
          <button class="btn btn-sm ${key === 'privacy' ? 'btn-mint' : ''}" data-legal-tab="privacy" type="button">Privacy Policy</button>
          <button class="btn btn-sm ${key === 'terms' ? 'btn-sky' : ''}" data-legal-tab="terms" type="button">Terms &amp; Conditions</button>
          <button class="btn btn-sm ${key === 'faq' ? 'btn-peach' : ''}" data-legal-tab="faq" type="button">FAQ / Help</button>
        </div>
        <div class="legal-body">${data.html}</div>
        <div style="margin-top:14px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <span class="made-with-love">Made with ❤️ by Sadik</span>
          <button class="btn btn-sm btn-butter" data-close-modal type="button">Close</button>
        </div>
      </div>
    `;
  }

  renderModal(sectionKey);

  backdrop.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('[data-legal-tab]');
    if (tabBtn) {
      renderModal(tabBtn.getAttribute('data-legal-tab'));
      return;
    }
    if (e.target === backdrop || e.target.closest('[data-close-modal]')) {
      backdrop.remove();
    }
  });

  document.body.appendChild(backdrop);
}

// Clear Step-by-Step First-Run Instruction Popup (Desktop & Mobile Tabs!)
export function openGuideModal(defaultTab = 'pc', { forceShow = false } = {}) {
  const SEEN_KEY = `pcxmobile_guide_seen_${defaultTab}_v1`;
  if (!forceShow && localStorage.getItem(SEEN_KEY) === 'true') return;

  closeExistingModal('pcx-guide-modal');
  const backdrop = document.createElement('div');
  backdrop.id = 'pcx-guide-modal';
  backdrop.className = 'modal-backdrop';

  function render(tab) {
    const pcCards = `
      <div class="guide-grid">
        <div class="guide-step">
          <span class="guide-num">1</span>
          <h4>Connect Network</h4>
          <p>Join the same Wi-Fi network on PC and phone, or enable your phone's Hotspot (mobile data can stay off).</p>
        </div>
        <div class="guide-step">
          <span class="guide-num">2</span>
          <h4>Send to Phone</h4>
          <p>Drop files or folders, press <strong>Ctrl+V</strong> for screenshots, or use <strong>Browse PC Drives</strong> to stream large videos without copying.</p>
        </div>
        <div class="guide-step">
          <span class="guide-num">3</span>
          <h4>Receive &amp; Protect</h4>
          <p>Incoming files download to your browser's default <strong>Downloads</strong> folder. Device Approval is ON by default — click <strong>Allow</strong> when your phone connects.</p>
        </div>
      </div>
    `;

    const mobileCards = `
      <div class="guide-grid">
        <div class="guide-step">
          <span class="guide-num">1</span>
          <h4>Scan QR Code</h4>
          <p>Scan the QR code on your PC screen using your phone's camera. No app download is required.</p>
        </div>
        <div class="guide-step">
          <span class="guide-num">2</span>
          <h4>Send Photos &amp; Videos</h4>
          <p>Tap <strong>Pick Files</strong> or <strong>Camera Snap</strong>. Large uploads support Pause &amp; Resume at full Wi-Fi speed.</p>
        </div>
        <div class="guide-step">
          <span class="guide-num">3</span>
          <h4>Preview &amp; Download</h4>
          <p>Files shared from PC appear in <strong>From PC</strong>. Tap <strong>View</strong> to preview or <strong>Download / ZIP All</strong> to save.</p>
        </div>
      </div>
    `;

    const tipsCards = `
      <div class="guide-grid">
        <div class="guide-step">
          <span class="guide-num">★</span>
          <h4>Windows Firewall</h4>
          <p>If Windows Defender Firewall prompts on first run, choose <strong>Allow access</strong> so your phone can reach the local server.</p>
        </div>
        <div class="guide-step">
          <span class="guide-num">★</span>
          <h4>Shared Wi-Fi Security</h4>
          <p><strong>Approve Devices</strong> is enabled by default, and you can also enable the 4-digit <strong>PIN Lock</strong> on public networks.</p>
        </div>
        <div class="guide-step">
          <span class="guide-num">★</span>
          <h4>100% Free &amp; Local</h4>
          <p>Zero file size limits and zero external servers. Everything streams directly inside your local network.</p>
        </div>
      </div>
    `;

    backdrop.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="How to use PCxMobile">
        <div class="modal-head">
          <h3 class="modal-title">Welcome to PC×Mobile — Easy Guide</h3>
          <button class="btn btn-icon btn-sm" data-close-guide type="button" aria-label="Close">✕</button>
        </div>

        <div class="guide-tabs">
          <button class="btn btn-sm ${tab === 'pc' ? 'btn-butter' : ''}" data-guide-tab="pc" type="button">Desktop (PC) Steps</button>
          <button class="btn btn-sm ${tab === 'mobile' ? 'btn-berry' : ''}" data-guide-tab="mobile" type="button">Phone (Mobile) Steps</button>
          <button class="btn btn-sm ${tab === 'tips' ? 'btn-mint' : ''}" data-guide-tab="tips" type="button">Safety &amp; Speed Tips</button>
        </div>

        ${tab === 'pc' ? pcCards : tab === 'mobile' ? mobileCards : tipsCards}

        <div style="margin-top:16px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
          <label style="display:flex; align-items:center; gap:7px; font-size:0.84rem; font-weight:700; cursor:pointer;">
            <input id="guide-dont-show" type="checkbox" checked style="width:17px; height:17px; accent-color:var(--ink);" />
            Don't auto-popup next time
          </label>
          <button class="btn btn-mint" data-start-using type="button">Got It, Let's Go!</button>
        </div>
      </div>
    `;
  }

  render(defaultTab);

  backdrop.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('[data-guide-tab]');
    if (tabBtn) {
      render(tabBtn.getAttribute('data-guide-tab'));
      return;
    }
    if (
      e.target === backdrop ||
      e.target.closest('[data-close-guide]') ||
      e.target.closest('[data-start-using]')
    ) {
      const cb = backdrop.querySelector('#guide-dont-show');
      if (cb && cb.checked) {
        localStorage.setItem(SEEN_KEY, 'true');
      }
      backdrop.remove();
    }
  });

  document.body.appendChild(backdrop);
}

export function attachFooterHandlers(footerEl) {
  if (!footerEl) return;
  footerEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open-legal]');
    if (!btn) return;
    openSiteInfoModal(btn.getAttribute('data-open-legal'));
  });
}

// Built-in In-Page PC File & Folder Browser Modal
export function openPcExplorerModal({ startPath = '', onSharePaths } = {}) {
  closeExistingModal('pcx-explorer-modal');
  const backdrop = document.createElement('div');
  backdrop.id = 'pcx-explorer-modal';
  backdrop.className = 'modal-backdrop';

  const selectedPaths = new Set();
  let currentData = null;
  let filterQuery = '';

  backdrop.innerHTML = `
    <div class="modal-card" style="max-width:740px;" role="dialog" aria-modal="true" aria-label="PC File Browser">
      <div class="modal-head">
        <div>
          <h3 class="modal-title">Browse PC Drives (Big Files &amp; Folders)</h3>
          <div style="font-size:0.8rem; color:var(--ink-soft); font-weight:700; margin-top:2px;">
            Files stay in their original folder — nothing gets duplicated on your PC.
          </div>
        </div>
        <button class="btn btn-icon btn-sm" data-close-explorer type="button" aria-label="Close">✕</button>
      </div>

      <div id="pcb-quick-chips" class="pc-nav-chips"></div>

      <div class="pc-path-bar">
        <button id="pcb-up-btn" class="btn btn-sm btn-butter" type="button">↑ Up</button>
        <div id="pcb-path-text" class="pc-path-pill">Loading...</div>
      </div>

      <div class="pc-path-bar">
        <input id="pcb-filter-input" type="text" placeholder="Search in this folder..." style="flex:1; min-width:0; border:2px solid var(--ink); border-radius:999px; padding:7px 13px; font-size:0.83rem; font-weight:700; background:var(--surface-soft); outline:none;" />
      </div>

      <div id="pcb-list" class="pc-browser-list">
        <div style="text-align:center; padding:24px; font-weight:700; color:var(--ink-soft);">Loading PC folders...</div>
      </div>

      <div style="margin-top:14px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
        <span id="pcb-sel-count" style="font-size:0.82rem; font-weight:800; color:var(--ink-soft);">Tap a file/folder or check multiple</span>
        <div style="display:flex; gap:8px;">
          <button class="btn btn-sm" data-close-explorer type="button">Cancel</button>
          <button id="pcb-share-selected-btn" class="btn btn-mint" type="button" disabled>Send Selected (0)</button>
        </div>
      </div>
    </div>
  `;

  const quickChipsEl = backdrop.querySelector('#pcb-quick-chips');
  const upBtn = backdrop.querySelector('#pcb-up-btn');
  const pathTextEl = backdrop.querySelector('#pcb-path-text');
  const listEl = backdrop.querySelector('#pcb-list');
  const filterInput = backdrop.querySelector('#pcb-filter-input');
  const selCountEl = backdrop.querySelector('#pcb-sel-count');
  const shareSelectedBtn = backdrop.querySelector('#pcb-share-selected-btn');

  function updateSelectedFooter() {
    const count = selectedPaths.size;
    shareSelectedBtn.disabled = count === 0;
    shareSelectedBtn.textContent = `Send Selected (${count})`;
    selCountEl.textContent = count > 0 ? `${count} item(s) selected` : 'Tap a file/folder or check multiple';
  }

  function renderEntries() {
    if (!currentData) return;
    const query = filterQuery.trim().toLowerCase();
    const visible = currentData.items.filter((it) => !query || it.name.toLowerCase().includes(query));

    if (visible.length === 0) {
      listEl.innerHTML = `<div class="empty-state" style="padding:20px;"><p>Folder is empty (or no search match).</p></div>`;
      return;
    }

    listEl.innerHTML = '';
    for (const item of visible) {
      const row = document.createElement('div');
      row.className = 'pc-entry-row';
      const checked = selectedPaths.has(item.path);

      if (item.isDir) {
        row.innerHTML = `
          <input type="checkbox" data-check-path="${escapeHtml(item.path)}" ${checked ? 'checked' : ''} style="width:18px; height:18px; accent-color:var(--ink); cursor:pointer;" />
          <div class="pc-entry-main" data-open-dir="${escapeHtml(item.path)}">
            <div class="file-sticker cat-folder" style="width:36px; height:36px; border-radius:11px;">${getCategorySvg('folder')}</div>
            <div class="file-meta">
              <div class="file-name">${escapeHtml(item.name)}</div>
              <div class="file-sub">Folder · Click name to open inside</div>
            </div>
          </div>
          <button class="btn btn-sm btn-peach" data-send-one="${escapeHtml(item.path)}" type="button">Send Folder (ZIP)</button>
        `;
      } else {
        row.innerHTML = `
          <input type="checkbox" data-check-path="${escapeHtml(item.path)}" ${checked ? 'checked' : ''} style="width:18px; height:18px; accent-color:var(--ink); cursor:pointer;" />
          <div class="pc-entry-main" data-toggle-path="${escapeHtml(item.path)}">
            <div class="file-sticker cat-${escapeHtml(item.category)}" style="width:36px; height:36px; border-radius:11px;">${getCategorySvg(item.category)}</div>
            <div class="file-meta">
              <div class="file-name">${escapeHtml(item.name)}</div>
              <div class="file-sub">${formatBytes(item.size)}</div>
            </div>
          </div>
          <button class="btn btn-sm btn-mint" data-send-one="${escapeHtml(item.path)}" type="button">Send</button>
        `;
      }
      listEl.appendChild(row);
    }
  }

  async function loadDir(targetPath = '') {
    listEl.innerHTML = `<div style="text-align:center; padding:24px; font-weight:700; color:var(--ink-soft);">Opening folder...</div>`;
    const qs = new URLSearchParams();
    if (targetPath) qs.set('path', targetPath);

    const res = await fetch(`/api/host/browse?${qs.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.ok) {
      showToast(data.error || 'Cannot open that folder');
      return;
    }
    currentData = data;
    filterQuery = '';
    filterInput.value = '';
    pathTextEl.textContent = data.currentPath;
    pathTextEl.title = data.currentPath;
    upBtn.disabled = !data.parentPath;

    quickChipsEl.innerHTML = '';
    for (const q of data.quickLinks || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm btn-sky';
      btn.textContent = q.label;
      btn.addEventListener('click', () => loadDir(q.path));
      quickChipsEl.appendChild(btn);
    }
    for (const drv of data.drives || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm btn-butter';
      btn.textContent = drv.replace('\\', '');
      btn.addEventListener('click', () => loadDir(drv));
      quickChipsEl.appendChild(btn);
    }

    renderEntries();
  }

  upBtn.addEventListener('click', () => {
    if (currentData?.parentPath) loadDir(currentData.parentPath);
  });

  filterInput.addEventListener('input', () => {
    filterQuery = filterInput.value;
    renderEntries();
  });

  shareSelectedBtn.addEventListener('click', async () => {
    if (selectedPaths.size === 0) return;
    if (onSharePaths) await onSharePaths(Array.from(selectedPaths));
    backdrop.remove();
  });

  listEl.addEventListener('change', (e) => {
    const cb = e.target.closest('[data-check-path]');
    if (!cb) return;
    const p = cb.getAttribute('data-check-path');
    if (cb.checked) selectedPaths.add(p);
    else selectedPaths.delete(p);
    updateSelectedFooter();
  });

  listEl.addEventListener('click', async (e) => {
    const openBtn = e.target.closest('[data-open-dir]');
    if (openBtn) {
      loadDir(openBtn.getAttribute('data-open-dir'));
      return;
    }
    const toggleRow = e.target.closest('[data-toggle-path]');
    if (toggleRow) {
      const p = toggleRow.getAttribute('data-toggle-path');
      if (selectedPaths.has(p)) selectedPaths.delete(p);
      else selectedPaths.add(p);
      renderEntries();
      updateSelectedFooter();
      return;
    }
    const sendBtn = e.target.closest('[data-send-one]');
    if (sendBtn) {
      const p = sendBtn.getAttribute('data-send-one');
      if (onSharePaths) await onSharePaths([p]);
      backdrop.remove();
    }
  });

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target.closest('[data-close-explorer]')) {
      backdrop.remove();
    }
  });

  document.body.appendChild(backdrop);
  loadDir(startPath);
}

function closeExistingModal(id) {
  const prev = document.getElementById(id);
  if (prev) prev.remove();
}
