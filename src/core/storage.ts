import { meta } from './workspace'
import type { ManualMark, ReviewStatus, State } from './types'

const key = meta.slug + ':workspace:v1'

function normalize(data: Partial<State> | null | undefined): State | undefined {
  if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
  if (!['operator', 'reviewer', 'reader'].includes(data.role ?? '')) return
  const manualMarks: Record<string, ManualMark[]> = {}
  if (data.manualMarks && typeof data.manualMarks === 'object') {
    for (const [itemId, marks] of Object.entries(data.manualMarks)) {
      if (Array.isArray(marks)) {
        manualMarks[itemId] = marks.filter(mark => mark && typeof mark.start === 'number' && typeof mark.end === 'number' && typeof mark.excerpt === 'string')
      }
    }
  }
  const reviews: Record<string, ReviewStatus> = {}
  if (data.reviews && typeof data.reviews === 'object') {
    for (const [itemId, status] of Object.entries(data.reviews)) {
      if (status === 'pending' || status === 'confirmed' || status === 'returned') reviews[itemId] = status
    }
  }
  return {
    items: data.items,
    runs: data.runs,
    handoffs: data.handoffs,
    role: data.role as State['role'],
    manualMarks,
    reviews,
    revision: typeof data.revision === 'number' && Number.isFinite(data.revision) ? data.revision : 0,
  }
}

export function readState(): State | undefined {
  try {
    return normalize(JSON.parse(localStorage.getItem(key) ?? 'null'))
  } catch {
    return undefined
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(key, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}

/** 跨标签页同步：另一个标签页保存改稿或签发后，本页立即采用最新状态 */
export function watchStorage(onRemote: (state: State) => void) {
  if (typeof window === 'undefined') return () => {}
  const listener = (event: StorageEvent) => {
    if (event.key !== key) return
    const state = readState()
    if (state) onRemote(state)
  }
  window.addEventListener('storage', listener)
  return () => window.removeEventListener('storage', listener)
}
