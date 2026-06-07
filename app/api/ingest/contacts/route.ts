import { NextResponse } from 'next/server'
import { extractContactRows, ingestContacts, isAuthorized } from '@/lib/ingest'

/**
 * Authenticated webhook for Clay-enriched contact ingestion.
 * Point Clay's HTTP action at:
 *   POST https://<your-app>/api/ingest/contacts
 * with header `x-webhook-secret: <INGEST_SECRET>`
 *
 * Accepts: { contacts: [...] }, bare array, or single object.
 * Upserts on email — safe for Clay re-runs and retries.
 */
export async function GET() {
  return NextResponse.json({ ok: true })
}

export async function POST(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const rows = await extractContactRows(request)
  const result = await ingestContacts(rows)

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status })
  }

  return NextResponse.json({ upserted: result.count })
}
