import os from 'node:os';

const VIRTUAL_KEYWORDS = [
  'vethernet',
  'hyper-v',
  'wsl',
  'vmware',
  'virtualbox',
  'vbox',
  'docker',
  'tailscale',
  'zerotier',
  'wireguard',
  'hamachi',
  'radmin',
  'loopback',
  'bluetooth',
  'npcap',
  'pseudo',
  'vpn',
  'tunnel',
  'teredo',
  'isatap',
];

const WIFI_KEYWORDS = ['wi-fi', 'wifi', 'wlan', 'wireless', 'local area connection*'];

function scoreInterface(name, address) {
  const lower = name.toLowerCase();
  let score = 0;

  // Virtual adapters should sit at the bottom unless nothing else exists.
  if (VIRTUAL_KEYWORDS.some((kw) => lower.includes(kw))) {
    score -= 100;
  }

  // Prefer Wi-Fi & Hotspot adapters.
  if (WIFI_KEYWORDS.some((kw) => lower.includes(kw))) {
    score += 50;
  } else if (lower.includes('ethernet') || lower.includes('lan')) {
    score += 25;
  }

  // Private subnet priority (192.168.* is standard for home Wi-Fi & hotspots).
  if (address.startsWith('192.168.137.')) {
    score += 45; // Windows Mobile Hotspot
  } else if (address.startsWith('192.168.43.') || address.startsWith('172.20.10.')) {
    score += 45; // Phone Hotspot
  } else if (address.startsWith('192.168.')) {
    score += 35;
  } else if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) {
    score += 20;
  } else if (address.startsWith('10.')) {
    score += 15;
  }

  return score;
}

function classifyBadge(name, address) {
  const lower = name.toLowerCase();
  if (
    lower.includes('local area connection*') ||
    address.startsWith('192.168.137.') ||
    address.startsWith('192.168.43.') ||
    address.startsWith('172.20.10.')
  ) {
    return 'Hotspot';
  }
  if (WIFI_KEYWORDS.some((kw) => lower.includes(kw))) {
    return 'Wi-Fi';
  }
  if (VIRTUAL_KEYWORDS.some((kw) => lower.includes(kw))) {
    return 'Virtual';
  }
  if (lower.includes('ethernet')) {
    return 'Ethernet';
  }
  return 'LAN';
}

export function getLocalInterfaces() {
  const nets = os.networkInterfaces();
  const list = [];

  for (const [name, entries] of Object.entries(nets)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family !== 'IPv4' || info.internal) continue;
      if (info.address.startsWith('169.254.')) continue; // Unassigned link-local

      list.push({
        name,
        address: info.address,
        badge: classifyBadge(name, info.address),
        score: scoreInterface(name, info.address),
      });
    }
  }

  list.sort((a, b) => b.score - a.score);
  return list;
}

export function isLoopbackAddress(rawAddr) {
  if (!rawAddr) return false;
  return (
    rawAddr === '127.0.0.1' ||
    rawAddr === '::1' ||
    rawAddr === '::ffff:127.0.0.1'
  );
}

export function isLoopbackRequest(req) {
  return isLoopbackAddress(req.socket?.remoteAddress);
}

export function getDeviceHint(userAgent = '') {
  const ua = userAgent.toLowerCase();
  if (ua.includes('iphone')) return 'iPhone';
  if (ua.includes('ipad')) return 'iPad';
  if (ua.includes('android')) return 'Android Phone';
  if (ua.includes('windows')) return 'Windows Browser';
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'Mac Browser';
  if (ua.includes('linux')) return 'Linux Browser';
  return 'Mobile Device';
}
