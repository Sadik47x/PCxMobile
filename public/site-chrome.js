import { sound } from '/static/sound.js';
import {
  applyTheme,
  attachFooterHandlers,
  getSavedTheme,
  renderThemeDots,
  showToast,
} from '/static/ui-helpers.js';

export function initSiteChrome(activePage) {
  applyTheme(getSavedTheme());

  const navHost = document.getElementById('shared-navbar');
  if (navHost) {
    navHost.className = 'card site-navbar';
    navHost.innerHTML = `
      <a class="nav-brand" href="/">
        <svg width="52" height="38" viewBox="0 0 92 64" fill="none" aria-hidden="true">
          <rect x="4" y="10" width="40" height="32" rx="9" fill="#FFE79A" stroke="#3C2E28" stroke-width="2.8"/>
          <rect x="10" y="16" width="28" height="17" rx="5" fill="#FFFFFF" stroke="#3C2E28" stroke-width="2.2"/>
          <circle cx="19" cy="24" r="1.8" fill="#3C2E28"/>
          <circle cx="29" cy="24" r="1.8" fill="#3C2E28"/>
          <path d="M21 27.5c1.5 1.8 4.5 1.8 6 0" stroke="#3C2E28" stroke-width="2" stroke-linecap="round"/>
          <path d="M18 42v6M30 42v6M13 48h22" stroke="#3C2E28" stroke-width="2.8" stroke-linecap="round"/>
          <path d="M46 26c4-5 10-5 14 0" stroke="#3C2E28" stroke-width="2.4" stroke-dasharray="3.5 3.5" stroke-linecap="round"/>
          <circle cx="53" cy="22.5" r="3" fill="#C8F4DF" stroke="#3C2E28" stroke-width="2"/>
          <rect x="61" y="12" width="26" height="40" rx="9" fill="#FFD6E4" stroke="#3C2E28" stroke-width="2.8"/>
          <rect x="66" y="18" width="16" height="24" rx="4.5" fill="#FFFFFF" stroke="#3C2E28" stroke-width="2"/>
          <circle cx="71" cy="28" r="1.6" fill="#3C2E28"/>
          <circle cx="77" cy="28" r="1.6" fill="#3C2E28"/>
          <path d="M72.5 31.5c1 1.4 2.5 1.4 3.5 0" stroke="#3C2E28" stroke-width="1.8" stroke-linecap="round"/>
          <circle cx="74" cy="46.5" r="1.6" fill="#3C2E28"/>
        </svg>
        <div>
          <div class="font-display" style="font-size:1.3rem; font-weight:700; line-height:1.05;">PC×Mobile</div>
          <div style="font-size:0.74rem; color:var(--ink-soft); font-weight:800;">Offline Wi-Fi File Bridge</div>
        </div>
      </a>

      <nav class="nav-links" aria-label="Main navigation">
        <a class="nav-pill ${activePage === 'home' ? 'active' : ''}" href="/">Home</a>
        <a class="nav-pill ${activePage === 'transfer' ? 'active' : ''}" href="/transfer">Transfer Studio</a>
        <a class="nav-pill ${activePage === 'guide' ? 'active' : ''}" href="/guide">Guide &amp; FAQ</a>
      </nav>

      <div class="nav-tools">
        <div id="chrome-theme-dots" class="theme-dots" title="Switch pastel or night theme"></div>
        <button id="chrome-sound-btn" class="btn btn-sm" type="button">
          <span id="chrome-sound-label">Sound On</span>
        </button>
      </div>
    `;

    const dotsEl = navHost.querySelector('#chrome-theme-dots');
    renderThemeDots(dotsEl, (t) => {
      sound.pop();
      showToast(`Theme: ${t.name}`);
    });

    const soundBtn = navHost.querySelector('#chrome-sound-btn');
    const soundLabel = navHost.querySelector('#chrome-sound-label');
    const syncSoundBtn = () => {
      soundLabel.textContent = sound.enabled ? 'Sound On' : 'Muted';
      soundBtn.classList.toggle('btn-butter', sound.enabled);
    };
    syncSoundBtn();
    soundBtn.addEventListener('click', () => {
      sound.toggle();
      syncSoundBtn();
    });
  }

  const footerHost = document.getElementById('site-footer');
  if (footerHost) {
    footerHost.className = 'site-footer';
    footerHost.innerHTML = `
      <div class="footer-top">
        <div style="display:flex; align-items:center; flex-wrap:wrap; gap:10px;">
          <strong class="font-display" style="font-size:1.08rem;">PC×Mobile</strong>
          <span style="font-size:0.84rem; color:var(--ink-soft); font-weight:700;">
            Free, Private &amp; Zero-Internet Local File Bridge
          </span>
        </div>
        <div class="footer-links">
          <a class="footer-link-btn" href="/" style="text-decoration:none; color:var(--ink);">Home</a>
          <a class="footer-link-btn" href="/transfer" style="text-decoration:none; color:var(--ink);">Transfer Studio</a>
          <a class="footer-link-btn" href="/guide" style="text-decoration:none; color:var(--ink);">Guide &amp; FAQ</a>
          <button class="footer-link-btn" data-open-legal="about" type="button">About</button>
          <button class="footer-link-btn" data-open-legal="privacy" type="button">Privacy Policy</button>
          <button class="footer-link-btn" data-open-legal="terms" type="button">Terms &amp; Conditions</button>
        </div>
      </div>
      <div class="footer-bottom">
        <span>Zero Cloud · Zero Tracking · Works Over Local Wi-Fi &amp; Mobile Hotspot</span>
        <span class="made-with-love">Made with ❤️ by Sadik</span>
      </div>
    `;
    attachFooterHandlers(footerHost);
  }
}
