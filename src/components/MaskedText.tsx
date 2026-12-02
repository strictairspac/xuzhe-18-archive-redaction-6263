import { useRef } from 'react'
import type { ManualMark, TextSpan } from '../core/types'
import { selectionToCodePointRange } from '../domain/manual'

type Segment = { start: number; end: number; kind: 'text' | 'mask' | 'manual'; label: string; markId?: string }

function buildSegments(source: string, spans: TextSpan[], marks: ManualMark[]): Segment[] {
  const letters = [...source]
  const autoAt: (string | null)[] = new Array(letters.length).fill(null)
  for (const span of spans) {
    for (let i = span.start; i < Math.min(span.end, letters.length); i++) autoAt[i] = span.labels.join('/')
  }
  const manualAt: (ManualMark | null)[] = new Array(letters.length).fill(null)
  for (const mark of marks) {
    if (mark.doubtful) continue
    for (let i = mark.start; i < Math.min(mark.end, letters.length); i++) manualAt[i] = mark
  }
  const segments: Segment[] = []
  let i = 0
  while (i < letters.length) {
    const mark = manualAt[i]
    const key = mark ? 'manual:' + mark.id : autoAt[i] ? 'mask' : 'text'
    const start = i
    let autoTouched = false
    while (i < letters.length) {
      const currentMark = manualAt[i]
      const currentKey = currentMark ? 'manual:' + currentMark.id : autoAt[i] ? 'mask' : 'text'
      if (currentKey !== key) break
      if (autoAt[i]) autoTouched = true
      i++
    }
    const label = mark ? (autoTouched ? '人工补盖 · 规则遮盖' : '人工补盖') : (autoAt[start] ?? '')
    segments.push({ start, end: i, kind: mark ? 'manual' : key === 'mask' ? 'mask' : 'text', label, markId: mark?.id })
  }
  return segments
}

const utf16Offsets = (text: string) => {
  const offsets: number[] = []
  let cursor = 0
  for (const letter of [...text]) {
    offsets.push(cursor)
    cursor += letter.length
  }
  return offsets
}

type Props = {
  source: string
  spans: TextSpan[]
  marks: ManualMark[]
  reviewer: boolean
  onMark: (start: number, end: number) => void
  onRemoveMark: (markId: string) => void
}

export default function MaskedText({ source, spans, marks, reviewer, onMark, onRemoveMark }: Props) {
  const layer = useRef<HTMLDivElement>(null)
  const letters = [...source]
  const segments = buildSegments(source, spans, marks.filter(mark => !mark.doubtful))
  const doubtful = marks.filter(mark => mark.doubtful)
  const offsets = utf16Offsets(source)

  function capture() {
    if (!reviewer) return
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return
    const anchorChar = (selection.anchorNode?.nodeType === Node.ELEMENT_NODE
      ? selection.anchorNode as Element
      : selection.anchorNode?.parentElement ?? null)?.closest('[data-code]')
    const focusChar = (selection.focusNode?.nodeType === Node.ELEMENT_NODE
      ? selection.focusNode as Element
      : selection.focusNode?.parentElement ?? null)?.closest('[data-code]')
    if (!anchorChar || !focusChar || !layer.current?.contains(anchorChar) || !layer.current.contains(focusChar)) {
      selection.removeAllRanges()
      return
    }
    const anchorCode = Number(anchorChar.getAttribute('data-code'))
    const focusCode = Number(focusChar.getAttribute('data-code'))
    const range = selectionToCodePointRange(
      source,
      offsets[anchorCode] + selection.anchorOffset,
      offsets[focusCode] + selection.focusOffset,
    )
    selection.removeAllRanges()
    if (range) onMark(range.start, range.end)
  }

  return <div className="mask-layer">
    <div ref={layer} className={'mask-text' + (reviewer ? ' selectable' : '')}
      onMouseUp={capture} onTouchEnd={capture}
      role={reviewer ? 'textbox' : undefined}
      aria-label={reviewer ? '原文，拖动或长按圈选需要补盖的文字' : '原文'}>
      {segments.map((segment, index) => {
        const codeChars = letters.slice(segment.start, segment.end).map((letter, offset) => {
          const code = segment.start + offset
          return <span className="mask-char" data-code={code} key={code}>{segment.kind === 'mask' ? '■' : letter}</span>
        })
        if (segment.kind === 'text') return <span key={index}>{codeChars}</span>
        if (segment.kind === 'manual') {
          return <span key={index} className="mask-seg mask-manual" title={segment.label} aria-label={'人工补盖：' + segment.label}>
            {codeChars}
            {reviewer && <button type="button" className="mask-clear" aria-label="撤销这段人工补盖"
              onClick={() => segment.markId && onRemoveMark(segment.markId)}>×</button>}
          </span>
        }
        return <span key={index} className="mask-seg mask-auto" title={segment.label} aria-label={'规则遮盖：' + segment.label}>{codeChars}</span>
      })}
    </div>
    {reviewer && <p className="mask-hint">在原文上拖动圈选只有馆员认得的称呼，松开即补盖；误选可点人工遮盖上的 × 撤销。</p>}
    {doubtful.length > 0 && <ul className="doubtful-list">
      {doubtful.map(mark => <li key={mark.id}>
        <div><strong>位置存疑，已退回复核：</strong><code>「{mark.excerpt}」</code><br /><small>{mark.reason}</small></div>
        {reviewer && <button type="button" className="mask-clear doubtful-clear" onClick={() => onRemoveMark(mark.id)}>删除存疑标记后重新圈选</button>}
      </li>)}
    </ul>}
  </div>
}
