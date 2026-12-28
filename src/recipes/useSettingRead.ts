import { useEffect, useState } from 'react'
import type { RecipeIdeas } from './useRecipeIdeas'

/** Reads the household's AI setting afresh, and says whether it has been read at least once. */
export function useSettingRead({ on, loadSetting }: RecipeIdeas): boolean {
  const [read, setRead] = useState(on !== null)
  useEffect(() => void loadSetting().then(() => setRead(true)), [loadSetting])
  return read
}
