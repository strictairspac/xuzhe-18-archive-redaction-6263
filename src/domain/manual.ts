import type { ManualMark } from '../core/types'

/**
 * 把浏览器选区（UTF-16 偏移）折算成 Unicode 码点偏移，区间为从 0 起算的半开区间。
 * 选区锚点方向不限，统一按较小位置在前折算。
 */
export function selectionToCodePointRange(text: string, anchorUTF16: number, focusUTF16: number) {
  const letters = [...text]
  const utf16ToCode = new Map<number, number>()
  let utf16 = 0
  for (const [index, letter] of letters.entries()) {
    utf16ToCode.set(utf16, index)
    utf16 += letter.length
  }
  utf16ToCode.set(utf16, letters.length)
  const lo = Math.min(anchorUTF16, focusUTF16)
  const hi = Math.max(anchorUTF16, focusUTF16)
  const start = utf16ToCode.get(lo)
  const end = utf16ToCode.get(hi)
  if (start === undefined || end === undefined || end <= start) return
  return { start, end }
}

export function createManualMark(text: string, start: number, end: number): ManualMark | undefined {
  const letters = [...text]
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > letters.length || end <= start) return
  return { id: crypto.randomUUID(), start, end, excerpt: letters.slice(start, end).join('') }
}

type Relocation =
  | { status: 'moved'; start: number; end: number }
  | { status: 'doubtful'; reason: string }

/**
 * 卷段改稿后重定位人工选区：
 * - 圈选原文在新稿中恰好出现一次 -> 唯一找回原处，选区跟到新位置
 * - 一次都找不到 / 出现多次 -> 位置存疑，该卷段退回复核
 */
export function relocateMark(previous: ManualMark, nextText: string): Relocation {
  const letters = [...nextText]
  // 码点下标 -> UTF-16 偏移，保证代理对不被错算
  const codePointAtUTF16: number[] = []
  let cursor = 0
  for (const letter of letters) {
    codePointAtUTF16.push(cursor)
    cursor += letter.length
  }
  const matches: number[] = []
  let index = nextText.indexOf(previous.excerpt)
  while (index >= 0) {
    matches.push(codePointAtUTF16[index])
    index = nextText.indexOf(previous.excerpt, index + Math.max(1, previous.excerpt.length))
  }
  if (matches.length === 1) {
    const start = matches[0]
    return { status: 'moved', start, end: start + [...previous.excerpt].length }
  }
  if (!matches.length) {
    return { status: 'doubtful', reason: `改稿后找不到原圈选文字「${previous.excerpt}」，请复核员重新圈选。` }
  }
  return { status: 'doubtful', reason: `原圈选文字「${previous.excerpt}」在改稿后出现 ${matches.length} 处，无法唯一找回原处。` }
}

/** 保存修改后的卷段：重定位该卷段的全部人工选区，并给出新的复核状态 */
export function reconcileMarks(previousText: string, nextText: string, marks: ManualMark[]) {
  const unchanged = previousText === nextText
  const nextMarks: ManualMark[] = []
  let doubtful = false
  for (const mark of marks) {
    if (unchanged) {
      nextMarks.push({ ...mark })
      if (mark.doubtful) doubtful = true
      continue
    }
    const relocation = relocateMark(mark, nextText)
    if (relocation.status === 'moved') {
      nextMarks.push({ ...mark, start: relocation.start, end: relocation.end, doubtful: undefined, reason: undefined })
    } else {
      doubtful = true
      nextMarks.push({ ...mark, doubtful: true, reason: relocation.reason })
    }
  }
  return { marks: nextMarks, doubtful }
}
