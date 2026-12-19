/** Up to two initials for a member's avatar: "Alex Smith" → "AS". A blank name shows "?". */
export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => [...w][0]?.toUpperCase() ?? '')
    .join('') || '?'
