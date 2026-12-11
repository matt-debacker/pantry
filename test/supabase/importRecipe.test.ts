// @vitest-environment node
import {
  handleImport,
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

function deps(responses: Record<string, () => Response>, signedIn = true) {
  const fetched: string[] = []
  const result: Deps = {
    isSignedIn: async () => signedIn,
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
  ])('refuses %s', (url) => {
    expect(publicWebUrl(url)).toBeNull()
  })
})
