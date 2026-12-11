// Prints a new pair of VAPID keys for web push (issue #10), with nothing to install.
// Usage: npm run vapid-keys
// The public key goes in .env.local as VITE_VAPID_PUBLIC_KEY and in the
// expiry-digest function's secrets; the private key only in those secrets.
import { generateKeyPairSync } from 'node:crypto'

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const { x, y, d } = privateKey.export({ format: 'jwk' })
const point = Buffer.concat([
  Buffer.of(4),
  Buffer.from(x, 'base64url'),
  Buffer.from(y, 'base64url'),
])
console.log(`VAPID_PUBLIC_KEY=${point.toString('base64url')}`)
console.log(`VAPID_PRIVATE_KEY=${d}`)
