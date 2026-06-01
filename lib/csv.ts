/** Parse RFC 4180-style CSV into row objects keyed by header names. */
export function parseCsv(text: string): Record<string, string>[] {
  const normalized = text.replace(/^\uFEFF/, '').trim()
  if (!normalized) return []

  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < normalized.length; i++) {
    const char = normalized[i]
    const next = normalized[i + 1]

    if (inQuotes) {
      if (char === '"' && next === '"') {
        field += '"'
        i++
      } else if (char === '"') {
        inQuotes = false
      } else {
        field += char
      }
      continue
    }

    if (char === '"') {
      inQuotes = true
    } else if (char === ',') {
      row.push(field.trim())
      field = ''
    } else if (char === '\r' && next === '\n') {
      row.push(field.trim())
      rows.push(row)
      row = []
      field = ''
      i++
    } else if (char === '\n' || char === '\r') {
      row.push(field.trim())
      rows.push(row)
      row = []
      field = ''
    } else {
      field += char
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim())
    rows.push(row)
  }

  if (rows.length === 0) return []

  const headers = rows[0].map((h) => h.trim())
  return rows
    .slice(1)
    .filter((cells) => cells.some((c) => c.length > 0))
    .map((cells) => {
      const record: Record<string, string> = {}
      headers.forEach((header, i) => {
        record[header] = cells[i] ?? ''
      })
      return record
    })
}

export const TOUCHPOINT_CSV_HEADERS = [
  'touchpoint_id',
  'contact_email',
  'contact_name',
  'company',
  'deal_value',
  'close_date',
  'campaign_name',
  'channel',
  'interaction_type',
  'touchpoint_date',
  'days_before_close',
] as const

export function mapCsvRowToTouchpoint(row: Record<string, string>) {
  return {
    touchpoint_id: row.touchpoint_id,
    contact_email: row.contact_email,
    contact_name: row.contact_name || null,
    company: row.company,
    deal_value: row.deal_value ? Number(row.deal_value) : null,
    close_date: row.close_date || null,
    campaign_name: row.campaign_name,
    channel: row.channel,
    interaction_type: row.interaction_type,
    touchpoint_date: row.touchpoint_date,
    days_before_close:
      row.days_before_close !== undefined && row.days_before_close !== ''
        ? Number(row.days_before_close)
        : null,
  }
}
