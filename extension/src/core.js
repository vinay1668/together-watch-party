export const VERSION = 1;
export const MAX_FILE = 240 * 1024;
export const EMOJIS = ['❤️','😂','😭','🔥','😮','👏','🥹','🍿'];
export const SOUNDS = ['bruh', 'bonk', 'crickets', 'sad', 'airhorn', 'wow'];
export const GIFS = ['love','laugh','wow','dance','cry','popcorn'];
export const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
// Signaling relays may parse and reserialize JSON with a different key order.
// Sign a deterministic representation rather than insertion-order JSON.
export function signalJSON(body) {
  return JSON.stringify(Object.fromEntries(Object.keys(body).sort().map(key=>[key,body[key]])));
}
export function normalizedCode(code) {
  const result = String(code).toUpperCase().replace(/[\s-]/g, '').replace(/^TG/, '');
  if (!/^[A-F0-9]{32}$/.test(result)) throw new Error('Paste the full Together room code.');
  return result;
}
export function newCode() {
  const value = Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `TG-${value.match(/.{8}/g).join('-')}`;
}
export function contentIdentity(url) {
  try {
    const u = new URL(url);
    if (/(^|\.)youtube\.com$/.test(u.hostname)) {
      return `youtube:${u.searchParams.get('v') || u.pathname.split('/').filter(Boolean).pop() || ''}`;
    }
    if (/(^|\.)netflix\.com$/.test(u.hostname)) return `netflix:${u.pathname.match(/\/watch\/(\d+)/)?.[1] || u.pathname}`;
    return `${u.hostname.replace(/^www\./,'')}:${u.pathname.replace(/\/$/,'')}`;
  } catch { return ''; }
}
export function safeWatchURL(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && /(^|\.)(youtube\.com|netflix\.com|hotstar\.com|jiohotstar\.com)$/.test(u.hostname) ? u.href : null;
  } catch { return null; }
}
export function gifURL(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && /\.(gif|webp)(?:$)/i.test(u.pathname) ? u.href : null;
  } catch { return null; }
}
export function validMediaData(value, kind) {
  return typeof value === 'string' && value.length <= MAX_FILE * 1.4 + 100 &&
    (kind === 'gif' ? /^data:image\/(gif|webp);base64,[a-zA-Z0-9+/=]+$/ : /^data:audio\/(mpeg|mp3|wav|x-wav|ogg|webm);base64,[a-zA-Z0-9+/=]+$/).test(value);
}
export function validState(s) {
  return !!s && typeof s.paused === 'boolean' && Number.isFinite(s.position) && s.position >= 0 && s.position < 1e10 &&
    Number.isFinite(s.rate) && s.rate >= .25 && s.rate <= 4 && typeof s.content === 'string' && s.content.length < 2000 &&
    Number.isFinite(s.at) && typeof s.live === 'boolean';
}
export function projectedPosition(s, now) {
  return Math.max(0, s.position + (s.paused ? 0 : clamp((now - s.at) / 1000, 0, 10) * s.rate));
}
export function correction(local, target, now) {
  if (local.content !== target.content) return { kind: 'mismatch' };
  if (local.live || target.live) return { kind: 'live' };
  const position = projectedPosition(target, now);
  const drift = position - projectedPosition(local, now);
  if (Math.abs(drift) > .7 || local.paused !== target.paused || Math.abs(local.rate - target.rate) > .01) {
    return { kind: 'apply', position, paused: target.paused, rate: target.rate, drift };
  }
  return { kind: 'steady', drift };
}
export function validateMessage(m) {
  if (!m || typeof m !== 'object' || m.v !== VERSION || typeof m.type !== 'string') return false;
  switch (m.type) {
    case 'hello': return /^[a-f0-9]{64}$/.test(m.nonce) && typeof m.name === 'string' && m.name.length <= 40;
    case 'proof': return /^[a-f0-9]{64}$/.test(m.proof);
    case 'ready': return true;
    case 'invite-denied': return true;
    case 'invite-grant': return typeof m.secret==='string' && /^TG-(?:[A-Fa-f0-9]{8}-){3}[A-Fa-f0-9]{8}$/.test(m.secret) && /^[A-F0-9]{4} [A-F0-9]{4}$/.test(m.check);
    case 'ping': return Number.isFinite(m.t);
    case 'pong': return Number.isFinite(m.t) && Number.isFinite(m.remote);
    case 'chat': return typeof m.text === 'string' && m.text.trim().length > 0 && m.text.length <= 2000;
    case 'emoji': return EMOJIS.includes(m.value);
    case 'sound': return SOUNDS.includes(m.value);
    case 'gif': return GIFS.includes(m.value) || !!gifURL(m.value) || validMediaData(m.value, 'gif');
    case 'clip': return validMediaData(m.value, 'audio') && typeof m.name === 'string' && m.name.length <= 60;
    case 'profile': return typeof m.name === 'string' && m.name.length <= 40;
    case 'media': return typeof m.mic === 'boolean' && typeof m.camera === 'boolean';
    case 'sync': return typeof m.enabled === 'boolean';
    case 'buffer': return typeof m.waiting === 'boolean' && typeof m.content === 'string' && m.content.length < 2000;
    case 'intent': return validState(m.state) && ['play','pause','seek','rate','navigate'].includes(m.action) && (m.action!=='navigate'||(!!safeWatchURL(m.state.url)&&contentIdentity(m.state.url)===m.state.content));
    case 'state': return validState(m.state) && Number.isSafeInteger(m.seq) && m.seq >= 0;
    default: return false;
  }
}
