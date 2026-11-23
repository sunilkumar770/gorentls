// src/lib/network/ssrf.ts
// SSRF Defense Utilities: IP and hostname classification against private, loopback, and cloud metadata ranges

import dns from 'dns';

export function isPrivateIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  if (
    clean === 'localhost' ||
    clean === '127.0.0.1' ||
    clean === '::1' ||
    clean === '::' ||
    clean === '0.0.0.0' ||
    clean === '169.254.169.254' ||
    clean.endsWith('.internal') ||
    clean.endsWith('.local')
  ) {
    return true;
  }

  // IPv4-mapped IPv6 check (e.g. ::ffff:127.0.0.1)
  if (clean.startsWith('::ffff:')) {
    return isPrivateIp(clean.substring(7));
  }

  // IPv6 Unique Local Address (fc00::/7 covering fc00:: and fd00::)
  if (clean.startsWith('fc') || clean.startsWith('fd')) {
    return true;
  }

  // IPv6 Link-Local (fe80::/10)
  if (clean.startsWith('fe80:')) {
    return true;
  }

  // Check private IPv4 ranges
  const ipv4Regex = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
  const match = clean.match(ipv4Regex);
  if (match) {
    const octet1 = parseInt(match[1], 10);
    const octet2 = parseInt(match[2], 10);
    const octet3 = parseInt(match[3], 10);
    const octet4 = parseInt(match[4], 10);
    if (octet1 > 255 || octet2 > 255 || octet3 > 255 || octet4 > 255) return true;
    if (octet1 === 10) return true; // 10.0.0.0/8
    if (octet1 === 172 && octet2 >= 16 && octet2 <= 31) return true; // 172.16.0.0/12
    if (octet1 === 192 && octet2 === 168) return true; // 192.168.0.0/16
    if (octet1 === 169 && octet2 === 254) return true; // 169.254.0.0/16 (includes 169.254.169.254)
    if (octet1 === 127) return true; // 127.0.0.0/8
    if (octet1 === 0) return true; // 0.0.0.0/8
  }
  return false;
}

export function isPrivateIpOrHost(hostname: string): boolean {
  return isPrivateIp(hostname);
}

export async function isPrivateHostOrIp(hostname: string): Promise<boolean> {
  if (isPrivateIp(hostname)) return true;
  try {
    const lookup = await dns.promises.lookup(hostname, { all: true });
    for (const record of lookup) {
      if (isPrivateIp(record.address)) {
        return true;
      }
    }
  } catch {
    // If hostname does not resolve or network error, let caller handle
  }
  return false;
}
