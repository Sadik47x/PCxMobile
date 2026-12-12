import crypto from 'node:crypto';
import { isLoopbackRequest } from './network.js';

const COOKIE_NAME = 'pcx_auth';
const MAX_ATTEMPTS = 5;
const COOLDOWN_MS = 15_000;

export class PinManager {
  constructor() {
    this.secret = crypto.randomBytes(32);
    this.enabled = false;
    this.code = this.generateRandomCode();
    this.version = 1;
    this.attempts = new Map(); // ip -> { count, lockedUntil }
  }

  generateRandomCode() {
    return String(crypto.randomInt(1000, 10000));
  }

  getState(includeCode = false) {
    return {
      enabled: this.enabled,
      ...(includeCode ? { code: this.code } : {}),
    };
  }

  setPin({ enabled, code }) {
    if (typeof enabled === 'boolean') {
      this.enabled = enabled;
    }
    if (typeof code === 'string' && /^\d{4}$/.test(code)) {
      this.code = code;
    }
    // Bump version so old mobile sessions re-verify when PIN changes or enables.
    this.version += 1;
    this.attempts.clear();
    return this.getState(true);
  }

  regenerate() {
    this.code = this.generateRandomCode();
    this.version += 1;
    this.attempts.clear();
    return this.getState(true);
  }

  parseCookies(req) {
    const raw = req.headers.cookie;
    if (!raw) return {};
    const out = {};
    for (const part of raw.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      out[key] = decodeURIComponent(val);
    }
    return out;
  }

  signToken() {
    const payload = `${this.version}.${crypto.randomBytes(8).toString('hex')}`;
    const mac = crypto
      .createHmac('sha256', this.secret)
      .update(payload)
      .digest('hex');
    return `${payload}.${mac}`;
  }

  verifyToken(token) {
    if (!token || typeof token !== 'string') return false;
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const [verStr, nonce, macHex] = parts;
    if (Number(verStr) !== this.version) return false;
    const payload = `${verStr}.${nonce}`;
    const expectedHex = crypto
      .createHmac('sha256', this.secret)
      .update(payload)
      .digest('hex');
    const a = Buffer.from(macHex, 'utf8');
    const b = Buffer.from(expectedHex, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  isAuthorized(req) {
    if (isLoopbackRequest(req)) return true;
    if (!this.enabled) return true;
    const cookies = this.parseCookies(req);
    return this.verifyToken(cookies[COOKIE_NAME]);
  }

  verifyAttempt(ip, inputCode) {
    const now = Date.now();
    const record = this.attempts.get(ip) || { count: 0, lockedUntil: 0 };
    if (record.lockedUntil > now) {
      const waitSec = Math.ceil((record.lockedUntil - now) / 1000);
      return { ok: false, error: `Too many tries! Wait ${waitSec}s` };
    }

    const clean = String(inputCode || '').trim();
    if (!/^\d{4}$/.test(clean)) {
      return { ok: false, error: 'Enter 4 digits' };
    }

    const a = Buffer.from(clean, 'utf8');
    const b = Buffer.from(this.code, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      this.attempts.delete(ip);
      return {
        ok: true,
        cookieHeader: `${COOKIE_NAME}=${encodeURIComponent(this.signToken())}; Path=/; HttpOnly; SameSite=Lax`,
      };
    }

    record.count += 1;
    if (record.count >= MAX_ATTEMPTS) {
      record.lockedUntil = now + COOLDOWN_MS;
      record.count = 0;
    }
    this.attempts.set(ip, record);
    return { ok: false, error: 'Wrong PIN — check PC screen' };
  }
}
