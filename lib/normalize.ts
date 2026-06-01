/**
 * Join-key normalization. Attribution stitches a deal's journey together by
 * matching touchpoints to deals on company name and contacts on email. Raw
 * string matching silently splits journeys ("Acme Corp" vs "Acme, Inc.") and
 * corrupts every downstream model, so both sides must be normalized identically.
 */

// Trailing legal-entity tokens to drop so "Acme Inc" === "Acme".
const COMPANY_SUFFIXES = new Set([
  'inc', 'llc', 'ltd', 'limited', 'corp', 'corporation', 'co', 'company',
  'plc', 'gmbh', 'llp', 'lp', 'pllc', 'pc', 'sa', 'ag', 'nv', 'bv', 'srl',
  'holdings', 'group', 'partners',
])

/** Canonical form of a company name for joining (lowercased, de-suffixed). */
export function normalizeCompany(raw: string | null | undefined): string {
  if (!raw) return ''
  // Replace punctuation with spaces, lowercase, collapse whitespace.
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  if (!cleaned) return ''

  let tokens = cleaned.split(/\s+/)
  if (tokens[0] === 'the') tokens = tokens.slice(1)
  // Strip one or more trailing legal suffixes ("Foo Group Holdings" -> "foo").
  while (tokens.length > 1 && COMPANY_SUFFIXES.has(tokens[tokens.length - 1])) {
    tokens = tokens.slice(0, -1)
  }
  return tokens.join(' ')
}

/** Canonical form of an email for joining (trimmed, lowercased). */
export function normalizeEmail(raw: string | null | undefined): string {
  return (raw ?? '').trim().toLowerCase()
}
