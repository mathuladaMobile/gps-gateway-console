import dayjs from 'dayjs'

/** One entry of a v-data-table sort-by model */
export interface SortItem {
  key: string
  order?: boolean | 'asc' | 'desc'
}

export type SortValue = number | string | null | undefined

/** A date-time string as epoch ms; null when missing or invalid */
export function timeValue(v: unknown): number | null {
  if (v == null || v === '') return null
  const d = dayjs(String(v))
  return d.isValid() ? d.valueOf() : null
}

/**
 * Sort rows by the first sort-by entry, using `get` for each cell's sort value.
 * Numbers compare as numbers, text with a numeric-aware compare; blanks go last
 * in both directions. Returns `rows` itself when nothing is sorted.
 */
export function sortRows<T>(
  rows: T[],
  sortBy: SortItem[],
  get: (row: T, key: string) => SortValue,
): T[] {
  const s = sortBy[0]
  if (!s) return rows
  const dir = s.order === 'desc' ? -1 : 1
  return [...rows].sort((a, b) => {
    const x = get(a, s.key)
    const y = get(b, s.key)
    const ex = x == null || x === ''
    const ey = y == null || y === ''
    if (ex || ey) return ex === ey ? 0 : ex ? 1 : -1
    const c =
      typeof x === 'number' && typeof y === 'number'
        ? x - y
        : String(x).localeCompare(String(y), 'th', { numeric: true })
    return dir * c
  })
}
