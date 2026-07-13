/**
 * hmacLink.js — HMAC utilities for staff magic link integrity protection.
 *
 * Staff links use the format: <staff_token>.<hmac_signature>
 * where hmac_signature = HMAC-SHA256(staff_token, secret) as full hex digest (64 chars).
 *
 * The secret is read from VITE_STAFF_LINK_HMAC_SECRET env var.
 * Never hardcode the secret — always read from environment.
 *
 * Uses crypto-js instead of Web Crypto API (crypto.subtle) so that HMAC
 * generation works in insecure contexts (plain HTTP).
 */

import HmacSHA256 from 'crypto-js/hmac-sha256';
import Hex from 'crypto-js/enc-hex';

const HMAC_SECRET = import.meta.env.VITE_STAFF_LINK_HMAC_SECRET || '';

/**
 * Compute HMAC-SHA256 of a message using the configured secret.
 * Returns the full hex digest (64 chars).
 *
 * @param {string} message — the staff token to sign
 * @returns {string} — hex HMAC signature
 */
function computeHmac(message) {
  return HmacSHA256(message, HMAC_SECRET).toString(Hex);
}

/**
 * Sign a staff token — produces the format: token.signature
 *
 * @param {string} staffToken — the raw invite_token from the database
 * @returns {string} — signed token in format "token.hmac"
 */
export function signStaffToken(staffToken) {
  const hmac = computeHmac(staffToken);
  return `${staffToken}.${hmac}`;
}

/**
 * Parse and verify a signed staff token.
 *
 * Uses constant-time comparison to prevent timing attacks:
 * compares all bytes regardless of match position.
 *
 * @param {string} signedToken — "token.hmac" from URL
 * @returns {{ valid: boolean, token: string|null }}
 */
export function verifyStaffToken(signedToken) {
  if (!signedToken || !HMAC_SECRET) {
    return { valid: false, token: null };
  }

  // Find the LAST period — the token itself could contain periods
  const lastDot = signedToken.lastIndexOf('.');
  if (lastDot === -1 || lastDot === 0 || lastDot === signedToken.length - 1) {
    return { valid: false, token: null };
  }

  const token = signedToken.substring(0, lastDot);
  const providedSig = signedToken.substring(lastDot + 1);

  if (!token || !providedSig) {
    return { valid: false, token: null };
  }

  // Compute expected HMAC
  const expectedSig = computeHmac(token);

  // Constant-time comparison — compare all bytes regardless of match
  if (providedSig.length !== expectedSig.length) {
    return { valid: false, token: null };
  }

  let mismatch = 0;
  for (let i = 0; i < expectedSig.length; i++) {
    mismatch |= providedSig.charCodeAt(i) ^ expectedSig.charCodeAt(i);
  }

  if (mismatch !== 0) {
    return { valid: false, token: null };
  }

  return { valid: true, token };
}
