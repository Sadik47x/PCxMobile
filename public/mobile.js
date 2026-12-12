import { initSiteChrome } from '/static/site-chrome.js';
import { sound } from '/static/sound.js';
import {
  buildThumbnailOrSticker,
  canPreviewItem,
  copyTextSafe,
  createResumableUpload,
  escapeHtml,
  formatBytes,
  formatSpeed,
  openGuideModal,
  openPreviewModal,
  showToast,
  timeAgo,
} from '/static/ui-helpers.js';

const els = {
  pinScreen: document.getElementById('pin-screen'),
  pinHostLabel: document.getElementById('pin-host-label'),
  pinDots: document.getElementById('pin-dots'),
  pinError: document.getElementById('pin-error'),
  keypad: document.getElementById('keypad'),
  approvalScreen: document.getElementById('approval-screen'),
  approvalTitle: document.getElementById('approval-title'),
  approvalDesc: document.getElementById('approval-desc'),
  approvalRetryBtn: document.getElementById('approval-retry-btn'),
  disconnectedScreen: document.getElementById('disconnected-screen'),
  disconnectedTitle: document.getElementById('disconnected-title'),
  disconnectedDesc: document.getElementById('disconnected-desc'),
  reconnectBtn: document.getElementById('reconnect-btn'),
  mobileApp: document.getElementById('mobile-app'),
  connDot: document.getElementById('conn-dot'),
  connLabel: document.getElementById('conn-label'),
  guideOpenBtn: document.getElementById('guide-open-btn'),
  mobileDisconnectBtn: document.getElementById('mobile-disconnect-btn'),
  sentBadge: document.getElementById('sent-badge'),
  pickFilesBtn: document.getElementById('pick-files-btn'),
  cameraSnapBtn: document.getElementById('camera-snap-btn'),
  mobileFileInput: document.getElementById('mobile-file-input'),
  cameraFileInput: document.getElementById('camera-file-input'),
  uploadQueue: document.getElementById('upload-queue'),
  outboxCount: document.getElementById('outbox-count'),
  outboxZipBtn: document.getElementById('outbox-zip-btn'),
  outboxListWrap: document.getElementById('outbox-list-wrap'),
  refreshFilesBtn: document.getElementById('refresh-files-btn'),
  noteInput: document.getElementById('note-input'),
  sendNoteBtn: document.getElementById('send-note-btn'),
  notesCount: document.getElementById('notes-count'),
  notesList: document.getElementById('notes-list'),
};

const tabId = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`).slice(0, 14);

let state = {
  hostName: 'PC',
  pinInput: '',
  outbox: [],
  notes: [],
  sentCount: 0,
  ws: null,
  reconnectTimer: null,
  guideChecked: false,
  manualDisconnect: false,
};

const activeUploads = new Map(); // localId -> { localId, file, name, loaded, total, percent, speedBps, eta, status, label, controller }

function renderPinDots() {
  const dots = els.pinDots.querySelectorAll('.pin-dot');
  dots.forEach((dot, idx) => {
    const ch = state.pinInput[idx];
    dot.textContent = ch ? '●' : '';
    dot.classList.toggle('filled', Boolean(ch));
  });
}

function showPinGate(hostName) {
  els.mobileApp.classList.add('hidden');
  els.approvalScreen.classList.add('hidden');
  els.disconnectedScreen.classList.add('hidden');
  els.pinScreen.classList.remove('hidden');
  els.pinHostLabel.textContent = `Connecting to ${hostName || 'PC'}`;
  state.pinInput = '';
  els.pinError.textContent = '';
  renderPinDots();
}

function showApprovalGate(status) {
  els.mobileApp.classList.add('hidden');
  els.pinScreen.classList.add('hidden');
  els.disconnectedScreen.classList.add('hidden');
  els.approvalScreen.classList.remove('hidden');
  if (status === 'blocked') {
    els.approvalTitle.textContent = 'Access Blocked by PC';
    els.approvalDesc.innerHTML = 'The PC owner blocked this device. Ask them to tap <strong>Reset</strong> in Security settings.';
  } else {
    els.approvalTitle.textContent = 'Waiting for PC Approval';
    els.approvalDesc.innerHTML = 'Look at your PC screen and click <strong>Allow</strong> to connect this phone!';
  }
}

function showDisconnectedGate(reason = 'Disconnected from PC') {
  els.mobileApp.classList.add('hidden');
  els.pinScreen.classList.add('hidden');
  els.approvalScreen.classList.add('hidden');
  els.disconnectedScreen.classList.remove('hidden');
  els.disconnectedTitle.textContent = reason;
  els.disconnectedDesc.textContent = 'Session ended cleanly. Tap Reconnect whenever you want to jump back in.';
}

function showMobileApp() {
  els.pinScreen.classList.add('hidden');
  els.approvalScreen.classList.add('hidden');
  els.disconnectedScreen.classList.add('hidden');
  els.mobileApp.classList.remove('hidden');
  if (!state.guideChecked) {
    state.guideChecked = true;
    openGuideModal('mobile');
  }
}

function renderOutbox() {
  const items = state.outbox;
  els.outboxCount.textContent = String(items.length);
  els.outboxZipBtn.classList.toggle('hidden', items.length === 0);

  if (items.length === 0) {
    els.outboxListWrap.innerHTML = `
      <div class="empty-state">
        <svg width="40" height="40" viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <path d="M12 28c0-6.6 5.4-12 12-12 5.3 0 9.8 3.4 11.4 8.2C39.2 24.8 42 28 42 32c0 4.4-3.6 8-8 8H15c-4.4 0-8-3.6-8-8 0-1.6.5-3 1.3-4.2" fill="#FFFFFF" stroke="#3C2E28" stroke-width="2.4" stroke-linecap="round"/>
          <circle cx="20" cy="30" r="1.5" fill="#3C2E28"/>
          <circle cx="29" cy="30" r="1.5" fill="#3C2E28"/>
          <path d="M22.5 33.5c1.2 1 2.8 1 4 0" stroke="#3C2E28" stroke-width="1.8" stroke-linecap="round"/>
        </svg>
        <p>No files from PC yet.<br/>Drop files on your PC screen and they pop up right here!</p>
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
    const dlLabel = item.isFolder ? 'ZIP' : 'Download';
    const subTag = item.isFolder ? `<span class="mini-tag folder">${item.fileCount} files · ZIP</span>` : '';

    row.innerHTML = `
      <div class="file-sticker cat-${escapeHtml(item.category)} ${previewable ? 'clickable' : ''}" ${previewable ? `data-preview-item="${escapeHtml(item.id)}"` : ''}>
        ${buildThumbnailOrSticker(item)}
      </div>
      <div class="file-meta">
        <div class="file-name">${escapeHtml(item.name)}</div>
        <div class="file-sub">
          <span>${formatBytes(item.size)}</span>
          ${subTag}
          <span>· ${timeAgo(item.createdAt)}</span>
        </div>
      </div>
      <div class="file-actions">
        ${previewable ? `<button class="btn btn-sm btn-peach" data-preview-item="${escapeHtml(item.id)}" type="button">View</button>` : ''}
        <a class="btn btn-sm btn-mint" href="${escapeHtml(item.downloadUrl)}" download="${escapeHtml(item.isFolder ? `${item.name}.zip` : item.name)}">${dlLabel}</a>
      </div>
    `;
    list.appendChild(row);
  }
  els.outboxListWrap.innerHTML = '';
  els.outboxListWrap.appendChild(list);
}

function renderNotes() {
  const items = state.notes || [];
  els.notesCount.textContent = String(items.length);
  if (items.length === 0) {
    els.notesList.innerHTML = `<div style="text-align:center; padding:10px; color:var(--ink-soft); font-size:0.84rem; font-weight:700;">No notes yet — send a link or message!</div>`;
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
        <button class="btn btn-sm btn-butter" data-copy-note="${escapeHtml(note.id)}" type="button">Copy</button>
      </div>
    `;
    els.notesList.appendChild(card);
  }
}

function renderUploadQueue() {
  const entries = Array.from(activeUploads.values());
  if (entries.length === 0) {
    els.uploadQueue.classList.add('hidden');
    els.uploadQueue.innerHTML = '';
    return;
  }

  els.uploadQueue.classList.remove('hidden');

  for (const item of entries) {
    let el = els.uploadQueue.querySelector(`[data-queue-id="${item.localId}"]`);
    const isUploading = item.status === 'uploading';
    const isPaused = item.status === 'paused' || item.status === 'error';
    const statRight = isUploading
      ? `${item.percent}% · ${formatSpeed(item.speedBps)} ${item.eta ? `· ${item.eta}` : ''}`
      : `${item.percent}% · ${item.label}`;

    const renderKey = `${item.status}`;
    if (!el || el.dataset.status !== renderKey) {
      const fresh = document.createElement('div');
      fresh.className = 'queue-item';
      fresh.dataset.queueId = item.localId;
      fresh.dataset.status = renderKey;

      let controlsHtml = '';
      if (isUploading) {
        controlsHtml = `
          <button class="btn btn-sm btn-butter" data-pause-upload="${escapeHtml(item.localId)}" type="button">Pause</button>
          <button class="btn btn-sm btn-danger" data-cancel-upload="${escapeHtml(item.localId)}" type="button">✕</button>
        `;
      } else if (isPaused) {
        controlsHtml = `
          <button class="btn btn-sm btn-mint" data-resume-upload="${escapeHtml(item.localId)}" type="button">Resume</button>
          <button class="btn btn-sm btn-danger" data-cancel-upload="${escapeHtml(item.localId)}" type="button">✕</button>
        `;
      } else {
        controlsHtml = `<span class="mini-tag" style="background:var(--mint);">${escapeHtml(item.label)}</span>`;
      }

      fresh.innerHTML = `
        <div class="queue-top">
          <span class="queue-name">${escapeHtml(item.name)}</span>
          <div style="display:flex; gap:5px;">${controlsHtml}</div>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${item.percent}%"></div></div>
        <div class="queue-stats">
          <span class="q-bytes">${formatBytes(item.loaded)} / ${formatBytes(item.total)}</span>
          <span class="q-right">${escapeHtml(statRight)}</span>
        </div>
      `;
      if (el) el.replaceWith(fresh);
      else els.uploadQueue.appendChild(fresh);
    } else {
      el.querySelector('.progress-fill').style.width = `${item.percent}%`;
      el.querySelector('.q-bytes').textContent = `${formatBytes(item.loaded)} / ${formatBytes(item.total)}`;
      el.querySelector('.q-right').textContent = statRight;
    }
  }

  for (const child of Array.from(els.uploadQueue.children)) {
    if (!activeUploads.has(child.dataset.queueId)) {
      child.remove();
    }
  }
}

async function runUploadRecord(record) {
  record.status = 'uploading';
  record.label = 'Sending...';
  renderUploadQueue();

  try {
    const res = await record.controller.start();
    if (res?.paused) {
      record.status = 'paused';
      record.label = 'Paused';
      renderUploadQueue();
      return;
    }
    record.status = 'done';
    record.percent = 100;
    record.loaded = record.total;
    record.label = 'Sent!';
    state.sentCount += 1;
    els.sentBadge.textContent = `${state.sentCount} Sent`;
    els.sentBadge.classList.remove('hidden');
    sound.ding();
    renderUploadQueue();

    setTimeout(() => {
      if (activeUploads.get(record.localId)?.status === 'done') {
        activeUploads.delete(record.localId);
        renderUploadQueue();
      }
    }, 3500);
  } catch (err) {
    if (record.status === 'cancelled') {
      activeUploads.delete(record.localId);
    } else if (err.message === 'Paused') {
      record.status = 'paused';
      record.label = 'Paused';
    } else {
      record.status = 'error';
      record.label = err.message || 'Interrupted';
    }
    renderUploadQueue();
  }
}

async function handleSelectedFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  for (const file of files) {
    const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const record = {
      localId,
      file,
      name: file.name,
      loaded: 0,
      total: file.size,
      percent: 0,
      speedBps: 0,
      eta: '',
      status: 'uploading',
      label: 'Sending...',
      controller: null,
    };

    record.controller = createResumableUpload(file, (prog) => {
      record.loaded = prog.loaded;
      record.total = prog.total;
      record.percent = prog.percent;
      record.speedBps = prog.speedBps;
      record.eta = prog.eta;
      renderUploadQueue();
    });

    activeUploads.set(localId, record);
    await runUploadRecord(record);
  }
}

async function fetchFiles() {
  const res = await fetch('/api/files');
  if (res.status === 401) {
    showPinGate(state.hostName);
    return;
  }
  if (res.status === 403) {
    const d = await res.json().catch(() => ({}));
    showApprovalGate(d.approvalStatus || 'pending');
    return;
  }
  if (!res.ok) return;
  const data = await res.json();
  state.outbox = data.outbox || [];
  renderOutbox();
}

function connectWebSocket() {
  if (state.manualDisconnect) return;
  if (state.ws && (state.ws.readyState === 0 || state.ws.readyState === 1)) return;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}/ws?tabId=${encodeURIComponent(tabId)}`);
  state.ws = ws;

  ws.onopen = () => {
    els.connDot.classList.add('online');
    els.connLabel.textContent = `Connected to ${state.hostName}`;
  };

  ws.onmessage = (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }

    if (msg.type === 'auth_required') {
      showPinGate(state.hostName);
      return;
    }
    if (msg.type === 'force_disconnected') {
      state.manualDisconnect = true;
      sound.lock();
      showDisconnectedGate(msg.reason || 'Disconnected by PC');
      return;
    }
    if (msg.type === 'approval_granted') {
      sound.ding();
      init();
      return;
    }
    if (msg.type === 'approval_blocked') {
      sound.lock();
      showApprovalGate('blocked');
      return;
    }
    if (msg.type === 'outbox_updated') {
      sound.pop();
      fetchFiles();
    } else if (msg.type === 'notes_updated') {
      state.notes = msg.notes || [];
      renderNotes();
      sound.pop();
    }
  };

  ws.onclose = (ev) => {
    els.connDot.classList.remove('online');
    if (ev.code === 4401) {
      showPinGate(state.hostName);
      return;
    }
    if (ev.code === 4403 || state.manualDisconnect) {
      state.manualDisconnect = true;
      showDisconnectedGate(ev.reason || 'Disconnected from PC');
      return;
    }
    els.connLabel.textContent = 'Reconnecting to PC...';
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = setTimeout(connectWebSocket, 1800);
  };
}

async function disconnectNow() {
  state.manualDisconnect = true;
  clearTimeout(state.reconnectTimer);
  if (state.ws) {
    try {
      if (state.ws.readyState === 1) {
        state.ws.send(JSON.stringify({ type: 'bye' }));
      }
      state.ws.close(1000, 'User disconnected');
    } catch {}
    state.ws = null;
  }
  await fetch(`/api/mobile/bye?tabId=${encodeURIComponent(tabId)}&all=1`, { method: 'POST' }).catch(() => {});
  sound.lock();
  showDisconnectedGate('Disconnected from PC');
}

function sendTabCloseBye() {
  if (state.manualDisconnect) return;
  clearTimeout(state.reconnectTimer);
  if (navigator.sendBeacon) {
    navigator.sendBeacon(`/api/mobile/bye?tabId=${encodeURIComponent(tabId)}`);
  }
  if (state.ws) {
    try {
      if (state.ws.readyState === 1) {
        state.ws.send(JSON.stringify({ type: 'bye' }));
      }
      state.ws.close(1000, 'Tab closed');
    } catch {}
    state.ws = null;
  }
}

async function init() {
  const res = await fetch('/api/status');
  const data = await res.json();
  state.hostName = data.hostName || 'PC';

  if (data.authRequired) {
    showPinGate(state.hostName);
    return;
  }

  connectWebSocket();

  if (data.approvalStatus && data.approvalStatus !== 'allowed') {
    showApprovalGate(data.approvalStatus);
    return;
  }

  showMobileApp();
  els.connLabel.textContent = `Connected to ${state.hostName}`;
  state.notes = data.notes || [];
  renderNotes();
  await fetchFiles();
}

async function submitPinAttempt() {
  const res = await fetch('/api/auth/unlock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: state.pinInput }),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    sound.lock();
    els.pinError.textContent = data.error || 'Wrong PIN';
    state.pinInput = '';
    renderPinDots();
    return;
  }
  sound.ding();
  await init();
}

initSiteChrome('transfer');

els.guideOpenBtn.addEventListener('click', () => {
  sound.pop();
  openGuideModal('mobile', { forceShow: true });
});

els.mobileDisconnectBtn.addEventListener('click', disconnectNow);

els.reconnectBtn.addEventListener('click', () => {
  state.manualDisconnect = false;
  sound.pop();
  init();
});

window.addEventListener('pagehide', sendTabCloseBye);
window.addEventListener('beforeunload', sendTabCloseBye);
window.addEventListener('pageshow', (ev) => {
  if (ev.persisted && !state.manualDisconnect) {
    init();
  }
});

els.approvalRetryBtn.addEventListener('click', () => {
  sound.pop();
  init();
});

els.keypad.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-key]');
  if (!btn) return;
  const key = btn.getAttribute('data-key');
  sound.pop();
  els.pinError.textContent = '';

  if (key === 'clear') {
    state.pinInput = '';
  } else if (key === 'back') {
    state.pinInput = state.pinInput.slice(0, -1);
  } else if (state.pinInput.length < 4) {
    state.pinInput += key;
  }
  renderPinDots();

  if (state.pinInput.length === 4) {
    submitPinAttempt();
  }
});

els.pickFilesBtn.addEventListener('click', () => {
  sound.pop();
  els.mobileFileInput.click();
});

els.cameraSnapBtn.addEventListener('click', () => {
  sound.pop();
  els.cameraFileInput.click();
});

els.mobileFileInput.addEventListener('change', () => {
  handleSelectedFiles(els.mobileFileInput.files);
  els.mobileFileInput.value = '';
});

els.cameraFileInput.addEventListener('change', () => {
  handleSelectedFiles(els.cameraFileInput.files);
  els.cameraFileInput.value = '';
});

els.uploadQueue.addEventListener('click', async (e) => {
  const pauseBtn = e.target.closest('[data-pause-upload]');
  if (pauseBtn) {
    const rec = activeUploads.get(pauseBtn.getAttribute('data-pause-upload'));
    if (rec?.controller) {
      rec.status = 'paused';
      rec.label = 'Paused';
      rec.controller.pause();
      sound.lock();
      renderUploadQueue();
    }
    return;
  }
  const resumeBtn = e.target.closest('[data-resume-upload]');
  if (resumeBtn) {
    const rec = activeUploads.get(resumeBtn.getAttribute('data-resume-upload'));
    if (rec) {
      sound.pop();
      runUploadRecord(rec);
    }
    return;
  }
  const cancelBtn = e.target.closest('[data-cancel-upload]');
  if (cancelBtn) {
    const id = cancelBtn.getAttribute('data-cancel-upload');
    const rec = activeUploads.get(id);
    if (rec?.controller) {
      rec.status = 'cancelled';
      await rec.controller.cancel();
      activeUploads.delete(id);
      sound.lock();
      renderUploadQueue();
    }
  }
});

els.outboxListWrap.addEventListener('click', (e) => {
  const prev = e.target.closest('[data-preview-item]');
  if (!prev) return;
  const id = prev.getAttribute('data-preview-item');
  const item = state.outbox.find((x) => x.id === id);
  if (item) openPreviewModal(item);
});

els.refreshFilesBtn.addEventListener('click', async () => {
  sound.pop();
  await fetchFiles();
  showToast('List refreshed');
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
    showToast('Sent to PC!');
  }
}

els.sendNoteBtn.addEventListener('click', submitNote);
els.noteInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    submitNote();
  }
});

els.notesList.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-copy-note]');
  if (!btn) return;
  const id = btn.getAttribute('data-copy-note');
  const note = state.notes.find((n) => n.id === id);
  if (!note) return;
  const ok = await copyTextSafe(note.text);
  sound.pop();
  showToast(ok ? 'Copied!' : 'Tap & hold text to copy');
});

init();
