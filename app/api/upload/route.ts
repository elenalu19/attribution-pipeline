import { NextResponse } from 'next/server'
import { extractRows, ingestTouchpoints } from '@/lib/ingest'

/**
 * Manual CSV upload from the first-party /upload UI (same-origin).
 * Upserts on touchpoint_id so re-uploading a corrected CSV updates rows
 * instead of wiping the table — and coexists with automated /api/ingest data.
 */
export async function POST(request: Request) {
  const rows = await extractRows(request)
  const result = await ingestTouchpoints(rows)

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status })
  }

  // Response key kept as `inserted` for the existing upload page UI.
  return NextResponse.json({ inserted: result.count })
}
