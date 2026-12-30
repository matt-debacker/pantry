import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { AddRequest } from '../nav/AddSheet'
import { useHouseholdData } from '../household/useHouseholdData'
import { cookSummary } from '@shelftotable/core/recipes/format'
import type { ImportResult } from '@shelftotable/core/recipes/importClient'
import type { PhotoImportResult } from '@shelftotable/core/recipes/photoClient'
import { recipeIdeas, type RecipeIdea } from '@shelftotable/core/recipes/ideas'
import { AiMark } from './AiMark'
import { IdeaView } from './IdeaView'
import { ImportLinkForm } from './ImportLinkForm'
import { ImportPhotoForm } from './ImportPhotoForm'
import { monogram, stockSummary, tintFor } from '@shelftotable/core/recipes/look'
import { NewIdeas } from './NewIdeas'
import { RecipeForm, type UnsavedRecipe } from './RecipeForm'
import { RecipeView } from './RecipeView'
import { TagFilterButton, TagFilterChips } from './TagFilter'
import { TierLabel } from './TierLabel'
import { WhatToCook } from './WhatToCook'
import { recipeTier } from '@shelftotable/core/recipes/tiers'
import { searchRecipes } from '@shelftotable/core/recipes/search'
import { tagCounts, tagKey, withTags } from '@shelftotable/core/recipes/tags'
import { markFor, sameTarget } from '@shelftotable/core/recipes/feedback'
import { rankRecipes } from '@shelftotable/core/recipes/rank'
import { checkRecipe } from '@shelftotable/core/recipes/matching'
import type { Unit } from '@shelftotable/core/inventory/types'
import type { Cook, Recipe, RecipeInput, ShoppingItemInput } from '@shelftotable/core/recipes/types'
import type { RecipeIdeas } from './useRecipeIdeas'
import { ideaTarget } from './ideaTarget'
import type { FeedbackInput } from '@shelftotable/core/recipes/feedback'
import { useUndo } from '../ui/useUndo'
import { LoadingOrRetry } from '../ui/LoadingOrRetry'
import { ErrorMessage } from '../ui/ErrorMessage'
import { ErrorToast } from '../ui/ErrorToast'
import { SearchBox } from '../ui/SearchBox'
import { Tabs } from '../ui/Tabs'
import { tabPanelProps } from '../ui/tabPanelProps'

type View =
  | { name: 'list' }
  | { name: 'add'; imported?: RecipeInput; idea?: RecipeIdea }
  | { name: 'import' }
  | { name: 'importPhoto' }
  | { name: 'show'; id: string; cook?: boolean }
  | { name: 'idea'; id: string }
  | { name: 'edit'; recipe: Recipe }

export function RecipesScreen({
  request,
  importRecipe,
  importPhoto,
  ideas,
  onOpenAiSetting,
  onUnsaved,
  onRecipeOpen,
  listTaps,
  onScrollTo,
  search,
  onSearch,
  tagFilter,
  onTagFilter,
}: {
  /** A pick from the Add sheet: open the new recipe form or the link import. */
  request?: AddRequest | null
  /** Reads the recipe at a link; left out where importing isn't available. */
  importRecipe?: (url: string, units: Unit[]) => Promise<ImportResult>
  /** Reads the recipe in a photo; left out where importing isn't available. */
  importPhoto?: (photo: string, units: Unit[]) => Promise<PhotoImportResult>
  /** New recipes from Claude. */
  ideas: RecipeIdeas
  /** Goes to the Household tab, where AI is turned on. */
  onOpenAiSetting?: () => void
  /** Told whether the open form holds a recipe that would be lost by closing this screen. */
  onUnsaved?: (unsaved: UnsavedRecipe | null) => void
  /** Told whether a saved recipe is open, to read or edit, or a photo is being imported. */
  onRecipeOpen?: (open: boolean) => void
  /** Goes up each time the person asks for the full list, which closes a recipe being read. */
  listTaps?: number
  /** Scrolls this screen, now or when it is next shown. */
  onScrollTo?: (top: number) => void
  /** What is typed in the search box, held by the app so it outlasts a look at another tab. */
  search: string
  onSearch: (search: string) => void
  /** The tags the list is narrowed to, held by the app like the search. */
  tagFilter: string[]
  onTagFilter: (tags: string[]) => void
}) {
  const { recipes, inventory: stocked } = useHouseholdData()
  const [view, setView] = useState<View>(() => viewFor(request) ?? { name: 'list' })
  // Kept apart from the view, so going back from a recipe returns to the same list.
  const [suggesting, setSuggesting] = useState(false)
  // A new pick while this screen is already open; a half-filled form of the same kind is kept.
  const [handled, setHandled] = useState(request?.id)
  if (request && request.id !== handled) {
    setHandled(request.id)
    const next = viewFor(request)
    // A blank new recipe replaces an imported or suggested one; otherwise a half-filled form is kept.
    const replacesDraft =
      next?.name === 'add' && view.name === 'add' && (view.imported || view.idea)
    if (next && (view.name !== next.name || replacesDraft)) setView(next)
  }
  const toList = () => setView({ name: 'list' })
  // The form shows its own failed save, not one from the screen before it.
  const openForm = (form: View) => {
    recipes.clearError()
    setView(form)
  }
  const [handledTaps, setHandledTaps] = useState(listTaps)
  if (listTaps !== handledTaps) {
    setHandledTaps(listTaps)
    if (view.name === 'show' || view.name === 'idea') toList()
  }
  // An idea stays open too, and so does its form, so that Cancel can still go back to it.
  const recipeOpen =
    ['show', 'idea', 'edit', 'importPhoto'].includes(view.name) ||
    (view.name === 'add' && !!view.idea)
  useEffect(() => {
    onRecipeOpen?.(recipeOpen)
    return () => onRecipeOpen?.(false)
  }, [onRecipeOpen, recipeOpen])

  // A recipe or form opens at its top; the list goes back to where it was left.
  const listTop = useRef(0)
  const scrolledView = useRef(view)
  useLayoutEffect(() => {
    // The app itself places the screen when it first shows.
    if (scrolledView.current !== view) {
      scrolledView.current = view
      onScrollTo?.(view.name === 'list' ? listTop.current : 0)
    }
  }, [view, onScrollTo])
  // Not a layout effect: the app has put a list that just mounted back in its place by now. Only
  // the tab on show has a list open, so this never follows another tab.
  useEffect(() => {
    if (view.name !== 'list') return
    // Followed as it scrolls: once another view is up, the page may be too short to tell.
    const follow = () => {
      listTop.current = document.documentElement.scrollTop
    }
    follow()
    window.addEventListener('scroll', follow, { passive: true })
    return () => window.removeEventListener('scroll', follow)
  }, [view])

  const undo = useUndo()

  // Each recipe's cooks, newest first (listCooks is already in that order).
  const cooksByRecipe = useMemo(() => {
    const map = new Map<string, Cook[]>()
    for (const cook of recipes.cooks) {
      map.set(cook.recipeId, [...(map.get(cook.recipeId) ?? []), cook])
    }
    return map
  }, [recipes.cooks])

  if (recipes.loading || !recipes.reference) {
    return (
      <LoadingOrRetry
        loading={recipes.loading}
        error={<ErrorMessage>{recipes.error}</ErrorMessage>}
        onRetry={recipes.retry}
      />
    )
  }
  const errorToast = <ErrorToast onDismiss={recipes.clearError}>{recipes.error}</ErrorToast>
  const { units } = recipes.reference

  // A recipe deleted on another phone drops back to the list.
  const recipe = view.name === 'show' ? recipes.recipes.find((r) => r.id === view.id) : undefined
  if (recipe) {
    return (
      <>
        {errorToast}
        <RecipeView
          key={recipe.id}
          recipe={recipe}
          cooks={cooksByRecipe.get(recipe.id) ?? []}
          units={units}
          batches={stocked.batches}
          stockLoading={stocked.loading}
          onBack={toList}
          startCooking={view.name === 'show' && view.cook}
          onEdit={() => openForm({ name: 'edit', recipe })}
          matches={recipes.matches}
          staples={recipes.staples}
          shoppingList={recipes.shoppingList}
          onCook={recipes.cookRecipe}
          onRemoveCook={(id) => void recipes.removeCook(id)}
          onAddToList={recipes.addToShoppingList}
          loadPhoto={recipes.loadPhoto}
        />
      </>
    )
  }

  if (view.name === 'import') {
    return (
      <ImportLinkForm
        recipes={recipes.recipes}
        importRecipe={importRecipe && ((url) => importRecipe(url, units))}
        onImported={(imported) => openForm({ name: 'add', imported })}
        onOpen={(id) => setView({ name: 'show', id })}
        onAddByHand={() => openForm({ name: 'add' })}
        onCancel={toList}
      />
    )
  }

  if (view.name === 'importPhoto') {
    return (
      <ImportPhotoForm
        ideas={ideas}
        importPhoto={importPhoto && ((photo) => importPhoto(photo, units))}
        onImported={(imported) => openForm({ name: 'add', imported })}
        onOpenSetting={onOpenAiSetting}
        onAddByHand={() => openForm({ name: 'add' })}
        onCancel={toList}
      />
    )
  }

  /** Saves a recipe from the form, or an idea as it is, then opens it. */
  async function save(
    input: RecipeInput,
    {
      editing,
      idea,
      listed,
    }: { editing?: Recipe; idea?: RecipeIdea; listed?: ShoppingItemInput[] },
  ) {
    const saved = await recipes.saveRecipe(editing?.id ?? null, input, listed)
    if (!saved) return
    if (idea) ideas.remove(idea.id)
    // An old search or tag filter could hide the new recipe from the list.
    if (!editing) {
      onSearch('')
      onTagFilter([])
    }
    setView({ name: 'show', id: saved.id })
  }

  if (view.name === 'add' || view.name === 'edit') {
    const editing = view.name === 'edit' ? view.recipe : undefined
    const imported = view.name === 'add' ? view.imported : undefined
    const idea = view.name === 'add' ? view.idea : undefined
    return (
      <RecipeForm
        key={editing?.id ?? imported?.sourceUrl ?? idea?.id ?? 'new'}
        units={units}
        initial={editing}
        imported={imported}
        idea={idea?.recipe}
        knownTags={tagCounts(recipes.recipes.filter((r) => r.id !== editing?.id)).map(
          ({ tag }) => tag,
        )}
        onUnsaved={onUnsaved}
        saveError={recipes.error}
        onSubmit={(input) => save(input, { editing, idea, listed: idea?.toBuy })}
        onCancel={() => {
          recipes.clearError()
          if (editing) setView({ name: 'show', id: editing.id })
          else setView(idea ? { name: 'idea', id: idea.id } : { name: 'list' })
        }}
        onDelete={
          editing &&
          (async () => {
            if (!window.confirm(`Delete ${editing.title} and its cook log?`)) return
            if (await recipes.removeRecipe(editing.id)) toList()
          })
        }
      />
    )
  }

  // New ideas need no saved recipes; ranking does.
  const canSuggest = recipes.recipes.length > 0 || ideas.available

  /** What the feedback sheet does for one suggestion. */
  function feedbackActions(
    target: Pick<FeedbackInput, 'recipeId' | 'title' | 'suggestionLogId' | 'context'>,
  ) {
    const { recipeId, title, suggestionLogId, context } = target
    return {
      onCooked: recipeId ? () => setView({ name: 'show', id: recipeId, cook: true }) : undefined,
      onMark: (kind: 'up' | 'down' | null, reason: FeedbackInput['reason']) => {
        if (kind) {
          return recipes.addFeedback({
            recipeId,
            title,
            kind,
            reason,
            suggestionLogId,
            // Only an idea turned down is worth an evaluation case.
            context: kind === 'down' ? context : undefined,
          })
        }
        const marks = recipes.feedback.filter(
          (f) => f.kind !== 'not_tonight' && sameTarget(f, target),
        )
        return recipes.removeFeedback(marks.map((f) => f.id))
      },
      onNotTonight: async () => {
        const saved = await recipes.addFeedback({
          recipeId,
          title,
          kind: 'not_tonight',
          reason: null,
          suggestionLogId,
        })
        if (saved) {
          undo.offer(`${title} is hidden until tomorrow`, () => void recipes.unhide(target))
          // A hidden idea has nothing left to read.
          if (view.name === 'idea') toList()
        }
        return saved
      },
    }
  }

  /** The stock an idea is checked against. */
  const stock = {
    stocked: stocked.batches,
    units,
    matches: recipes.matches,
    staples: recipes.staples,
  }

  // An idea that is gone, such as one just saved, drops back to the list.
  const idea =
    view.name === 'idea'
      ? recipeIdeas(ideas.suggestions ?? [], stock).find((i) => i.id === view.id)
      : undefined
  if (idea) {
    return (
      <>
        {errorToast}
        <IdeaView
          key={idea.id}
          idea={idea}
          {...stock}
          batches={stocked.batches}
          shoppingList={recipes.shoppingList}
          onBack={toList}
          onEdit={() => openForm({ name: 'add', idea })}
          onSave={(listed) =>
            save({ ...idea.recipe, source: 'ai' }, { idea, listed: [...idea.toBuy, ...listed] })
          }
          onAddToList={recipes.addToShoppingList}
          feedback={{
            ...feedbackActions(ideaTarget(idea)),
            mark: markFor(recipes.feedback, ideaTarget(idea)),
          }}
        />
      </>
    )
  }

  function suggestions() {
    // Without the inventory every recipe would look like it's missing everything.
    if (stocked.loading) return <p className="hint">Checking what’s in stock…</p>
    if (stocked.error) {
      return <ErrorMessage>{stocked.error}</ErrorMessage>
    }
    return (
      <>
        <NewIdeas
          ideas={ideas}
          stock={stock}
          shoppingList={recipes.shoppingList}
          onOpen={(idea) => setView({ name: 'idea', id: idea.id })}
          onAddToList={recipes.addToShoppingList}
          onOpenSetting={onOpenAiSetting}
          feedback={recipes.feedback}
          feedbackFor={feedbackActions}
        />
        {ideas.on !== null && <h3>From your recipes</h3>}
        <WhatToCook
          ranked={rankRecipes({
            ...stock,
            recipes: recipes.recipes,
            cooks: recipes.cooks,
            feedback: recipes.feedback,
          })}
          feedback={recipes.feedback}
          feedbackFor={(recipeId, title) => feedbackActions({ recipeId, title })}
          cooksByRecipe={cooksByRecipe}
          shoppingList={recipes.shoppingList}
          onOpen={(id) => setView({ name: 'show', id })}
          onAddToList={recipes.addToShoppingList}
        />
        {undo.toast}
      </>
    )
  }

  const tags = tagCounts(recipes.recipes)
  // A picked tag that no recipe has any more stops narrowing the list.
  const picked = tags
    .map(({ tag }) => tag)
    .filter((tag) => tagFilter.some((wanted) => tagKey(wanted) === tagKey(tag)))
  const found = withTags(searchRecipes(recipes.recipes, search), picked)
  const clearing = !picked.length ? 'search' : search.trim() ? 'search and filter' : 'filter'

  return (
    <>
      {errorToast}
      {canSuggest && (
        <Tabs
          name="recipes"
          label="Recipes"
          tabs={[
            { id: 'all', label: 'All recipes' },
            { id: 'cook', label: 'What can I cook?' },
          ]}
          selected={suggesting ? 'cook' : 'all'}
          onSelect={(tab) => setSuggesting(tab === 'cook')}
        />
      )}
      <div {...(canSuggest && tabPanelProps('recipes', suggesting ? 'cook' : 'all'))}>
        {!(suggesting && canSuggest) && recipes.recipes.length === 0 && (
          <p className="hint">No recipes yet. Tap + to add one the household cooks.</p>
        )}
        {suggesting && canSuggest ? (
          suggestions()
        ) : (
          <>
            {recipes.recipes.length > 0 && (
              <div className="search-row">
                <SearchBox
                  label="Search recipes or ingredients"
                  value={search}
                  onChange={onSearch}
                />
                {tags.length > 0 && (
                  <TagFilterButton tags={tags} picked={picked} onChange={onTagFilter} />
                )}
              </div>
            )}
            {picked.length > 0 && (
              <TagFilterChips picked={picked} count={found.length} onChange={onTagFilter} />
            )}
            {recipes.recipes.length > 0 && found.length === 0 && (
              <div className="empty">
                <p role="status">No recipes match.</p>
                <button
                  type="button"
                  onClick={() => {
                    onSearch('')
                    onTagFilter([])
                  }}
                >
                  Clear {clearing}
                </button>
              </div>
            )}
            <ul className="recipes">
              {found.map((recipe) => {
                const cooks = cooksByRecipe.get(recipe.id) ?? []
                const summary = stocked.loading
                  ? null
                  : stockSummary(
                      checkRecipe(recipe, stocked.batches, units, recipes.matches, recipes.staples),
                    )
                return (
                  <li key={recipe.id}>
                    <button
                      type="button"
                      className="recipe-card"
                      onClick={() => setView({ name: 'show', id: recipe.id })}
                    >
                      <span className={`monogram tint-${tintFor(recipe.id)}`} aria-hidden="true">
                        {monogram(recipe.title)}
                      </span>
                      <span className="recipe-text">
                        <span className="recipe-heading">
                          <span className="recipe-title">{recipe.title}</span>
                          <TierLabel tier={recipeTier(cooks)} />
                        </span>
                        {summary && (
                          <span className={`stock-line tone-${summary.tone}`}>{summary.text}</span>
                        )}
                        <span className="meta">{cookSummary(cooks)}</span>
                        {!!recipe.tags?.length && (
                          <span className="meta">{recipe.tags.join(' · ')}</span>
                        )}
                        {recipe.source === 'ai' && <AiMark />}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </div>
    </>
  )
}

function viewFor(request: AddRequest | null | undefined): View | null {
  if (request?.action === 'recipe') return { name: 'add' }
  if (request?.action === 'importRecipe') return { name: 'import' }
  if (request?.action === 'importPhoto') return { name: 'importPhoto' }
  return null
}
