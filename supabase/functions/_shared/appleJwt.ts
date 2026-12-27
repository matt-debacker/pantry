// The signed tokens Apple's services ask for, made with a `.p8` key from the Apple Developer account.

export interface AppleKey {
  /** The contents of the `.p8` key file. */
  keyPem: string
  keyId: string
}

/** A key as pasted into a secret, where line breaks may have become `\n`. */
export const keyPemFromSecret = (secret: string) => secret.replace(/\\n/g, '\n').trim()

const encoder = new TextEncoder()

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

const jsonPart = (value: unknown) => toBase64Url(encoder.encode(JSON.stringify(value)))

async function importKey(keyPem: string): Promise<CryptoKey> {
  const base64 = keyPem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '')
  const der = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
  return crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
    'sign',
  ])
}

/** Signs `claims` with the key (ES256). */
export async function signAppleJwt(
  { keyPem, keyId }: AppleKey,
  claims: Record<string, string | number>,
): Promise<string> {
  const unsigned = `${jsonPart({ alg: 'ES256', kid: keyId })}.${jsonPart(claims)}`
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    await importKey(keyPem),
    encoder.encode(unsigned),
  )
  return `${unsigned}.${toBase64Url(new Uint8Array(signature))}`
}
