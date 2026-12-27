import { useEffect, useRef, useState } from 'react'
import type { PhotoFailure, PhotoImportResult } from '@shelftotable/core/recipes/photoClient'
import type { RecipeInput } from '@shelftotable/core/recipes/types'
import { ErrorMessage } from '../ui/ErrorMessage'
import { Icon } from '../ui/icons'
import { CookbookPage } from './CookbookPage'
import { shrinkPhoto } from './shrinkPhoto'
import type { RecipeIdeas } from './useRecipeIdeas'

type Failure = PhotoFailure | 'not_a_photo'

function failureText(failure: Failure) {
  switch (failure) {
    case 'no_recipe':
      return 'Couldn’t find a recipe in this photo. Move closer, hold steady and keep the whole page in view.'
    case 'not_a_photo':
      return 'Couldn’t open that photo. Try another one.'
    case 'daily_cap':
      return 'Your household has used all its AI requests for now. Try again tomorrow, or add the recipe by hand.'
    case 'signed_out':
      return 'Sign in again to import recipes.'
    default:
      return 'Couldn’t read the photo right now. Check your connection and try again.'
  }
}

interface Props {
  /** Holds the household's AI setting, which photo import needs on. */
  ideas: RecipeIdeas
  /** Leave out when importing isn't available, such as in the browser-only app. */
  importPhoto?: (photo: string) => Promise<PhotoImportResult>
  onImported: (recipe: RecipeInput & { photo: string }) => void
  /** Goes to the Household tab, where the setting is. */
  onOpenSetting?: () => void
  onAddByHand: () => void
  onCancel: () => void
}

/** Photograph a recipe; what Claude reads opens in the recipe form to check before saving. */
export function ImportPhotoForm(props: Props) {
  const { ideas, importPhoto } = props
  const { on, loadSetting } = ideas
  const [settingRead, setSettingRead] = useState(on !== null)
  // The photo being read, or the one that couldn't be.
  const [photo, setPhoto] = useState<string | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const camera = useRef<HTMLInputElement>(null)
  const library = useRef<HTMLInputElement>(null)
  // Counts photos picked and cancelled, so an answer that arrives after Cancel (or after leaving
  // the screen) is dropped instead of opening the form on its own.
  const attempt = useRef(0)
  useEffect(
    () => () => {
      attempt.current++
    },
    [],
  )
  useEffect(() => void loadSetting().then(() => setSettingRead(true)), [loadSetting])

  async function read(picked: string) {
    if (!importPhoto) return
    const mine = ++attempt.current
    setPhoto(picked)
    setFailure(null)
    const result = await importPhoto(picked)
    if (mine !== attempt.current) return
    if ('recipe' in result) return props.onImported(result.recipe)
    // Someone else in the household turned it off; reading the setting again shows that.
    if (result.error === 'ai_off') {
      setPhoto(null)
      return void loadSetting()
    }
    setFailure(result.error)
  }

  async function pick(input: HTMLInputElement) {
    const file = input.files?.[0]
    // So that picking the same photo again counts as a change.
    input.value = ''
    if (!file) return
    const mine = ++attempt.current
    const shrunk = await shrinkPhoto(file).catch(() => null)
    if (mine !== attempt.current) return
    if (shrunk) return read(shrunk)
    setPhoto(null)
    setFailure('not_a_photo')
  }

  const cancel = (
    <button type="button" className="quiet" onClick={props.onCancel}>
      Cancel
    </button>
  )
  const addByHand = (
    <button type="button" onClick={props.onAddByHand}>
      Add by hand
    </button>
  )

  function content() {
    if (!importPhoto) {
      return (
        <>
          <p className="hint">Importing from a photo needs the app to be signed in to Supabase.</p>
          <div className="stacked-actions">
            {addByHand}
            {cancel}
          </div>
        </>
      )
    }
    if (!settingRead) {
      return (
        <p role="status" className="hint">
          Loading…
        </p>
      )
    }
    if (on === false) {
      return (
        <>
          <p>
            Claude can read a recipe from a photo of a cookbook page or card. Turn on AI in the
            Household tab first.
          </p>
          <div className="stacked-actions">
            <button type="button" className="primary" onClick={props.onOpenSetting}>
              Go to Household
            </button>
            {addByHand}
            {cancel}
          </div>
        </>
      )
    }
    if (photo && !failure) {
      return (
        <>
          <img className="photo-preview" src={photo} alt="The photo being read" />
          <div>
            <p className="photo-status">Reading the recipe…</p>
            <p className="hint">This can take up to 20 seconds.</p>
          </div>
          <div className="actions">
            <button
              type="button"
              onClick={() => {
                attempt.current++
                setPhoto(null)
              }}
            >
              Cancel
            </button>
          </div>
        </>
      )
    }
    // The photo is fine when the trouble was reaching Claude, so it can be sent again.
    const canRetry = photo && (failure === 'unavailable' || failure === 'signed_out')
    return (
      <>
        {photo ? (
          <img className="photo-preview failed" src={photo} alt="The photo that was tried" />
        ) : (
          <CookbookPage />
        )}
        {failure ? (
          <ErrorMessage>{failureText(failure)}</ErrorMessage>
        ) : (
          <p>
            Photograph a cookbook page or recipe card. Fit the whole recipe in one photo, flat and
            in good light.
          </p>
        )}
        {!photo && (
          <p className="hint">
            Your photo goes to Anthropic for Claude to read. If you save the recipe, your household
            can see the photo.
          </p>
        )}
        <div className="stacked-actions">
          {canRetry && (
            <button type="button" className="primary" onClick={() => void read(photo)}>
              Try again
            </button>
          )}
          <button
            type="button"
            className={canRetry ? undefined : 'primary'}
            onClick={() => camera.current?.click()}
          >
            <Icon name="camera" size={20} />
            {photo ? 'Take another photo' : 'Take photo'}
          </button>
          <button type="button" onClick={() => library.current?.click()}>
            Choose from library
          </button>
          {failure && addByHand}
          {cancel}
        </div>
        <input
          ref={camera}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="Photo from the camera"
          hidden
          onChange={(event) => void pick(event.target)}
        />
        <input
          ref={library}
          type="file"
          accept="image/*"
          aria-label="Photo from the library"
          hidden
          onChange={(event) => void pick(event.target)}
        />
      </>
    )
  }

  return (
    <section className="photo-import" aria-label="Import from photo">
      <h2>Import from photo</h2>
      {content()}
      {/* Always here, because VoiceOver can miss a status that appears along with its text. */}
      <p role="status" className="visually-hidden">
        {photo && !failure && 'Reading the recipe. This can take up to 20 seconds.'}
      </p>
    </section>
  )
}
