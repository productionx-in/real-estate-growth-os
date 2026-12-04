'use client'
// lib/import/pending-file.ts — hands a file picked in Rio's chat to the importer page (same tab, in memory only).
// Rio never reads or writes anything itself: the file goes through the same extraction and review screen.
let pending: File | null = null
export function setPendingImportFile(f: File) { pending = f }
export function takePendingImportFile(): File | null { const f = pending; pending = null; return f }
