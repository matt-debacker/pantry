// @vitest-environment node
import {
  handleImport,
  isPrivateAddress,
  publicWebUrl,
  type Deps,
} from '../../supabase/functions/import-recipe/handler'

const recipePage = `<script type="application/ld+json">${JSON.stringify({
  '@type': 'Recipe',
  name: 'Toast',
  recipeIngredient: ['1 slice bread'],
  recipeInstructions: ['Toast it.'],
})}</script>`

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } })

/** Every host resolves to a public address unless listed here. */
const DNS: Record<string, string[]> = {
  'rebind.example': ['93.184.216.34', '10.0.0.5'],
  'nip.example': ['127.0.0.1'],
  'v6.example': ['fd00::1'],
  'nowhere.example': [],
}

function deps(responses: Record<string, () => Response>, signedIn = true) {
  const fetched: string[] = []
  const result: Deps = {
    isSignedIn: async () => signedIn,
    resolveHost: async (host) => DNS[host] ?? ['93.184.216.34'],
    fetch: async (url) => {
      fetched.push(url)
      const respond = responses[url]
      if (!respond) throw new TypeError('network error')
      return respond()
    },
  }
  return { deps: result, fetched }
}

const post = (body: unknown, authorization: string | null = 'Bearer token') =>
  new Request('https://fn.example/import-recipe', {
    method: 'POST',
    headers: authorization ? { Authorization: authorization } : {},
    body: JSON.stringify(body),
  })

async function call(body: unknown, d: Deps, authorization?: string | null) {
  const response = await handleImport(post(body, authorization), d)
  return { status: response.status, json: await response.json() }
}

describe('handleImport', () => {
  it('returns the recipe and the link it came from', async () => {
    const { deps: d } = deps({ 'https://food.example/toast': () => html(recipePage) })
    expect(await call({ url: ' https://food.example/toast ' }, d)).toEqual({
      status: 200,
      json: {
        recipe: {
          title: 'Toast',
          ingredients: ['1 slice bread'],
          steps: ['Toast it.'],
          sourceUrl: 'https://food.example/toast',
        },
      },
    })
  })

  it('answers a CORS preflight', async () => {
    const { deps: d } = deps({})
    const response = await handleImport(
      new Request('https://fn.example/import-recipe', { method: 'OPTIONS' }),
      d,
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
  })

  it('refuses callers who are not signed in, without fetching', async () => {
    const { deps: d, fetched } = deps({}, false)
    expect(await call({ url: 'https://food.example/toast' }, d)).toEqual({
      status: 401,
      json: { error: 'signed_out' },
    })
    expect((await call({ url: 'https://food.example/toast' }, d, null)).status).toBe(401)
    expect(fetched).toEqual([])
  })

  it.each([{}, { url: 42 }, { url: 'not a link' }, { url: 'ftp://food.example/x' }])(
    'refuses a bad link %j',
    async (body) => {
      const { deps: d } = deps({})
      expect(await call(body, d)).toEqual({ status: 400, json: { error: 'invalid_url' } })
    },
  )

  it('says when the page has no recipe data', async () => {
    const { deps: d } = deps({ 'https://food.example/blog': () => html('<p>Just a story</p>') })
    expect(await call({ url: 'https://food.example/blog' }, d)).toEqual({
      status: 422,
      json: { error: 'no_recipe' },
    })
  })

  it('treats a non-HTML page as having no recipe', async () => {
    const pdf = () => new Response('%PDF', { headers: { 'Content-Type': 'application/pdf' } })
    const { deps: d } = deps({ 'https://food.example/a.pdf': pdf })
    expect((await call({ url: 'https://food.example/a.pdf' }, d)).json).toEqual({
      error: 'no_recipe',
    })
  })

  it.each([401, 403, 429])('reports a %i as the site blocking the request', async (status) => {
    const { deps: d } = deps({ 'https://food.example/x': () => html('', status) })
    expect((await call({ url: 'https://food.example/x' }, d)).json).toEqual({ error: 'blocked' })
  })

  it('reports a missing page or network failure as unreachable', async () => {
    const { deps: d } = deps({ 'https://food.example/gone': () => html('', 404) })
    expect((await call({ url: 'https://food.example/gone' }, d)).json).toEqual({
      error: 'unreachable',
    })
    expect((await call({ url: 'https://down.example/' }, d)).json).toEqual({ error: 'unreachable' })
  })

  it('follows redirects, keeping the pasted link as the source', async () => {
    const redirect = (to: string) => () =>
      new Response(null, { status: 301, headers: { Location: to } })
    const { deps: d, fetched } = deps({
      'http://food.example/toast': redirect('https://food.example/toast'),
      'https://food.example/toast': redirect('/recipes/toast'),
      'https://food.example/recipes/toast': () => html(recipePage),
    })
    const { json } = await call({ url: 'http://food.example/toast' }, d)
    expect(json.recipe.sourceUrl).toBe('http://food.example/toast')
    expect(fetched).toHaveLength(3)
  })

  it('stops at a redirect to a private address or a redirect loop', async () => {
    const { deps: d, fetched } = deps({
      'https://food.example/a': () =>
        new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/admin' } }),
      'https://food.example/loop': () =>
        new Response(null, { status: 302, headers: { Location: '/loop' } }),
    })
    expect((await call({ url: 'https://food.example/a' }, d)).json).toEqual({
      error: 'unreachable',
    })
    expect(fetched).toEqual(['https://food.example/a'])
    expect((await call({ url: 'https://food.example/loop' }, d)).json).toEqual({
      error: 'unreachable',
    })
  })
  it.each(['rebind.example', 'nip.example', 'v6.example', 'nowhere.example'])(
    'refuses a host, %s, that resolves to a private address or nothing, without fetching',
    async (host) => {
      const { deps: d, fetched } = deps({ [`https://${host}/`]: () => html(recipePage) })
      expect((await call({ url: `https://${host}/` }, d)).json).toEqual({ error: 'unreachable' })
      expect(fetched).toEqual([])
    },
  )

  it('checks what a redirect target resolves to', async () => {
    const { deps: d, fetched } = deps({
      'https://food.example/a': () =>
        new Response(null, { status: 302, headers: { Location: 'https://nip.example/' } }),
    })
    expect((await call({ url: 'https://food.example/a' }, d)).json).toEqual({
      error: 'unreachable',
    })
    expect(fetched).toEqual(['https://food.example/a'])
  })

  it('reports a redirect without a Location as unreachable', async () => {
    const { deps: d } = deps({
      'https://food.example/a': () => new Response(null, { status: 302 }),
    })
    expect((await call({ url: 'https://food.example/a' }, d)).json).toEqual({
      error: 'unreachable',
    })
  })

  it('reports a sign-in check that fails as unreachable, not signed out', async () => {
    const { deps: d, fetched } = deps({})
    d.isSignedIn = async () => {
      throw new TypeError('auth down')
    }
    expect(await call({ url: 'https://food.example/x' }, d)).toEqual({
      status: 502,
      json: { error: 'unreachable' },
    })
    expect(fetched).toEqual([])
  })

  it('reads at most 5 MB of a page', async () => {
    const chunk = new TextEncoder().encode('x'.repeat(1_000_000))
    let sent = 0
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent++
        controller.enqueue(chunk)
      },
    })
    const { deps: d } = deps({
      'https://food.example/big': () =>
        new Response(endless, { headers: { 'Content-Type': 'text/html' } }),
    })
    expect((await call({ url: 'https://food.example/big' }, d)).json).toEqual({
      error: 'no_recipe',
    })
    expect(sent).toBeLessThan(10)
  })
})

describe('isPrivateAddress', () => {
  it.each([
    '10.1.2.3',
    '192.0.2.1',
    '198.18.0.1',
    '198.51.100.7',
    '203.0.113.9',
    '::1',
    '::',
    'fd12::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '64:ff9b::a00:1',
    '2002:a00:1::1',
    'ff02::1',
    'junk',
  ])('treats %s as private', (ip) => {
    expect(isPrivateAddress(ip)).toBe(true)
  })

  it.each(['93.184.216.34', '2606:2800:220:1::1'])('treats %s as public', (ip) => {
    expect(isPrivateAddress(ip)).toBe(false)
  })
})

describe('publicWebUrl', () => {
  it.each([
    'https://www.allrecipes.com/recipe/1/',
    'http://food.example/a?b=c#d',
    'https://8.8.8.8/',
  ])('accepts %s', (url) => {
    expect(publicWebUrl(url)).not.toBeNull()
  })

  it.each([
    'javascript:alert(1)',
    'file:///etc/passwd',
    'http://localhost:3000/',
    'http://intranet/',
    'http://printer.local/',
    'http://metadata.google.internal/',
    'http://user:pass@food.example/',
    'http://10.0.0.1/',
    'http://127.0.0.1/',
    'http://169.254.169.254/latest/meta-data',
    'http://172.20.1.1/',
    'http://192.168.1.10/',
    'http://100.64.0.1/',
    'http://0.0.0.0/',
    'http://[::1]/',
    'http://localhost./',
    'http://127.0.0.1./',
    'http://metadata.google.internal./',
  ])('refuses %s', (url) => {
    expect(publicWebUrl(url)).toBeNull()
  })
})
