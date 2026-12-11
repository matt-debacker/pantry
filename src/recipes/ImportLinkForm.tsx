import { useRef, useState, type FormEvent } from 'react'
import { sameLinkKey, type ImportFailure, type ImportResult } from './importClient'
import type { Recipe, RecipeInput } from './types'

const FAILURE_MESSAGES: Record<ImportFailure, string> = {
  invalid_url: "That doesn't look like a web link. Paste the full address, starting with https://.",
  no_recipe:
    "That page has no recipe data the app can read. Try the recipe's own page, or add it by hand.",
  blocked: "That site didn't let the app read the page. You can add the recipe by hand.",
  unreachable: "Couldn't load that page. Check the link and try again.",
  signed_out: 'Sign in again to import recipes.',
  failed: "Couldn't import right now. Check your connection and try again.",
}

interface Props {
  recipes: Recipe[]
  /** Leave out when importing isn't available, such as in the browser-only app. */
  importRecipe?: (url: string) => Promise<ImportResult>
  onImported: (recipe: RecipeInput & { sourceUrl: string }) => void
  onOpen: (id: string) => void
  onAddByHand: () => void
  onCancel: () => void
}

/** Paste a recipe link; the page's recipe opens in the recipe form to check before saving. */
export function ImportLinkForm(props: Props) {
  const { recipes, importRecipe } = props
  const [url, setUrl] = useState('')
  const [failure, setFailure] = useState<ImportFailure | null>(null)
  const [busy, setBusy] = useState(false)
  // The recipe already saved from this link, once the person chose to import a copy anyway.
  const [copyOf, setCopyOf] = useState<string | null>(null)
  const busyRef = useRef(false)

  const existing = url.trim()
    ? recipes.find((r) => r.sourceUrl && sameLinkKey(r.sourceUrl) === sameLinkKey(url))
    : undefined
  const duplicate = existing && existing.id !== copyOf ? existing : undefined

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!importRecipe || busyRef.current || duplicate) return
    if (!url.trim()) return setFailure('invalid_url')
    busyRef.current = true
    setBusy(true)
    setFailure(null)
    try {
      const result = await importRecipe(url.trim())
      if ('recipe' in result) props.onImported(result.recipe)
      else setFailure(result.error)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <form className="item-form" onSubmit={submit} aria-label="Import from link" noValidate>
      <h2>Import from link</h2>
      {!importRecipe ? (
        <p className="hint">Importing from a link needs the app to be signed in to Supabase.</p>
      ) : (
        <label>
          Recipe link
          <input
            type="url"
            inputMode="url"
            placeholder="https://"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value)
              setFailure(null)
            }}
            autoFocus
            disabled={busy}
          />
        </label>
      )}

      {busy && <p role="status">Reading the page…</p>}
      {duplicate && (
        <div role="status" className="notice">
          <p>You already have {duplicate.title} from this link.</p>
          <div className="actions">
            <button type="button" onClick={() => props.onOpen(duplicate.id)}>
              Open it
            </button>
            <button type="button" onClick={() => setCopyOf(duplicate.id)}>
              Import a copy
            </button>
          </div>
        </div>
      )}
      {failure && (
        <p role="alert" className="error">
          {FAILURE_MESSAGES[failure]}
        </p>
      )}

      <div className="actions">
        {importRecipe && (
          <button type="submit" className="primary" disabled={busy || Boolean(duplicate)}>
            Get recipe
          </button>
        )}
        {(failure === 'no_recipe' || failure === 'blocked' || !importRecipe) && (
          <button type="button" onClick={props.onAddByHand}>
            Add by hand
          </button>
        )}
        <button type="button" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
