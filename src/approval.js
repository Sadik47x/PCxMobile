import crypto from 'node:crypto';
import { getDeviceHint, isLoopbackRequest } from './network.js';

const DEVICE_COOKIE = 'pcx_dev';

export class DeviceApprovalManager {
  constructor() {
    this.secret = crypto.randomBytes(32);
    this.required = true;
    this.devices = new Map(); // id -> { id, deviceName, ip, status: 'pending'|'allowed'|'blocked', requestedAt }
  }

  setRequired(enabled) {
    this.required = Boolean(enabled);
    return this.required;
  }

  parseCookie(req) {
    const raw = req.headers.cookie;
    if (!raw) return null;
    for (const part of raw.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      if (part.slice(0, idx).trim() === DEVICE_COOKIE) {
        return decodeURIComponent(part.slice(idx + 1).trim());
      }
    }
    return null;
  }

  signDeviceId(id) {
    const mac = crypto.createHmac('sha256', this.secret).update(id).digest('hex').slice(0, 16);
    return `${id}.${mac}`;
  }

  verifyDeviceCookie(val) {
    if (!val || typeof val !== 'string') return null;
    const parts = val.split('.');
    if (parts.length !== 2) return null;
    const [id, mac] = parts;
    const expected = crypto.createHmac('sha256', this.secret).update(id).digest('hex').slice(0, 16);
    const a = Buffer.from(mac, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return id;
  }

  ensureDevice(req, res = null) {
    if (isLoopbackRequest(req)) {
      return { id: 'host', status: 'allowed', isNew: false };
    }

    let id = this.verifyDeviceCookie(this.parseCookie(req));
    let createdCookie = null;
    if (!id) {
      id = crypto.randomBytes(6).toString('hex');
      createdCookie = `${DEVICE_COOKIE}=${encodeURIComponent(this.signDeviceId(id))}; Path=/; HttpOnly; SameSite=Lax`;
      if (res && !res.headersSent) {
        res.append('Set-Cookie', createdCookie);
      }
    }

    const ip = (req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '');
    const deviceName = getDeviceHint(req.headers['user-agent']);

    let rec = this.devices.get(id);
    let isNew = false;
    if (!rec) {
      rec = {
        id,
        deviceName,
        ip,
        status: this.required ? 'pending' : 'allowed',
        requestedAt: Date.now(),
      };
      this.devices.set(id, rec);
      isNew = true;
    } else {
      rec.ip = ip;
      rec.deviceName = deviceName;
    }

    return { ...rec, isNew, cookieHeader: createdCookie };
  }

  getStatus(req, res = null) {
    if (isLoopbackRequest(req)) return 'allowed';
    const dev = this.ensureDevice(req, res);
    if (!this.required && dev.status === 'pending') {
      const rec = this.devices.get(dev.id);
      if (rec) rec.status = 'allowed';
      return 'allowed';
    }
    return dev.status;
  }

  setDecision(id, status) {
    const rec = this.devices.get(id);
    if (!rec) return null;
    rec.status = status;
    return rec;
  }

  removeDevice(id) {
    return this.devices.delete(id);
  }

  listAll() {
    return Array.from(this.devices.values()).sort((a, b) => b.requestedAt - a.requestedAt);
  }
}
