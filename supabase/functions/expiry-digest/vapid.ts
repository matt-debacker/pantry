/**
 * VAPID keys are stored as the two base64url strings `npm run vapid-keys` prints
 * (the same form as `web-push generate-vapid-keys`): the 65-byte uncompressed
 * public key and the 32-byte private key. Web Crypto wants them as JWKs.
 */

function fromBase64Url(text: string): Uint8Array {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
}

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export function vapidJwks(
  publicKey: string,
  privateKey: string,
): { publicKey: JsonWebKey; privateKey: JsonWebKey } {
  const point = fromBase64Url(publicKey.trim())
  const secret = fromBase64Url(privateKey.trim())
  if (point.length !== 65 || point[0] !== 4 || secret.length !== 32) {
    throw new Error('VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY is not a P-256 key')
  }
  const publicJwk: JsonWebKey = {
    kty: 'EC',
    crv: 'P-256',
    x: toBase64Url(point.slice(1, 33)),
    y: toBase64Url(point.slice(33)),
    ext: true,
  }
  return { publicKey: publicJwk, privateKey: { ...publicJwk, d: toBase64Url(secret) } }
}
