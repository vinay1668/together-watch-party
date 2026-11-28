import { normalizedCode } from './core.js';
const encoder = new TextEncoder();
export function randomHex(bytes = 32) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), x => x.toString(16).padStart(2, '0')).join('');
}
export async function roomAddress(code) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`together-address-v1:${normalizedCode(code)}`));
  return `tg-${hex(digest).slice(0,40)}`;
}
function hex(buffer) { return Array.from(new Uint8Array(buffer), x => x.toString(16).padStart(2, '0')).join(''); }
export async function proof(code, senderNonce, receiverNonce, fingerprints) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(normalizedCode(code)), { name:'HMAC', hash:'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(`together-v1:${senderNonce}:${receiverNonce}:${fingerprints}`)));
}
export function sameProof(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
