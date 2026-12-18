import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { config } from '../config.js';

// QR payload format: AEU1.<code>.<signature>
// The signature is an HMAC of the attendee code, so codes cannot be guessed or forged.
const PREFIX = 'AEU1';

function sign(code) {
  return crypto.createHmac('sha256', config.qrSecret).update(`${PREFIX}.${code}`).digest('base64url').slice(0, 22);
}

export function qrPayload(code) {
  return `${PREFIX}.${code}.${sign(code)}`;
}

export function parseQrPayload(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  const parts = text.split('.');
  if (parts.length !== 3 || parts[0] !== PREFIX) return null;
  const [, code, sig] = parts;
  const expected = sign(code);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return code;
}

export function qrPng(code, size = 600) {
  return QRCode.toBuffer(qrPayload(code), { errorCorrectionLevel: 'M', margin: 2, width: size, type: 'png' });
}

export function qrDataUrl(code, size = 300) {
  return QRCode.toDataURL(qrPayload(code), { errorCorrectionLevel: 'M', margin: 2, width: size });
}
