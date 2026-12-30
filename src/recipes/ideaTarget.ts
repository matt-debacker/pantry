import type { RecipeIdea } from '@shelftotable/core/recipes/ideas'

/** Said wherever a recipe Claude wrote is checked before saving. */
export const UNTESTED_NOTE =
  'Claude wrote this recipe and nobody has tested it. Check the ingredients for allergies, and ' +
  'the amounts and cooking times, before you save it.'

/** What feedback on an idea is about. */
export const ideaTarget = (idea: RecipeIdea) => ({
  recipeId: null,
  title: idea.recipe.title,
  suggestionLogId: idea.callId,
  context: { recipe: idea.recipe, request: idea.request },
})
