import { useEffect, useRef, useState } from 'react'
import {
  MAX_RECEIPT_PHOTOS,
  type ReceiptFailure,
  type ReceiptResult,
} from '@shelftotable/core/receipts/receiptClient'
import { reviewReceipt, type ReceiptReview } from '@shelftotable/core/receipts/review'
import type { Reference } from '@shelftotable/core/inventory/types'
import { useHouseholdData } from '../household/useHouseholdData'
import { shrinkPhoto } from '../recipes/shrinkPhoto'
import type { RecipeIdeas } from '../recipes/useRecipeIdeas'
import { useSettingRead } from '../recipes/useSettingRead'
import { ErrorMessage } from '../ui/ErrorMessage'
import { Icon } from '../ui/icons'
import { PhotoInputs } from '../ui/PhotoInputs'
import { ReceiptCheck, type AddedReceipt } from './ReceiptCheck'
import { ReceiptDrawing } from './ReceiptDrawing'

/** Reads a receipt from its photos. */
export type ScanReceipt = (photos: string[], reference: Reference) => Promise<ReceiptResult>

function failureText(failure: ReceiptFailure, photoCount: number) {
  switch (failure) {
    case 'no_items':
      return `Couldn’t find any items in ${photoCount === 1 ? 'this photo' : 'these photos'}. Lay the receipt flat, move closer and hold steady.`
    case 'daily_cap':
      return 'Your household has used all its AI requests for now. Try again tomorrow, or add the items by hand.'
    case 'signed_out':
      return 'Sign in again to scan receipts.'
    default:
      return 'Couldn’t read the receipt right now. Check your connection and try again.'
  }
}

interface Props {
  /** Holds the household's AI setting, which scanning needs on. */
  ideas: RecipeIdeas
  /** Leave out when scanning isn't available, such as in the browser-only app. */
  scan?: ScanReceipt
  /** Told whether there are photos or a receipt that would be lost by closing this. */
  onUnsaved?: (unsaved: boolean) => void
  /** Told when another step takes the screen, which should start at its top. */
  onStep?: () => void
  onAdded: (added: AddedReceipt) => void
  /** Goes to the Household tab, where the setting is. */
  onOpenSetting?: () => void
  onAddByHand: () => void
  onCancel: () => void
}

/** Photograph a grocery receipt; what Claude reads is checked here before it goes in the pantry. */
export function ReceiptScan(props: Props) {
  const { ideas, scan, onUnsaved, onStep } = props
  const { store, inventory } = useHouseholdData()
  const { reference, products } = inventory
  const { on, loadSetting } = ideas
  const settingRead = useSettingRead(ideas)
  const [photos, setPhotos] = useState<string[]>([])
  const [reading, setReading] = useState(false)
  const [failure, setFailure] = useState<ReceiptFailure | null>(null)
  /** A problem with the photos just picked, which leaves the others as they are. */
  const [photoProblem, setPhotoProblem] = useState<string | null>(null)
  const [review, setReview] = useState<ReceiptReview | null>(null)
  const camera = useRef<HTMLInputElement>(null)
  const library = useRef<HTMLInputElement>(null)
  // Counts reads started and cancelled, so an answer that arrives after Cancel is dropped.
  const attempt = useRef(0)
  useEffect(
    () => () => {
      attempt.current++
    },
    [],
  )

  const unsaved = photos.length > 0
  useEffect(() => {
    onUnsaved?.(unsaved)
    return () => onUnsaved?.(false)
  }, [onUnsaved, unsaved])

  const step = review ? 'check' : reading ? 'reading' : failure ? 'failed' : 'photos'
  const lastStep = useRef(step)
  useEffect(() => {
    if (lastStep.current !== step) onStep?.()
    lastStep.current = step
  }, [step, onStep])

  async function read() {
    if (!scan || !reference) return
    const mine = ++attempt.current
    setReading(true)
    setFailure(null)
    setPhotoProblem(null)
    // Without the remembered lines the receipt can still be checked, with more left to fix.
    const [result, matches] = await Promise.all([
      scan(photos, reference),
      store.listReceiptMatches().catch(() => []),
    ])
    if (mine !== attempt.current) return
    setReading(false)
    if ('receipt' in result)
      return setReview(reviewReceipt(result.receipt, { products, matches, reference }))
    // Someone else in the household turned it off; reading the setting again shows that.
    if (result.error === 'ai_off') return void loadSetting()
    setFailure(result.error)
  }

  async function pick(files: File[]) {
    // After a failure these replace the photos that didn't work.
    const room = MAX_RECEIPT_PHOTOS - (failure ? 0 : photos.length)
    const shrunk = await Promise.all(
      files.slice(0, room).map((file) => shrinkPhoto(file).catch(() => null)),
    )
    const good = shrunk.filter((photo) => photo !== null)
    setPhotoProblem(
      good.length < shrunk.length
        ? 'Couldn’t open that photo. Try another one.'
        : files.length > room
          ? `A receipt can take up to ${MAX_RECEIPT_PHOTOS} photos, so the rest were left out.`
          : null,
    )
    if (good.length === 0) return
    setFailure(null)
    // The same person can still be picking more while large photos are shrunk.
    setPhotos((now) => [...(failure ? [] : now), ...good].slice(0, MAX_RECEIPT_PHOTOS))
  }

  if (review) {
    return <ReceiptCheck review={review} onAdded={props.onAdded} onCancel={props.onCancel} />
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
    if (!scan) {
      return (
        <>
          <p className="hint">Scanning a receipt needs the app to be signed in to Supabase.</p>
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
            Claude can read a grocery receipt from a photo and list what you bought. Turn on AI in
            the Household tab first.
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
    if (reading) {
      return (
        <>
          <img className="photo-preview" src={photos[0]} alt="The receipt being read" />
          <div>
            <p className="photo-status">Reading the receipt…</p>
            <p className="hint">A long receipt can take up to 30 seconds.</p>
          </div>
          <div className="actions">
            <button
              type="button"
              onClick={() => {
                attempt.current++
                setReading(false)
              }}
            >
              Cancel
            </button>
          </div>
        </>
      )
    }

    const inputs = (
      <PhotoInputs camera={camera} library={library} several onPick={(files) => void pick(files)} />
    )
    if (photos.length > 0 && !failure) {
      return (
        <>
          <ul className="receipt-photos" aria-label="Receipt photos">
            {photos.map((photo, index) => (
              <li key={index}>
                <img src={photo} alt={`Photo ${index + 1} of the receipt`} />
                <button
                  type="button"
                  aria-label={`Remove photo ${index + 1}`}
                  onClick={() => {
                    setPhotoProblem(null)
                    setPhotos(photos.filter((_, i) => i !== index))
                  }}
                >
                  <span>
                    <Icon name="cross" size={16} />
                  </span>
                </button>
              </li>
            ))}
            {photos.length < MAX_RECEIPT_PHOTOS && (
              <li>
                {/* On an iPhone this offers both the camera and the library. */}
                <button
                  type="button"
                  className="add-photo"
                  onClick={() => library.current?.click()}
                >
                  <Icon name="plus" size={20} />
                  Add photo
                </button>
              </li>
            )}
          </ul>
          <ErrorMessage>{photoProblem}</ErrorMessage>
          <p>Check that every line is in a photo and easy to read. It’s fine if they overlap.</p>
          <div className="stacked-actions">
            <button type="button" className="primary" onClick={() => void read()}>
              Read receipt
            </button>
            {cancel}
          </div>
          {inputs}
        </>
      )
    }
    // The photos are fine when the trouble was reaching Claude, so they can be sent again.
    const canRetry = failure === 'unavailable' || failure === 'signed_out'
    return (
      <>
        {failure ? (
          <img className="photo-preview failed" src={photos[0]} alt="The receipt that was tried" />
        ) : (
          <ReceiptDrawing />
        )}
        {failure || photoProblem ? (
          <ErrorMessage>
            {photoProblem ?? (failure && failureText(failure, photos.length))}
          </ErrorMessage>
        ) : (
          <p>
            Photograph your grocery receipt, flat and in good light. A long one can take up to{' '}
            {MAX_RECEIPT_PHOTOS} photos.
          </p>
        )}
        {!failure && (
          <p className="hint">
            Your photos go to Anthropic for Claude to read, and Shelf To Table doesn’t keep them.
            You can leave the payment details out of the picture.
          </p>
        )}
        <div className="stacked-actions">
          {canRetry && (
            <button type="button" className="primary" onClick={() => void read()}>
              Try again
            </button>
          )}
          <button
            type="button"
            className={canRetry ? undefined : 'primary'}
            onClick={() => camera.current?.click()}
          >
            <Icon name="camera" size={20} />
            {failure ? 'Take another photo' : 'Take photo'}
          </button>
          <button type="button" onClick={() => library.current?.click()}>
            Choose from library
          </button>
          {failure && addByHand}
          {cancel}
        </div>
        {inputs}
      </>
    )
  }

  return (
    <section className="photo-import" aria-label="Scan receipt">
      <h2>Scan receipt</h2>
      {content()}
      {/* Always here, because VoiceOver can miss a status that appears along with its text. */}
      <p role="status" className="visually-hidden">
        {reading && 'Reading the receipt. A long receipt can take up to 30 seconds.'}
      </p>
    </section>
  )
}
