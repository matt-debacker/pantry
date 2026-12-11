import { extractRecipe, type ImportedRecipe } from './extract.ts'

/** Why an import failed, for the app to show the right message. */
export type ImportError = 'invalid_url' | 'signed_out' | 'unreachable' | 'blocked' | 'no_recipe'

export type ImportResponse =
  { recipe: ImportedRecipe & { sourceUrl: string } } | { error: ImportError }

export interface Deps {
  /** Fetches without following redirects; the handler checks each hop itself. */
  fetch: (url: string, init: RequestInit) => Promise<Response>
  /** The A and AAAA addresses of a host name; empty or a rejection when it doesn't resolve. */
  resolveHost: (host: string) => Promise<string[]>
  /** Whether the request's Authorization header belongs to a signed-in user. */
  isSignedIn: (authorization: string) => Promise<boolean>
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const STATUS: Record<ImportError, number> = {
  invalid_url: 400,
  signed_out: 401,
  no_recipe: 422,
  unreachable: 502,
  blocked: 502,
}

const MAX_REDIRECTS = 5
const MAX_PAGE_BYTES = 5_000_000
const TIMEOUT_MS = 10_000
// Some sites turn away requests that don't look like a browser.
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'

function reply(body: ImportResponse): Response {
  const status = 'error' in body ? STATUS[body.error] : 200
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

/** Handles POST { url }: fetches the page and returns its recipe, or why it couldn't. */
export async function handleImport(request: Request, deps: Deps): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })

  const authorization = request.headers.get('Authorization')
  const signedIn = authorization ? await deps.isSignedIn(authorization).catch(() => null) : false
  // Auth itself couldn't be reached: not the caller's fault, so not "signed out".
  if (signedIn === null) return reply({ error: 'unreachable' })
  if (!signedIn) return reply({ error: 'signed_out' })

  const body: unknown = await request.json().catch(() => null)
  const text = body && typeof body === 'object' && 'url' in body ? body.url : null
  const url = typeof text === 'string' ? publicWebUrl(text.trim()) : null
  if (!url) return reply({ error: 'invalid_url' })

  const page = await fetchPage(url, deps)
  if ('error' in page) return reply(page)
  let recipe: ImportedRecipe | null
  try {
    recipe = extractRecipe(page.html)
  } catch {
    recipe = null
  }
  return reply(recipe ? { recipe: { ...recipe, sourceUrl: url.href } } : { error: 'no_recipe' })
}

/**
 * The URL when it is an http(s) address on the public web, judging by its
 * text. Addresses on a private network are refused so the function can't be
 * used to reach them; fetchPage also checks what a name resolves to.
 */
export function publicWebUrl(text: string, base?: URL): URL | null {
  let url: URL
  try {
    url = new URL(text, base)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username || url.password) return null
  // "localhost." is the same host as "localhost".
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!host.includes('.') || host.startsWith('[')) return null
  if (/\.(localhost|local|internal|lan|home|arpa)$/.test(host)) return null
  if (/^[\d.]+$/.test(host) && isPrivateAddress(host)) return null
  return url
}

/** Whether an IPv4 or IPv6 address is loopback, private, link-local or otherwise not public. */
export function isPrivateAddress(address: string): boolean {
  const ip = address.toLowerCase()
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip)
  if (v4) {
    const [a, b, c] = [Number(v4[1]), Number(v4[2]), Number(v4[3])]
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113) ||
      a >= 224
    )
  }
  if (!ip.includes(':')) return true
  // Forms that carry an IPv4 address (mapped, NAT64, 6to4) are refused outright.
  return (
    ip === '::' ||
    ip === '::1' ||
    ip.startsWith('::ffff:') ||
    ip.startsWith('64:ff9b:') ||
    ip.startsWith('2002:') ||
    /^f[cd]/.test(ip) ||
    /^fe[89ab]/.test(ip) ||
    ip.startsWith('ff')
  )
}

/** Whether a URL's host resolves only to public addresses (an IP literal is already checked). */
async function resolvesPublicly(url: URL, deps: Deps): Promise<boolean> {
  const host = url.hostname.replace(/\.$/, '')
  if (/^[\d.]+$/.test(host)) return true
  const addresses = await deps.resolveHost(host).catch(() => [])
  return addresses.length > 0 && !addresses.some(isPrivateAddress)
}

async function fetchPage(
  start: URL,
  deps: Deps,
): Promise<{ html: string } | { error: ImportError }> {
  let url = start
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    // Checked at every hop, since a redirect can point anywhere. The fetch
    // resolves the name again, so a fast DNS change could still slip through.
    if (!(await resolvesPublicly(url, deps))) return { error: 'unreachable' }
    let response: Response
    try {
      response = await deps.fetch(url.href, {
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
      })
    } catch {
      return { error: 'unreachable' }
    }
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {})
      const location = response.headers.get('Location')
      const next = location ? publicWebUrl(location, url) : null
      if (!next) return { error: 'unreachable' }
      url = next
      continue
    }
    if ([401, 403, 429].includes(response.status)) return { error: 'blocked' }
    if (!response.ok) return { error: 'unreachable' }
    const type = response.headers.get('Content-Type') ?? ''
    if (type && !/html|xml/i.test(type)) return { error: 'no_recipe' }
    try {
      return { html: await readCapped(response) }
    } catch {
      return { error: 'unreachable' }
    }
  }
  return { error: 'unreachable' }
}

/** The response body as text, cut off after MAX_PAGE_BYTES. */
async function readCapped(response: Response): Promise<string> {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let html = ''
  let bytes = 0
  while (bytes < MAX_PAGE_BYTES) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    html += decoder.decode(value, { stream: true })
  }
  await reader.cancel().catch(() => {})
  return html + decoder.decode()
}
