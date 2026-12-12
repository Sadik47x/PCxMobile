import { initSiteChrome } from '/static/site-chrome.js';
import { sound } from '/static/sound.js';
import {
  buildThumbnailOrSticker,
  canPreviewItem,
  copyTextSafe,
  escapeHtml,
  formatBytes,
  formatSpeed,
  openGuideModal,
  openPcExplorerModal,
  openPreviewModal,
  readDroppedItems,
  showToast,
  timeAgo,
  uploadRawFile,
} from '/static/ui-helpers.js';

const els = {
  hostNamePill: document.getElementById('host-name-pill'),
  deviceDot: document.getElementById('device-dot'),
  deviceText: document.getElementById('device-status-text'),
  devicePill: document.getElementById('device-status-pill'),
  connectedDevicesBar: document.getElementById('connected-devices-bar'),
  guideOpenBtn: document.getElementById('guide-open-btn'),
  approvalModal: document.getElementById('approval-modal'),
  approvalPendingList: document.getElementById('approval-pending-list'),
  approvalToggleBtn: document.getElementById('approval-toggle-btn'),
  managedDevicesList: document.getElementById('managed-devices-list'),
  netBadge: document.getElementById('net-badge'),
  qrContainer: document.getElementById('qr-container'),
  shareUrlText: document.getElementById('share-url-text'),
  copyUrlBtn: document.getElementById('copy-url-btn'),
  ifaceSelect: document.getElementById('interface-select'),
  refreshNetBtn: document.getElementById('refresh-net-btn'),
  pinToggleBtn: document.getElementById('pin-toggle-btn'),
  pinBox: document.getElementById('pin-box'),
  pinDigits: document.getElementById('pin-digits'),
  pinRegenBtn: document.getElementById('pin-regen-btn'),
  dropzone: document.getElementById('pc-dropzone'),
  pickOutboxBtn: document.getElementById('pick-outbox-btn'),
  browsePcBtn: document.getElementById('browse-pc-btn'),
  outboxFileInput: document.getElementById('outbox-file-input'),
  autoExpireSelect: document.getElementById('auto-expire-select'),
  outboxZipBtn: document.getElementById('outbox-zip-btn'),
  clearOutboxBtn: document.getElementById('clear-outbox-btn'),
  outboxCount: document.getElementById('outbox-count'),
  outboxListWrap: document.getElementById('outbox-list-wrap'),
  outboxProgBox: document.getElementById('outbox-progress-box'),
  outboxProgName: document.getElementById('outbox-prog-name'),
  outboxProgStat: document.getElementById('outbox-prog-stat'),
  outboxProgFill: document.getElementById('outbox-prog-fill'),
  inboxCount: document.getElementById('inbox-count'),
  inboxZipBtn: document.getElementById('inbox-zip-btn'),
  inboxListWrap: document.getElementById('inbox-list-wrap'),
  inboxProgBox: document.getElementById('inbox-progress-box'),
  inboxProgName: document.getElementById('inbox-prog-name'),
  inboxProgStat: document.getElementById('inbox-prog-stat'),
  inboxProgFill: document.getElementById('inbox-prog-fill'),
  noteInput: document.getElementById('note-input'),
  sendNoteBtn: document.getElementById('send-note-btn'),
  notesCount: document.getElementById('notes-count'),
  notesList: document.getElementById('notes-list'),
};

let state = {
  shareUrl: '',
  pin: { enabled: false, code: '0000' },
  settings: { inboxDir: '', autoExpireMode: 'off', approvalRequired: false },
  approvals: [],
  inbox: [],
  outbox: [],
  notes: [],
};

let inboxProgTimer = null;
const knownDeviceIds = new Set();
const recentlyLeftAt = new Map();
const autoDownloadedIds = new Set();

function triggerBrowserDownload(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'file';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function renderNetwork(data) {
  if (!data) return;
  state.shareUrl = data.shareUrl || '';
  els.qrContainer.innerHTML = data.qrSvg || '';
  els.shareUrlText.textContent = state.shareUrl || 'No Wi-Fi/LAN detected';

  const ifaces = data.interfaces || [];
  els.ifaceSelect.innerHTML = '';
  if (ifaces.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Connect Wi-Fi or Hotspot...';
    els.ifaceSelect.appendChild(opt);
    els.netBadge.textContent = 'Offline';
  } else {
    ifaces.forEach((iface) => {
      const opt = document.createElement('option');
      opt.value = iface.address;
      opt.textContent = `${iface.badge} · ${iface.address} (${iface.name})`;
      if (iface.address === data.selectedIp) opt.selected = true;
      els.ifaceSelect.appendChild(opt);
    });
    const current = ifaces.find((i) => i.address === data.selectedIp) || ifaces[0];
    els.netBadge.textContent = current.badge;
  }
}

function renderDevices(devices = []) {
  els.connectedDevicesBar.innerHTML = '';

  if (devices.length > 0) {
    els.devicePill.classList.add('hidden');
    const seen = new Set();

    for (const dev of devices) {
      if (seen.has(dev.id)) continue;
      seen.add(dev.id);

      const chip = document.createElement('div');
      chip.className = 'pill pill-mint';
      chip.style.padding = '4px 6px 4px 11px';
      chip.innerHTML = `
        <span class="status-dot online"></span>
        <span>${escapeHtml(dev.deviceName)} (${escapeHtml(dev.ip)})</span>
        <button class="btn btn-sm btn-danger" style="padding:3px 10px; font-size:0.75rem;" data-disconnect-dev="${escapeHtml(dev.id)}" type="button">Disconnect</button>
      `;
      els.connectedDevicesBar.appendChild(chip);
    }
  } else {
    els.devicePill.classList.remove('hidden');
    els.deviceDot.classList.remove('online');
    els.devicePill.classList.remove('pill-mint');
    els.deviceText.textContent = 'Waiting for Phone';
  }
}

function renderPin(pin) {
  state.pin = pin || { enabled: false, code: '0000' };
  els.pinToggleBtn.textContent = state.pin.enabled ? 'On (Locked)' : 'Off';
  els.pinToggleBtn.classList.toggle('btn-mint', state.pin.enabled);
  els.pinToggleBtn.classList.toggle('btn-taro', !state.pin.enabled);
  els.pinBox.classList.toggle('hidden', !state.pin.enabled);

  if (state.pin.enabled && state.pin.code) {
    els.pinDigits.innerHTML = String(state.pin.code)
      .split('')
      .map((d) => `<div class="pin-digit-bubble">${escapeHtml(d)}</div>`)
      .join('');
  }
}

function renderSettingsAndApprovals() {
  const s = state.settings || {};
  els.autoExpireSelect.value = s.autoExpireMode || 'off';
  els.approvalToggleBtn.textContent = s.approvalRequired ? 'On (Strict)' : 'Off';
  els.approvalToggleBtn.classList.toggle('btn-mint', Boolean(s.approvalRequired));
  els.approvalToggleBtn.classList.toggle('btn-taro', !s.approvalRequired);

  const all = state.approvals || [];
  const pending = all.filter((d) => d.status === 'pending');

  els.approvalModal.classList.toggle('hidden', pending.length === 0);
  els.approvalPendingList.innerHTML = '';
  for (const dev of pending) {
    const row = document.createElement('div');
    row.className = 'approval-item';
    row.style.flexDirection = 'column';
    row.style.gap = '10px';
    row.style.padding = '13px';
    row.innerHTML = `
      <div style="font-weight:800; font-size:0.95rem;">
        ${escapeHtml(dev.deviceName)} <span style="color:var(--ink-soft);">(${escapeHtml(dev.ip)})</span>
      </div>
      <div style="display:flex; gap:10px; justify-content:center; width:100%;">
        <button class="btn btn-mint" style="flex:1;" data-allow-dev="${escapeHtml(dev.id)}" type="button">Allow</button>
        <button class="btn btn-danger" style="flex:1;" data-block-dev="${escapeHtml(dev.id)}" type="button">Block</button>
      </div>
    `;
    els.approvalPendingList.appendChild(row);
  }

  const decided = all.filter((d) => d.status !== 'pending');
  els.managedDevicesList.innerHTML = '';
  if (s.approvalRequired && decided.length > 0) {
    for (const dev of decided) {
      const chip = document.createElement('div');
      chip.style.cssText =
        'display:flex; justify-content:space-between; align-items:center; gap:6px; font-size:0.78rem; font-weight:700; background:var(--surface-soft); border:1.5px solid var(--ink); border-radius:12px; padding:5px 9px;';
      chip.innerHTML = `
        <span>${escapeHtml(dev.deviceName)} (${escapeHtml(dev.ip)}) · <strong>${escapeHtml(dev.status)}</strong></span>
        <button class="btn btn-sm" style="padding:2px 8px; font-size:0.72rem;" data-reset-dev="${escapeHtml(dev.id)}" type="button">Reset</button>
      `;
      els.managedDevicesList.appendChild(chip);
    }
  }
}

function renderOutbox() {
  const items = state.outbox;
  els.outboxCount.textContent = String(items.length);
  els.clearOutboxBtn.classList.toggle('hidden', items.length === 0);
  els.outboxZipBtn.classList.toggle('hidden', items.length === 0);

  if (items.length === 0) {
    els.outboxListWrap.innerHTML = `
      <div class="empty-state">
        <svg width="42" height="42" viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <path d="M12 28c0-6.6 5.4-12 12-12 5.3 0 9.8 3.4 11.4 8.2C39.2 24.8 42 28 42 32c0 4.4-3.6 8-8 8H15c-4.4 0-8-3.6-8-8 0-1.6.5-3 1.3-4.2" fill="#FFFFFF" stroke="#3C2E28" stroke-width="2.4" stroke-linecap="round"/>
          <circle cx="20" cy="30" r="1.5" fill="#3C2E28"/>
          <circle cx="29" cy="30" r="1.5" fill="#3C2E28"/>
          <path d="M22.5 33.5c1.2 1 2.8 1 4 0" stroke="#3C2E28" stroke-width="1.8" stroke-linecap="round"/>
        </svg>
        <p>Nothing queued for Phone yet.<br/>Drop files/folders, paste Ctrl+V, or click Browse PC Drives!</p>
      </div>
    `;
    return;
  }

  const list = document.createElement('div');
  list.className = 'file-list';
  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'file-row pop-in';

    let sourceBadge = `<span class="mini-tag">Ready</span>`;
    if (item.source === 'linked') sourceBadge = `<span class="mini-tag linked" title="Shared straight from its original PC folder without copying">Direct from PC</span>`;
    else if (item.source === 'folder-linked') sourceBadge = `<span class="mini-tag folder" title="Shared straight from PC folder as ZIP">Direct Folder · ${item.fileCount} files</span>`;
    else if (item.source === 'folder-queued') sourceBadge = `<span class="mini-tag folder">Folder · ${item.fileCount} files</span>`;

    const dlBadge = item.downloads > 0 ? `<span class="mini-tag dl">Sent ${item.downloads}×</span>` : '';
    const previewable = canPreviewItem(item);

    row.innerHTML = `
      <div class="file-sticker cat-${escapeHtml(item.category)} ${previewable ? 'clickable' : ''}" ${previewable ? `data-preview-outbox="${escapeHtml(item.id)}" title="Preview"` : ''}>
        ${buildThumbnailOrSticker(item)}
      </div>
      <div class="file-meta">
        <div class="file-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
        <div class="file-sub">
          <span>${formatBytes(item.size)}</span>
          ${sourceBadge}
          ${dlBadge}
        </div>
      </div>
      <div class="file-actions">
        ${previewable ? `<button class="btn btn-sm btn-peach" data-preview-outbox="${escapeHtml(item.id)}" type="button">View</button>` : ''}
        <button class="btn btn-sm btn-danger" data-del-outbox="${escapeHtml(item.id)}" type="button" title="Remove from tray">✕</button>
      </div>
    `;
    list.appendChild(row);
  }
  els.outboxListWrap.innerHTML = '';
  els.outboxListWrap.appendChild(list);
}

function renderInbox() {
  const items = state.inbox;
  els.inboxCount.textContent = String(items.length);
  els.inboxZipBtn.classList.toggle('hidden', items.length === 0);

  if (items.length === 0) {
    els.inboxListWrap.innerHTML = `
      <div class="empty-state">
        <svg width="42" height="42" viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <rect x="8" y="18" width="32" height="20" rx="7" fill="#FFFFFF" stroke="#3C2E28" stroke-width="2.4"/>
          <path d="M8 26h9l3 5h8l3-5h9" stroke="#3C2E28" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <p>Files sent from your Phone will appear here and download to your browser Downloads!</p>
      </div>
    `;
    return;
  }

  const list = document.createElement('div');
  list.className = 'file-list';
  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'file-row pop-in';
    const previewable = canPreviewItem(item);

    row.innerHTML = `
      <div class="file-sticker cat-${escapeHtml(item.category)} ${previewable ? 'clickable' : ''}" ${previewable ? `data-preview-inbox="${escapeHtml(item.id)}" title="Preview"` : ''}>
        ${buildThumbnailOrSticker(item)}
      </div>
      <div class="file-meta">
        <div class="file-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
        <div class="file-sub">
          <span>${formatBytes(item.size)}</span>
          <span>· ${timeAgo(item.createdAt)}</span>
        </div>
      </div>
      <div class="file-actions">
        ${previewable ? `<button class="btn btn-sm btn-peach" data-preview-inbox="${escapeHtml(item.id)}" type="button">View</button>` : ''}
        <a class="btn btn-sm btn-mint" href="${escapeHtml(item.downloadUrl)}" download="${escapeHtml(item.name)}">Download</a>
        <button class="btn btn-sm btn-danger" data-del-inbox="${escapeHtml(item.id)}" type="button" title="Delete file">✕</button>
      </div>
    `;
    list.appendChild(row);
  }
  els.inboxListWrap.innerHTML = '';
  els.inboxListWrap.appendChild(list);
}

function renderNotes() {
  const items = state.notes || [];
  els.notesCount.textContent = String(items.length);
  if (items.length === 0) {
    els.notesList.innerHTML = `<div style="text-align:center; padding:12px; color:var(--ink-soft); font-size:0.84rem; font-weight:700;">Share links, Wi-Fi passwords, or snippets both ways!</div>`;
    return;
  }

  els.notesList.innerHTML = '';
  for (const note of items) {
    const card = document.createElement('div');
    card.className = 'note-card pop-in';
    card.innerHTML = `
      <p class="note-text">${escapeHtml(note.text)}</p>
      <div class="note-foot">
        <span><span class="mini-tag" style="background: var(--${note.from === 'PC' ? 'sky' : 'berry'});">${escapeHtml(note.from)}</span> · ${timeAgo(note.createdAt)}</span>
        <div style="display:flex; gap:6px;">
          <button class="btn btn-sm btn-butter" data-copy-note="${escapeHtml(note.id)}" type="button">Copy</button>
          <button class="btn btn-sm btn-danger" data-del-note="${escapeHtml(note.id)}" type="button">✕</button>
        </div>
      </div>
    `;
    els.notesList.appendChild(card);
  }
}

async function fetchFiles() {
  const res = await fetch('/api/files');
  if (!res.ok) return;
  const data = await res.json();
  state.inbox = data.inbox || [];
  state.outbox = data.outbox || [];
  renderOutbox();
  renderInbox();
}

async function queueOutboxEntries(entries) {
  if (!entries || entries.length === 0) return;

  els.outboxProgBox.classList.remove('hidden');
  for (let i = 0; i < entries.length; i += 1) {
    const { file, relativePath } = entries[i];
    els.outboxProgName.textContent = `(${i + 1}/${entries.length}) ${relativePath || file.name}`;
    els.outboxProgStat.textContent = '0%';
    els.outboxProgFill.style.width = '0%';
    try {
      await uploadRawFile(
        '/api/outbox/upload',
        file,
        (prog) => {
          els.outboxProgFill.style.width = `${prog.percent}%`;
          els.outboxProgStat.textContent = `${prog.percent}% · ${formatSpeed(prog.speedBps)}`;
        },
        relativePath ? { 'X-Relative-Path': encodeURIComponent(relativePath) } : {}
      );
    } catch (err) {
      showToast(err.message || 'Could not queue file');
    }
  }
  els.outboxProgBox.classList.add('hidden');
  sound.ding();
  showToast(entries.length === 1 ? 'Ready for Phone!' : `${entries.length} item(s) ready for Phone!`);
  await fetchFiles();
}

function connectWebSocket() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}/ws`);

  ws.onmessage = (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }

    if (msg.type === 'devices_updated') {
      const nextList = msg.devices || [];
      const nextIds = new Set(nextList.map((d) => d.id));
      const now = Date.now();

      for (const oldId of knownDeviceIds) {
        if (!nextIds.has(oldId)) {
          recentlyLeftAt.set(oldId, now);
        }
      }

      const brandNew = nextList.filter((d) => {
        if (knownDeviceIds.has(d.id)) return false;
        const leftTs = recentlyLeftAt.get(d.id) || 0;
        return now - leftTs > 3500;
      });

      knownDeviceIds.clear();
      nextIds.forEach((id) => knownDeviceIds.add(id));

      renderDevices(nextList);
      if (brandNew.length > 0) {
        sound.ding();
        showToast(`${brandNew[0].deviceName} connected!`);
      }
    } else if (msg.type === 'approval_list_updated') {
      state.approvals = msg.approvals || [];
      renderSettingsAndApprovals();
      if (state.approvals.some((d) => d.status === 'pending')) {
        sound.pop();
        showToast('New device waiting for approval!');
      }
    } else if (msg.type === 'inbox_updated') {
      if (msg.added) {
        sound.ding();
        showToast(`Received ${msg.added.name}`);
        els.inboxProgBox.classList.add('hidden');
        if (msg.added.id && !autoDownloadedIds.has(msg.added.id)) {
          autoDownloadedIds.add(msg.added.id);
          triggerBrowserDownload(
            `/api/inbox/${encodeURIComponent(msg.added.id)}/download`,
            msg.added.name
          );
        }
      }
      fetchFiles();
    } else if (msg.type === 'upload_cancelled') {
      els.inboxProgBox.classList.add('hidden');
    } else if (msg.type === 'outbox_updated') {
      fetchFiles();
    } else if (msg.type === 'notes_updated') {
      state.notes = msg.notes || [];
      renderNotes();
      sound.pop();
    } else if (msg.type === 'upload_progress') {
      const pct = msg.total > 0 ? Math.min(100, Math.round((msg.loaded / msg.total) * 100)) : 100;
      els.inboxProgBox.classList.remove('hidden');
      els.inboxProgName.textContent = `Incoming: ${msg.name}`;
      els.inboxProgStat.textContent = `${pct}% · ${formatSpeed(msg.speedBps)}`;
      els.inboxProgFill.style.width = `${pct}%`;
      clearTimeout(inboxProgTimer);
      inboxProgTimer = setTimeout(() => {
        els.inboxProgBox.classList.add('hidden');
      }, 2800);
    }
  };

  ws.onclose = () => {
    setTimeout(connectWebSocket, 1800);
  };
}

async function loadInitialState() {
  const res = await fetch('/api/status');
  const data = await res.json();
  els.hostNamePill.textContent = data.hostName || 'PC Host';
  renderNetwork(data);
  const initDevices = data.devices || [];
  initDevices.forEach((d) => knownDeviceIds.add(d.id));
  renderDevices(initDevices);
  renderPin(data.pin);
  if (data.settings) state.settings = data.settings;
  state.approvals = data.approvals || [];
  renderSettingsAndApprovals();
  state.notes = data.notes || [];
  renderNotes();
  await fetchFiles();
}

// Event Listeners
initSiteChrome('transfer');

els.guideOpenBtn.addEventListener('click', () => {
  sound.pop();
  openGuideModal('pc', { forceShow: true });
});

els.connectedDevicesBar.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-disconnect-dev]');
  if (!btn) return;
  const key = btn.getAttribute('data-disconnect-dev');
  await fetch(`/api/host/devices/${encodeURIComponent(key)}/disconnect`, { method: 'POST' });
  sound.lock();
  showToast('Phone disconnected');
});

els.copyUrlBtn.addEventListener('click', async () => {
  if (!state.shareUrl) return;
  const ok = await copyTextSafe(state.shareUrl);
  sound.pop();
  showToast(ok ? 'Link copied!' : 'Copy blocked by browser');
});

els.ifaceSelect.addEventListener('change', async () => {
  const res = await fetch('/api/host/interface', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address: els.ifaceSelect.value }),
  });
  if (res.ok) {
    renderNetwork(await res.json());
    sound.pop();
  }
});

els.refreshNetBtn.addEventListener('click', async () => {
  const res = await fetch('/api/host/refresh-network');
  if (res.ok) {
    renderNetwork(await res.json());
    sound.pop();
    showToast('Network adapters refreshed');
  }
});

els.pinToggleBtn.addEventListener('click', async () => {
  const res = await fetch('/api/host/pin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: !state.pin.enabled }),
  });
  if (res.ok) {
    renderPin(await res.json());
    sound.lock();
    showToast(state.pin.enabled ? 'PIN Lock enabled' : 'PIN Lock turned off');
  }
});

els.pinRegenBtn.addEventListener('click', async () => {
  const res = await fetch('/api/host/pin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ regenerate: true }),
  });
  if (res.ok) {
    renderPin(await res.json());
    sound.pop();
    showToast('Generated new PIN');
  }
});

els.approvalToggleBtn.addEventListener('click', async () => {
  const next = !state.settings.approvalRequired;
  const res = await fetch('/api/host/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ approvalRequired: next }),
  });
  if (res.ok) {
    const data = await res.json();
    state.settings = data.settings;
    renderSettingsAndApprovals();
    sound.lock();
    showToast(next ? 'Device Approval ON' : 'Device Approval OFF');
  }
});

els.approvalModal.addEventListener('click', async (e) => {
  const allowBtn = e.target.closest('[data-allow-dev]');
  if (allowBtn) {
    const id = allowBtn.getAttribute('data-allow-dev');
    await fetch(`/api/host/devices/${encodeURIComponent(id)}/allow`, { method: 'POST' });
    sound.ding();
    return;
  }
  const blockBtn = e.target.closest('[data-block-dev]');
  if (blockBtn) {
    const id = blockBtn.getAttribute('data-block-dev');
    await fetch(`/api/host/devices/${encodeURIComponent(id)}/block`, { method: 'POST' });
    sound.lock();
  }
});

els.managedDevicesList.addEventListener('click', async (e) => {
  const resetBtn = e.target.closest('[data-reset-dev]');
  if (!resetBtn) return;
  const id = resetBtn.getAttribute('data-reset-dev');
  await fetch(`/api/host/devices/${encodeURIComponent(id)}`, { method: 'DELETE' });
  sound.pop();
});

els.autoExpireSelect.addEventListener('change', async () => {
  const res = await fetch('/api/host/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ autoExpireMode: els.autoExpireSelect.value }),
  });
  if (res.ok) {
    const data = await res.json();
    state.settings = data.settings;
    sound.pop();
    showToast('Auto-clean setting updated');
  }
});

els.pickOutboxBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  els.outboxFileInput.click();
});

els.dropzone.addEventListener('click', (e) => {
  if (e.target.closest('button')) return;
  els.outboxFileInput.click();
});

els.outboxFileInput.addEventListener('change', () => {
  const entries = Array.from(els.outboxFileInput.files || []).map((file) => ({ file, relativePath: null }));
  queueOutboxEntries(entries);
  els.outboxFileInput.value = '';
});

els.dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  els.dropzone.classList.add('drag-over');
});

els.dropzone.addEventListener('dragleave', () => {
  els.dropzone.classList.remove('drag-over');
});

els.dropzone.addEventListener('drop', async (e) => {
  e.preventDefault();
  els.dropzone.classList.remove('drag-over');
  sound.pop();
  const entries = await readDroppedItems(e.dataTransfer);
  if (entries.length) queueOutboxEntries(entries);
});

// Ctrl+V Screenshot Paste anywhere on PC Dashboard!
window.addEventListener('paste', (e) => {
  const items = e.clipboardData?.items ? Array.from(e.clipboardData.items) : [];
  const imageItems = items.filter((it) => it.type.startsWith('image/'));
  if (imageItems.length === 0) return;

  e.preventDefault();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const entries = [];
  imageItems.forEach((it, idx) => {
    const blob = it.getAsFile();
    if (!blob) return;
    const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
    const file = new File([blob], `screenshot-${stamp}${idx > 0 ? `-${idx + 1}` : ''}.${ext}`, {
      type: blob.type,
    });
    entries.push({ file, relativePath: null });
  });
  if (entries.length) {
    sound.pop();
    showToast('Pasted screenshot — sending to Outbox!');
    queueOutboxEntries(entries);
  }
});

els.browsePcBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  sound.pop();
  openPcExplorerModal({
    mode: 'share',
    onSharePaths: async (paths) => {
      const res = await fetch('/api/outbox/link-paths', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths }),
      });
      const data = await res.json();
      if (res.ok && data.added?.length) {
        sound.ding();
        showToast(`Ready for Phone (${data.added.length} item${data.added.length > 1 ? 's' : ''})!`);
        await fetchFiles();
      } else {
        showToast(data.error || 'Could not share selected items');
      }
    },
  });
});

els.clearOutboxBtn.addEventListener('click', async () => {
  await fetch('/api/outbox', { method: 'DELETE' });
  sound.pop();
  await fetchFiles();
});

els.outboxListWrap.addEventListener('click', async (e) => {
  const prevBtn = e.target.closest('[data-preview-outbox]');
  if (prevBtn) {
    const id = prevBtn.getAttribute('data-preview-outbox');
    const item = state.outbox.find((x) => x.id === id);
    if (item) openPreviewModal(item);
    return;
  }
  const btn = e.target.closest('[data-del-outbox]');
  if (!btn) return;
  const id = btn.getAttribute('data-del-outbox');
  await fetch(`/api/outbox/${encodeURIComponent(id)}`, { method: 'DELETE' });
  sound.pop();
  await fetchFiles();
});

els.inboxListWrap.addEventListener('click', async (e) => {
  const prevBtn = e.target.closest('[data-preview-inbox]');
  if (prevBtn) {
    const id = prevBtn.getAttribute('data-preview-inbox');
    const item = state.inbox.find((x) => x.id === id);
    if (item) openPreviewModal(item);
    return;
  }
  const btn = e.target.closest('[data-del-inbox]');
  if (!btn) return;
  const id = btn.getAttribute('data-del-inbox');
  await fetch(`/api/inbox/${encodeURIComponent(id)}`, { method: 'DELETE' });
  sound.pop();
  await fetchFiles();
});

async function submitNote() {
  const text = els.noteInput.value.trim();
  if (!text) return;
  const res = await fetch('/api/notes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (res.ok) {
    els.noteInput.value = '';
    sound.pop();
  }
}

els.sendNoteBtn.addEventListener('click', submitNote);
els.noteInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    submitNote();
  }
});

els.notesList.addEventListener('click', async (e) => {
  const copyBtn = e.target.closest('[data-copy-note]');
  if (copyBtn) {
    const id = copyBtn.getAttribute('data-copy-note');
    const note = state.notes.find((n) => n.id === id);
    if (note) {
      const ok = await copyTextSafe(note.text);
      sound.pop();
      showToast(ok ? 'Note copied!' : 'Could not copy');
    }
    return;
  }
  const delBtn = e.target.closest('[data-del-note]');
  if (delBtn) {
    const id = delBtn.getAttribute('data-del-note');
    await fetch(`/api/notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
    sound.pop();
  }
});

loadInitialState().then(() => {
  connectWebSocket();
  openGuideModal('pc');
});

setInterval(async () => {
  if (!state.shareUrl.includes('127.0.0.1')) return;
  try {
    const res = await fetch('/api/host/refresh-network');
    if (res.ok) renderNetwork(await res.json());
  } catch {
    // Ignore
  }
}, 8000);
