import { randomUUID } from 'node:crypto'

export interface HistoryEntry {
  id: string
  docName: string
  timestamp: number
  size: number
}

export const MAX_SNAPSHOTS = 50

interface DocBucket {
  entries: HistoryEntry[]
  updates: Map<string, Uint8Array>
}

const histories = new Map<string, DocBucket>()

function bucket(docName: string): DocBucket {
  let b = histories.get(docName)
  if (!b) {
    b = { entries: [], updates: new Map() }
    histories.set(docName, b)
  }
  return b
}

export function recordHistorySnapshot(docName: string, update: Uint8Array): void {
  const b = bucket(docName)
  const id = `${docName}-${Date.now()}-${randomUUID()}`
  b.entries.unshift({ id, docName, timestamp: Date.now(), size: update.byteLength })
  b.updates.set(id, update)
  while (b.entries.length > MAX_SNAPSHOTS) {
    const dropped = b.entries.pop()
    if (dropped) b.updates.delete(dropped.id)
  }
}

export function listHistory(docName: string): HistoryEntry[] {
  return bucket(docName).entries.map(e => ({ ...e }))
}

export function getHistoryUpdate(docName: string, id: string): Uint8Array | undefined {
  return bucket(docName).updates.get(id)
}

export function clearHistory(docName: string): void {
  const b = histories.get(docName)
  if (b) {
    b.entries = []
    b.updates.clear()
  }
}
