import dayjs, { type Dayjs } from 'dayjs'

/** Display format for API date/time values (tables, drawers, Excel export). */
export const DATE_TIME_FORMAT = 'YYYY-MM-DD HH:mm:ss.SSS'
/** Display format for minute-precision datetime-local inputs (range hints). */
export const INPUT_DISPLAY_FORMAT = 'YYYY-MM-DD HH:mm'
const INPUT_FORMAT = 'YYYY-MM-DDTHH:mm'
const API_FORMAT = 'YYYY-MM-DD HH:mm:ss'

/** -> `YYYY-MM-DDTHH:mm` for <input type="datetime-local"> */
export function toInputDate(d: Dayjs | Date = dayjs()) {
  return dayjs(d).format(INPUT_FORMAT)
}

/** datetime-local value -> API format `YYYY-MM-DD HH:mm:ss` */
export function toApiDate(value: string) {
  return dayjs(value).format(API_FORMAT)
}

/** Default [from, to] range ending now. */
export function defaultRange(hours = 1): [string, string] {
  const now = dayjs()
  return [toInputDate(now.subtract(hours, 'hour')), toInputDate(now)]
}

/** Today's whole day: [00:00, 23:59]. */
export function todayRange(): [string, string] {
  const now = dayjs()
  return [toInputDate(now.startOf('day')), toInputDate(now.endOf('day'))]
}

/** Earliest selectable date for a retention like '7D' or '6M'. */
export function retentionMin(retention?: string) {
  const m = retention?.match(/^(\d+)([DM])$/)
  if (!m) return undefined
  return toInputDate(dayjs().subtract(Number(m[1]), m[2] === 'D' ? 'day' : 'month'))
}

/** Longest from–to span allowed per history search. */
export const MAX_RANGE_HOURS = 24

/** Length of a datetime-local range in hours. */
export function rangeHours(from: string, to: string) {
  return dayjs(to).diff(dayjs(from), 'hour', true)
}

// API dates are `YYYY-MM-DD HH:mm:ss` or ISO 8601; only those are reformatted
const API_DATE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/

/** Format an API date/time for display; other values are returned unchanged. */
export function formatDateTime(value: unknown) {
  if (typeof value !== 'string' || !API_DATE.test(value)) return value
  const d = dayjs(value)
  return d.isValid() ? d.format(DATE_TIME_FORMAT) : value
}

/** Table cell text: "-" for null, undefined and empty / blank strings. */
export const orDash = (v: unknown) => (v == null || (typeof v === "string" && !v.trim()) ? "-" : v)

/** Column keys that hold date/time values (recordTime, updatedAt, lastsentAt, utcTs, created_at...). */
export const isDateKey = (key: string) => /(Time|At|Date|Ts)$/.test(key) || /^(time|date)$|_(time|at|date|ts)$/i.test(key)

/** Build data-table headers from the keys of the first item (for schemaless responses). */
export function headersFrom(items: Record<string, unknown>[]) {
  return Object.keys(items[0] ?? {}).map((key) => ({ title: key, key }))
}

/**
 * Excel columns for every field the API sends: the known columns first (with
 * their titles), then any other field, titled by its key, in the order it first appears.
 */
export function exportColumns(known: { title: string; key: string }[], items: Record<string, unknown>[]) {
  const keys = new Set<string>()
  for (const r of items) for (const k of Object.keys(r)) keys.add(k)
  const present = known.filter((h) => keys.has(h.key))
  const presentKeys = new Set(present.map((h) => h.key))
  return [
    ...present,
    ...[...keys].filter((k) => !presentKeys.has(k)).map((k) => ({ title: k, key: k })),
  ]
}

function excelCell(v: unknown) {
  if (v == null) return ''
  if (typeof v === 'number' || typeof v === 'boolean') return v
  return typeof v === 'object' ? JSON.stringify(v) : String(v)
}

export interface ExcelOptions<T> {
  /** Fill color (#RRGGBB) for a whole row, e.g. to highlight delayed rows; undefined = no fill */
  rowColor?: (item: T) => string | undefined
}

export async function downloadExcel<T extends Record<string, unknown>>(
  filename: string,
  headers: { title: string; key: string }[],
  items: T[],
  opts: ExcelOptions<T> = {},
) {
  // Loaded on demand to keep the xlsx writer out of the main bundle
  const { default: writeExcelFile } = await import('write-excel-file/browser')
  const values = items.map((i) => headers.map((h) => excelCell(isDateKey(h.key) ? formatDateTime(i[h.key]) : i[h.key])))
  const rows = values.map((r, n) => {
    const fill = opts.rowColor?.(items[n])
    return fill ? r.map((value) => ({ value, backgroundColor: fill })) : r
  })
  const header = headers.map((h) => ({ value: h.title, fontWeight: 'bold' as const }))
  // Fit column widths to the longest value (min 10, max 60)
  const columns = headers.map((h, c) => ({
    width: Math.min(60, values.reduce((max, r) => Math.max(max, String(r[c]).length + 2), Math.max(10, h.title.length + 2))),
  }))
  await writeExcelFile([header, ...rows], { sheet: 'Sheet1', columns, stickyRowsCount: 1 }).toFile(filename)
}
