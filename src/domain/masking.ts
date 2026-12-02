import type { TextSpan } from '../core/types'

export type Rule = { label: string; pattern: RegExp }

function toCodePoints(text: string) {
  const letters = [...text]
  const offsets = new Map<number, number>()
  let utf16 = 0
  for (const [index, letter] of letters.entries()) {
    offsets.set(utf16, index)
    utf16 += letter.length
  }
  offsets.set(utf16, letters.length)
  return { letters, offsets }
}

/** 按起点排序并合并重叠区间，合并后保留两侧的全部标签 */
export function mergeSpans(spans: TextSpan[]): TextSpan[] {
  const merged: TextSpan[] = []
  for (const hit of [...spans].sort((a, b) => a.start - b.start || b.end - a.end)) {
    const previous = merged[merged.length - 1]
    if (previous && hit.start < previous.end) {
      previous.end = Math.max(previous.end, hit.end)
      previous.labels = [...new Set([...previous.labels, ...hit.labels])]
    } else {
      merged.push({ start: hit.start, end: hit.end, labels: [...hit.labels] })
    }
  }
  return merged
}

/** 按码点区间把原文替换成等长实心条 */
export function renderMask(text: string, spans: TextSpan[]) {
  const letters = [...text]
  const parts: string[] = []
  let cursor = 0
  for (const hit of spans) {
    parts.push(letters.slice(cursor, hit.start).join(''), '■'.repeat(hit.end - hit.start))
    cursor = hit.end
  }
  parts.push(letters.slice(cursor).join(''))
  return parts.join('')
}

export function maskText(text: string, rules: Rule[], keywords: string[], extra: TextSpan[] = []) {
  const { letters, offsets } = toCodePoints(text)
  const hits: TextSpan[] = []
  const add = (start: number, size: number, label: string) => {
    const from = offsets.get(start)
    const end = offsets.get(start + size)
    if (from !== undefined && end !== undefined && end > from) hits.push({ start: from, end, labels: [label] })
  }
  for (const rule of rules) {
    for (const match of text.matchAll(rule.pattern)) add(match.index ?? 0, match[0].length, rule.label)
  }
  for (const keyword of keywords) {
    let start = text.indexOf(keyword)
    while (start >= 0) {
      add(start, keyword.length, '追加词')
      start = text.indexOf(keyword, start + 1)
    }
  }
  for (const span of extra) {
    const start = Math.max(0, Math.min(span.start, letters.length))
    const end = Math.max(0, Math.min(span.end, letters.length))
    if (end > start) hits.push({ start, end, labels: [...span.labels] })
  }

  const merged = mergeSpans(hits)
  return { output: renderMask(text, merged), spans: merged, masked: merged.reduce((count, hit) => count + hit.end - hit.start, 0) }
}
