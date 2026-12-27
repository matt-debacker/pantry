/** Props for what the selected tab shows, to go with a `Tabs` of the same `name`. */
export function tabPanelProps(name: string, selected: string) {
  return {
    role: 'tabpanel',
    id: `${name}-panel`,
    'aria-labelledby': `${name}-tab-${selected}`,
  } as const
}
