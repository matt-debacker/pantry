import { useState, type FormEvent } from 'react'
import { ErrorMessage } from '../ui/ErrorMessage'
import { useOneAtATime } from '../ui/useOneAtATime'
import { useHouseholdData } from './useHouseholdData'

/** The household's list of things it always has, such as salt, which recipes count as in stock. */
export function StaplesSection() {
  const { recipes } = useHouseholdData()
  const { staples } = recipes
  const [name, setName] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const { busy, run } = useOneAtATime()

  async function add(event: FormEvent) {
    event.preventDefault()
    const wanted = name.trim()
    if (!wanted) return
    setStatus(null)
    const listed = staples.find((s) => s.toLowerCase() === wanted.toLowerCase())
    if (listed) {
      setName('')
      return setStatus(`${listed} is already on the list.`)
    }
    if (await run(() => recipes.addStaple(wanted))) setName('')
  }

  function remove(staple: string) {
    setStatus(null)
    void run(() => recipes.removeStaple(staple))
  }

  return (
    <section className="staples">
      <h3>Always in stock</h3>
      <p className="hint">
        Things you don’t track, such as salt or olive oil. Recipes count them as in stock. Remove
        one when it runs out.
      </p>
      {staples.length > 0 && (
        <ul>
          {staples.map((staple) => (
            <li key={staple}>
              <span>{staple}</span>
              <button
                type="button"
                className="quiet"
                aria-label={`Remove ${staple}`}
                disabled={busy}
                onClick={() => remove(staple)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="add-line" onSubmit={(event) => void add(event)}>
        <input
          aria-label="Something you always have"
          placeholder="Add an item"
          maxLength={100}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" disabled={busy || !name.trim()}>
          Add
        </button>
      </form>
      <ErrorMessage>{recipes.error}</ErrorMessage>
      {status && <p role="status">{status}</p>}
    </section>
  )
}
