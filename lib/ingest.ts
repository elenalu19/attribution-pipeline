import { supabase } from '@/lib/supabase'
import { mapCsvRowToTouchpoint, parseCsv } from '@/lib/csv'

// ─── Contacts ────────────────────────────────────────────────────────────────

function pick(row: Record<string, string>, ...keys: string[]): string | null {
  for (const k of keys) {
    const val = row[k]
    if (val !== undefined && val !== '') return val
  }
  return null
}

export function mapContactRow(row: Record<string, string>) {
  return {
    email:               pick(row, 'email', 'Email', 'Email Address'),
    first_name:          pick(row, 'first_name', 'First Name', 'firstname'),
    last_name:           pick(row, 'last_name', 'Last Name', 'lastname'),
    company_name:        pick(row, 'company_name', 'Company Name', 'Company', 'company'),
    job_title:           pick(row, 'job_title', 'Job Title', 'Title'),
    lifecycle_stage:     pick(row, 'lifecycle_stage', 'Lifecycle Stage', 'lifecyclestage'),
    icp_tier:            pick(row, 'icp_tier', 'ICP Tier', 'ICP_Tier'),
    hubspot_contact_id:  pick(row, 'hubspot_contact_id', 'HubSpot Contact ID', 'hs_object_id', 'Contact ID'),
  }
}

/**
 * Normalize request body into raw row records for contacts.
 * Supports: text/csv, { contacts: [...] }, bare array, single object.
 */
export async function extractContactRows(request: Request): Promise<Record<string, string>[]> {
  const contentType = request.headers.get('content-type') ?? ''

  if (contentType.includes('text/csv')) {
    return parseCsv(await request.text())
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return []
  }

  if (body && typeof body === 'object' && Array.isArray((body as any).contacts)) {
    return (body as any).contacts
  }
  if (Array.isArray(body)) return body as Record<string, string>[]
  if (body && typeof body === 'object') return [body as Record<string, string>]
  return []
}

/**
 * Upsert enriched contacts keyed on email.
 * Requires a UNIQUE constraint on contacts.email in Supabase:
 *   ALTER TABLE contacts ADD CONSTRAINT contacts_email_key UNIQUE (email);
 */
export async function ingestContacts(rows: Record<string, string>[]): Promise<IngestResult> {
  const contacts = rows.map(mapContactRow).filter((c) => c.email)

  if (contacts.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'No valid contacts found. Ensure each row has an email field.',
    }
  }

  const { error } = await supabase
    .from('contacts')
    .upsert(contacts, { onConflict: 'email' })

  if (error) return { ok: false, status: 500, error: error.message }
  return { ok: true, count: contacts.length }
}

/**
 * Normalize any supported request body into raw CSV-style row records.
 * Supports:
 *  - `text/csv` body (manual upload / file POST)
 *  - JSON `{ touchpoints: [...] }`
 *  - a bare JSON array `[...]`
 *  - a single JSON object `{...}` (Zapier/Make often send one record per trigger)
 */
export async function extractRows(request: Request): Promise<Record<string, string>[]> {
  const contentType = request.headers.get('content-type') ?? ''

  if (contentType.includes('text/csv')) {
    return parseCsv(await request.text())
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return []
  }

  if (body && typeof body === 'object' && Array.isArray((body as any).touchpoints)) {
    return (body as any).touchpoints
  }
  if (Array.isArray(body)) return body as Record<string, string>[]
  if (body && typeof body === 'object') return [body as Record<string, string>]
  return []
}

export type IngestResult =
  | { ok: true; count: number }
  | { ok: false; status: number; error: string }

/**
 * Map rows → touchpoints, validate required fields, and UPSERT keyed on
 * `touchpoint_id` so repeated automated deliveries update rather than duplicate.
 *
 * Requires a UNIQUE constraint on touchpoints.touchpoint_id in Supabase:
 *   ALTER TABLE touchpoints ADD CONSTRAINT touchpoints_touchpoint_id_key UNIQUE (touchpoint_id);
 */
export async function ingestTouchpoints(rows: Record<string, string>[]): Promise<IngestResult> {
  const touchpoints = rows
    .map(mapCsvRowToTouchpoint)
    .filter((row) => row.touchpoint_id && row.contact_email)

  if (touchpoints.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'No valid touchpoints found. Check headers and required fields (touchpoint_id, contact_email).',
    }
  }

  const { error } = await supabase
    .from('touchpoints')
    .upsert(touchpoints, { onConflict: 'touchpoint_id' })

  if (error) return { ok: false, status: 500, error: error.message }
  return { ok: true, count: touchpoints.length }
}

/**
 * Webhook auth for external sources (Zapier/Make/Clay): require the
 * `x-webhook-secret` header to match the INGEST_SECRET env var.
 * Fails closed if the secret is not configured.
 */
export function isAuthorized(request: Request): boolean {
  const expected = process.env.INGEST_SECRET
  if (!expected) return false
  return request.headers.get('x-webhook-secret') === expected
}
