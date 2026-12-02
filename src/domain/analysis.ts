import type { Item, ManualMark, Parameters, Result, TextSpan } from '../core/types'
import { maskText, renderMask, type Rule } from './masking'

const manualLabel = '人工补盖'

export function evaluate(items: Item[], parameters: Parameters, manualMarks: Record<string, ManualMark[]> = {}): Result {
  const included = items.filter(item => parameters.scope === '全部' || item.values.publication === parameters.scope)
  const rawKeywords = String(parameters.keywords ?? '').trim()
  const keywords = rawKeywords === '无' ? [] : [...new Set(rawKeywords.split(/[,，、]/u).map(word => word.trim()).filter(Boolean))]
  const rules: Rule[] = []
  if (parameters.contacts === '遮盖') {
    rules.push({label: '邮箱', pattern: /[A-Z0-9._%+-]+@[A-Z0-9](?:[A-Z0-9.-]*[A-Z0-9])?\.[A-Z]{2,}/giu})
    rules.push({label: '联络号', pattern: /(?<!\d)(?:1\d{10}|\d{3,4}[ -]\d{3,4}[ -]\d{4})(?!\d)/gu})
  }
  if (parameters.references === '遮盖') rules.push({label: '登记码', pattern: /(?<![A-Z0-9])LM-\d{4}(?![A-Z0-9])/giu})

  const results = included.map(item => {
    const text = String(item.values.text ?? '')
    const marks = manualMarks[item.id] ?? []
    const active: TextSpan[] = marks.filter(mark => !mark.doubtful).map(mark => ({ start: mark.start, end: mark.end, labels: [manualLabel] }))
    const masked = maskText(text, rules, keywords, active)
    return {
      item,
      text,
      spans: masked.spans,
      output: masked.output,
      masked: masked.masked,
      doubtful: marks.filter(mark => mark.doubtful),
    }
  })
  const total = results.reduce((sum, result) => sum + result.spans.length, 0)
  const characters = results.reduce((sum, result) => sum + result.masked, 0)
  const matched = results.filter(result => result.spans.length).length
  const returned = results.filter(result => result.doubtful.length).length
  return {
    headline: results.length ? `遮盖 ${total} 处，覆盖 ${matched} 段` : '当前范围没有待复核卷段',
    summary: '区间坐标从 1 起算。复核员可在下方原文直接圈选补盖；改稿后能唯一找回原处的选区会自动跟随，存疑卷段单独退回复核。',
    metrics: [
      {label: '本轮预览范围', value: `${results.length} / ${items.length} 段`, detail: String(parameters.scope ?? '未指定')},
      {label: '已盖码点', value: String(characters), detail: '重叠区间的同一个字只计一次'},
      {label: '仍需通读段落', value: String(results.length - matched), detail: '当前规则在这些段里未匹配'},
      {label: '退回复核卷段', value: String(returned), detail: returned ? '存疑选区不参与遮盖，需重新圈选' : '改稿后选区均可唯一映射'},
    ],
    findings: results.map(({item, output, spans, text, doubtful}) => ({
      id: item.id,
      title: item.name,
      detail: output,
      value: spans.length ? spans.map(hit => `${hit.start + 1}–${hit.end} ${hit.labels.join('/')}`).join(' · ') : '未匹配',
      tone: doubtful.length ? 'warn' : spans.length ? 'neutral' : 'good',
      source: text,
      spans,
      doubtfulCount: doubtful.length,
    })),
    plot: {title: '逐卷段遮盖长度', unit: '码点', variant: 'bars', marks: results.map(result => ({label: String(result.item.values.volume), value: result.masked, group: result.item.group}))},
  }
}

/** 仅按给定区间重新渲染遮盖预览（用于签发冻结时复现同一版坐标） */
export function previewWithSpans(text: string, spans: TextSpan[]) {
  return renderMask(text, spans)
}
