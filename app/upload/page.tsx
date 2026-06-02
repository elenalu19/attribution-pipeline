'use client'

declare global {
  interface Window {
    pendo?: { track: (event: string, properties?: Record<string, unknown>) => void }
  }
}

import { useState } from 'react'
import { useRouter } from 'next/navigation'

export default function UploadPage() {
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState<{ inserted: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  const handleUpload = async () => {
    if (!file) return
  
    setUploading(true)
    setError(null)
    setResult(null)
  
    try {
      const text = await file.text()
      const lines = text.trim().split('\n')
      const headers = lines[0].split(',').map(h => h.trim())
  
      const rows = lines.slice(1).map(line => {
        const values = line.split(',').map(v => v.trim())
        const row: Record<string, any> = {}
        headers.forEach((h, i) => {
          row[h] = values[i] || null
        })
        return row
      }).filter(row => row.touchpoint_id && row.contact_email)
  
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ touchpoints: rows }),
      })
  
      const data = await res.json()
  
      if (!res.ok) {
        const errorMessage = data.error || 'Upload failed'
        setError(errorMessage)

        // Pendo Track: csv_upload_failed (server error)
        if (typeof window !== 'undefined' && window.pendo) {
          window.pendo.track('csv_upload_failed', {
            fileName: file.name,
            fileSize: file.size,
            errorMessage: errorMessage.substring(0, 100),
            rowCount: lines.length - 1,
            validRowCount: rows.length,
          })
        }
      } else {
        setResult(data)

        // Pendo Track: csv_upload_completed
        if (typeof window !== 'undefined' && window.pendo) {
          window.pendo.track('csv_upload_completed', {
            fileName: file.name,
            fileSize: file.size,
            rowCount: lines.length - 1,
            validRowCount: rows.length,
            insertedCount: data.inserted,
          })
        }
      }
    } catch (err: any) {
      setError(err.message)

      // Pendo Track: csv_upload_failed (client/network error)
      if (typeof window !== 'undefined' && window.pendo) {
        window.pendo.track('csv_upload_failed', {
          fileName: file.name,
          fileSize: file.size,
          errorMessage: (err.message || 'Unknown error').substring(0, 100),
          rowCount: 0,
          validRowCount: 0,
        })
      }
    } finally {
      setUploading(false)
    }
  }
  return (
    <div className="min-h-screen bg-gray-950 text-white p-8">

      {/* Header */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-white mb-1">
          Upload Touchpoint Data
        </h1>
        <p className="text-gray-400">
          Import campaign touchpoint CSV to run attribution analysis
        </p>
      </div>

      {/* Instructions */}
      <div className="bg-gray-900 rounded-xl border border-gray-800 p-6 mb-6">
        <h2 className="text-lg font-semibold mb-3">Required CSV Format</h2>
        <p className="text-gray-400 text-sm mb-4">
          Your CSV must include these column headers exactly:
        </p>
        <div className="bg-gray-950 rounded-lg p-4 font-mono text-xs text-green-400 overflow-x-auto">
          touchpoint_id, contact_email, contact_name, company, deal_value, close_date, campaign_name, channel, interaction_type, touchpoint_date, days_before_close
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          {[
            { field: 'touchpoint_id', example: 'TP0001' },
            { field: 'contact_email', example: 'jane@company.com' },
            { field: 'company', example: 'Acme Corp' },
            { field: 'deal_value', example: '50000' },
            { field: 'campaign_name', example: 'Q3 LinkedIn Campaign' },
            { field: 'channel', example: 'LinkedIn Ad' },
            { field: 'interaction_type', example: 'Ad Click' },
            { field: 'touchpoint_date', example: '2024-09-15' },
          ].map(({ field, example }) => (
            <div key={field} className="flex gap-2 text-sm">
              <span className="text-purple-400 font-mono">{field}:</span>
              <span className="text-gray-400">{example}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Upload Area */}
      <div className="bg-gray-900 rounded-xl border border-gray-800 p-6 mb-6">
        <h2 className="text-lg font-semibold mb-4">Select File</h2>

        <div
          className="border-2 border-dashed border-gray-700 rounded-xl p-10 
                     text-center cursor-pointer hover:border-purple-500 transition-colors"
          onClick={() => document.getElementById('fileInput')?.click()}
        >
          <div className="text-4xl mb-3">📂</div>
          {file ? (
            <div>
              <p className="text-white font-medium">{file.name}</p>
              <p className="text-gray-400 text-sm mt-1">
                {(file.size / 1024).toFixed(1)} KB
              </p>
            </div>
          ) : (
            <div>
              <p className="text-gray-300 font-medium">Click to select a CSV file</p>
              <p className="text-gray-500 text-sm mt-1">or drag and drop</p>
            </div>
          )}
          <input
            id="fileInput"
            type="file"
            accept=".csv"
            className="hidden"
            onChange={e => setFile(e.target.files?.[0] || null)}
          />
        </div>

        {file && (
          <button
            onClick={handleUpload}
            disabled={uploading}
            className="mt-4 w-full bg-purple-600 hover:bg-purple-700 
                       disabled:bg-purple-900 disabled:text-purple-400
                       text-white font-medium py-3 rounded-lg transition-colors"
          >
            {uploading ? 'Uploading...' : 'Upload & Process'}
          </button>
        )}
      </div>

      {/* Result */}
      {result && (
        <div className="bg-green-950 border border-green-800 rounded-xl p-6 mb-6">
          <h3 className="text-green-400 font-semibold mb-1">Upload Successful</h3>
          <p className="text-green-300 text-sm">
            {result.inserted} touchpoints imported successfully.
          </p>
          <button
            onClick={() => router.push('/')}
            className="mt-4 bg-green-700 hover:bg-green-600 text-white 
                       text-sm font-medium px-4 py-2 rounded-lg transition-colors"
          >
            View Dashboard →
          </button>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="bg-red-950 border border-red-800 rounded-xl p-6 mb-6">
          <h3 className="text-red-400 font-semibold mb-1">Upload Failed</h3>
          <p className="text-red-300 text-sm">{error}</p>
        </div>
      )}

      {/* Back link */}
      <button
        onClick={() => router.push('/')}
        className="text-gray-500 hover:text-gray-300 text-sm transition-colors"
      >
        ← Back to Dashboard
      </button>

    </div>
  )
}