import { cleanText } from './text.ts'

/** An ingredient line and the name of the section it is in, or null for none. */
export interface SectionedLine {
  text: string
  section: string | null
}

/**
 * Takes out lines that are only a heading, such as "For the curd:", which some sites put among
 * the ingredients, and makes each the section of the lines after it.
 */
export function headingLines(lines: string[]): SectionedLine[] {
  let section: string | null = null
  const kept: SectionedLine[] = []
  // A heading has ingredients under it, so nothing from the last ingredient on is taken for one.
  const last = lines.findLastIndex((line) => !isHeading(line))
  lines.forEach((line, i) => {
    if (i < last && isHeading(line)) section = sectionName(line)
    else kept.push({ text: line, section })
  })
  return kept
}

/**
 * Deliberately narrow, as a line taken for a heading is no longer bought: a few words ending in a
 * colon, with no amount or comma, or "For the" something.
 */
const isHeading = (line: string) =>
  line.length <= 40 &&
  (/^[^\d½⅓⅔¼¾⅛,]+:$/.test(line) || /^for the [a-z'’ &-]+$/i.test(line)) &&
  line.split(/\s+/).length <= 6

/** "For the lemon curd:" is the section "Lemon curd". */
function sectionName(heading: string): string | null {
  let name = heading
    .replace(/\s*:+$/, '')
    .replace(/^for\s+(?:the\s+)?/i, '')
    .trim()
  if (name === name.toUpperCase()) name = name.toLowerCase()
  // The heading over the whole list says nothing about a part of it.
  if (!name || /^ingredients$/i.test(name)) return null
  return name[0].toUpperCase() + name.slice(1)
}

interface Element {
  tag: string
  classes: string[]
  inner: string
  /** Where the element ends in the HTML it was found in. */
  end: number
}

const OPEN_TAG = /<([a-z][a-z0-9]*)\b((?:[^<>"']|"[^"]*"|'[^']*')*)>/gi

const tagsNamed = (names: string) =>
  new RegExp(`<(/?)(${names})\\b(?:[^<>"']|"[^"]*"|'[^']*')*>`, 'gi')

/**
 * Where the element opened just before `from` stops (`at`), and where reading carries on after it
 * (`end`). HTML lets a page leave out </li> and </p>, so those also stop where the next one starts.
 */
function closing(html: string, from: number, tag: string): { at: number; end: number } | null {
  const tags = tagsNamed(tag === 'li' ? 'li|ul|ol' : tag === 'p' ? 'p|ul|ol|li|div|h[1-6]' : tag)
  tags.lastIndex = from
  // How many lists (inside an li) or elements of the same name are open inside this one.
  let depth = 0
  let match: RegExpExecArray | null
  while ((match = tags.exec(html))) {
    const [whole, slash, found] = match
    const name = found.toLowerCase()
    const before = { at: match.index, end: match.index }
    const after = { at: match.index, end: match.index + whole.length }
    if (tag === 'p') return name === 'p' && slash ? after : before
    if (tag === 'li' && name === 'li') {
      // An li inside a nested list doesn't change the depth: only the list does.
      if (depth === 0) return slash ? after : before
    } else if (!slash) depth++
    else if (depth > 0) depth--
    else return tag === 'li' ? before : after
  }
  return null
}

/** The elements that match, in page order. Those inside a match aren't listed again. */
function elements(html: string, wanted: (tag: string, classes: string[]) => boolean): Element[] {
  const found: Element[] = []
  const open = new RegExp(OPEN_TAG)
  let match: RegExpExecArray | null
  while ((match = open.exec(html))) {
    const tag = match[1].toLowerCase()
    const classes = /\sclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(match[2])
    const names = (classes?.[1] ?? classes?.[2] ?? '').split(/\s+/)
    if (!wanted(tag, names)) continue
    const close = closing(html, open.lastIndex, tag)
    if (!close) continue
    found.push({
      tag,
      classes: names,
      inner: html.slice(open.lastIndex, close.at),
      end: close.end,
    })
    open.lastIndex = close.end
  }
  return found
}

const hasClass = (name: string) => (_tag: string, classes: string[]) => classes.includes(name)

/** WP Recipe Maker wraps each group, with its name if it has one. */
function wprmItems(html: string): SectionedLine[] {
  return elements(html, hasClass('wprm-recipe-ingredient-group')).flatMap((group) => {
    const [heading] = elements(group.inner, hasClass('wprm-recipe-ingredient-group-name'))
    const section = heading ? sectionName(cleanText(heading.inner)) : null
    return elements(group.inner, hasClass('wprm-recipe-ingredient')).map((item) => ({
      text: cleanText(item.inner),
      section,
    }))
  })
}

/** Plugins that put headings and lists one after another inside one box. */
function listItems(
  html: string,
  box: string,
  isHeadingElement: (tag: string, classes: string[], inner: string) => boolean,
  isItem: (tag: string, classes: string[]) => boolean,
): SectionedLine[] {
  return elements(html, hasClass(box)).flatMap(({ inner }) => {
    let section: string | null = null
    const items: SectionedLine[] = []
    const parts = elements(
      inner,
      (tag, classes) => tag === 'p' || /^h[2-6]$/.test(tag) || isItem(tag, classes),
    )
    for (const part of parts) {
      if (isItem(part.tag, part.classes)) items.push({ text: cleanText(part.inner), section })
      else if (isHeadingElement(part.tag, part.classes, part.inner))
        section = sectionName(cleanText(part.inner))
    }
    return items
  })
}

const isTitle = (tag: string) => /^h[2-6]$/.test(tag)
const isListItem = (tag: string) => tag === 'li'
/** A paragraph that is all bold, which is how some Tasty Recipes cards write a heading. */
const isBoldLine = (tag: string, inner: string) =>
  tag === 'p' && /^\s*<(strong|b)\b[^>]*>(?:(?!<\/\1>)[\s\S])*<\/\1>\s*:?\s*$/i.test(inner)

const tasty = (box: string) => (html: string) =>
  listItems(html, box, (tag, _classes, inner) => isTitle(tag) || isBoldLine(tag, inner), isListItem)

/** How each supported recipe plugin or publisher marks its ingredient groups. */
const READERS: ((html: string) => SectionedLine[])[] = [
  wprmItems,
  tasty('tasty-recipes-ingredients-body'),
  tasty('tasty-recipes-ingredients'),
  // Mediavine Create
  (html) => listItems(html, 'mv-create-ingredients', isTitle, isListItem),
  // Allrecipes, Serious Eats and other Dotdash Meredith sites
  (html) =>
    listItems(
      html,
      'mm-recipes-structured-ingredients',
      (_tag, classes) => classes.includes('mm-recipes-structured-ingredients__list-heading'),
      isListItem,
    ),
]

/** A line reduced to its letters and numbers, for telling whether two are the same ingredient. */
const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/⁄/g, '/')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')

const pairs = (text: string) =>
  new Set(Array.from({ length: text.length - 1 }, (_, i) => text.slice(i, i + 2)))

/** Whether two lines are close enough to be one ingredient written twice. */
function alike(a: string, b: string): boolean {
  const [x, y] = [plain(a), plain(b)]
  if (x === y) return true
  const [first, second] = [pairs(x), pairs(y)]
  const shared = [...first].filter((pair) => second.has(pair)).length
  return (2 * shared) / (first.size + second.size) >= 0.6
}

/**
 * The section of each line, read from the groups marked on the page, or null unless a run of the
 * page's ingredients matches the lines one for one and puts at least one of them in a section.
 */
export function pageSections(lines: string[], html: string): (string | null)[] | null {
  const markup = html.replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/gi, '')
  for (const read of READERS) {
    const items = read(markup)
    for (let start = 0; start + lines.length <= items.length; start++) {
      if (!lines.every((line, i) => alike(line, items[start + i].text))) continue
      const sections = items.slice(start, start + lines.length).map((item) => item.section)
      if (sections.some((section) => section !== null)) return sections
    }
  }
  return null
}
