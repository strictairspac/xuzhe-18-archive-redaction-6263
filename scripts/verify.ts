import { test } from 'node:test'
import assert from 'node:assert/strict'
import { maskText, mergeSpans, renderMask } from '../src/domain/masking'
import { reconcileMarks, relocateMark, selectionToCodePointRange, createManualMark } from '../src/domain/manual'
import { evaluate } from '../src/domain/analysis'
import { publicationCheck, freezeExport } from '../src/domain/publication'
import { createSnapshot } from '../src/core/snapshots'
import type { Item, ManualMark, Parameters } from '../src/core/types'

const baseParameters: Parameters = { contacts: '遮盖', references: '遮盖', keywords: '无', scope: '公开候选' }
const item = (id: string, text: string): Item => ({
  id, name: '测试卷段 ' + id, group: '测试分组', note: '',
  values: { text, volume: '甲卷 01', publication: '公开候选' },
})
const mark = (id: string, text: string, start: number, end: number, extra: Partial<ManualMark> = {}): ManualMark => ({
  id, start, end, excerpt: [...text].slice(start, end).join(''), ...extra,
})

test('规则匹配与重叠区间合并后按等长实心条渲染', () => {
  const text = '电话 000-555-0138 和登记 LM-5821 重叠区'
  const result = maskText(text, [
    { label: '联络号', pattern: /(?<!\d)(?:1\d{10}|\d{3,4}[ -]\d{3,4}[ -]\d{4})(?!\d)/gu },
    { label: '登记码', pattern: /(?<![A-Z0-9])LM-\d{4}(?![A-Z0-9])/gu },
  ], [])
  assert.equal(result.spans.length, 2)
  assert.equal(result.masked, [...'000-555-0138'].length + [...'LM-5821'].length)
  assert.ok(result.output.includes('■'.repeat([...'000-555-0138'].length)))
  assert.ok(!result.output.includes('LM-5821'))
})

test('人工补盖标记作为额外区间并入遮盖，标签保留', () => {
  const text = '阿梅就住在榆桥路十七号'
  const m = mark('m1', text, 0, 2)
  const result = maskText(text, [], [], [{ start: m.start, end: m.end, labels: ['人工补盖'] }])
  assert.deepEqual(result.spans[0], { start: 0, end: 2, labels: ['人工补盖'] })
  assert.equal(result.output, '■■' + text.slice(2))
})

test('浏览器选区的 UTF-16 偏移正确折算为码点区间（含 emoji 代理对）', () => {
  const text = 'a🗂阿梅来件'
  const letters = [...text]
  const anchor = letters.indexOf('阿')
  const focus = letters.indexOf('梅') + 1
  // 按码点累计真实的 UTF-16 长度（代理对占两个码元）
  const utf16 = (codeIndex: number) => letters.slice(0, codeIndex).reduce((sum, letter) => sum + letter.length, 0)
  // 阿字码点下标 2（a、🗂），emoji 是代理对占两个 UTF-16 码元，所以 UTF-16 偏移是 3
  assert.equal(anchor, 2)
  assert.equal(utf16(anchor), 3)
  const range = selectionToCodePointRange(text, utf16(anchor), utf16(focus))
  assert.deepEqual(range, { start: anchor, end: focus })
  assert.equal(createManualMark(text, anchor, focus)?.excerpt, '阿梅')
})

test('改稿后圈选文字唯一出现：选区跟随到新位置，坐标更新', () => {
  const oldText = '阿梅住在桐梅公房传达台'
  const m = mark('m1', oldText, 0, 2) // 阿梅
  const newText = '雨季那天，阿梅住在桐梅公房传达台'
  const relocation = relocateMark(m, newText)
  assert.equal(relocation.status, 'moved')
  if (relocation.status === 'moved') {
    assert.equal([...newText].slice(relocation.start, relocation.end).join(''), '阿梅')
    assert.equal(relocation.start, 5)
  }
  const reconciled = reconcileMarks(oldText, newText, [m])
  assert.equal(reconciled.doubtful, false)
  assert.equal(reconciled.marks[0].start, 5)
  assert.equal(reconciled.marks[0].doubtful, undefined)
})

test('改稿后圈选文字消失：标记存疑，卷段退回复核', () => {
  const oldText = '阿梅住在桐梅公房'
  const m = mark('m1', oldText, 0, 2)
  const newText = '当事人住在桐梅公房'
  const reconciled = reconcileMarks(oldText, newText, [m])
  assert.equal(reconciled.doubtful, true)
  assert.equal(reconciled.marks[0].doubtful, true)
  assert.match(reconciled.marks[0].reason ?? '', /找不到原圈选文字/)
})

test('改稿后圈选文字出现多次：无法唯一找回，标记存疑', () => {
  const oldText = '阿梅住在桐梅公房'
  const m = mark('m1', oldText, 0, 2)
  const newText = '阿梅和阿梅一起去了桐梅公房'
  const relocation = relocateMark(m, newText)
  assert.equal(relocation.status, 'doubtful')
  if (relocation.status === 'doubtful') assert.match(relocation.reason, /出现 2 处/)
})

test('存疑标记不参与遮盖，演算把该卷段标为退回并计入指标', () => {
  const text = '阿梅住在桐梅公房'
  const m = mark('m1', text, 0, 2, { doubtful: true, reason: '存疑' })
  const result = evaluate([item('J1', text)], baseParameters, { J1: [m] })
  const finding = result.findings[0]
  assert.equal(finding.doubtfulCount, 1)
  assert.equal(finding.tone, 'warn')
  assert.equal(finding.detail, text, '存疑选区不应遮盖任何文字')
  assert.equal(result.metrics[3].value, '1')
})

test('人工补盖在演算结果中产出码点区间与人工标签', () => {
  const text = '阿梅就住在榆桥路十七号'
  const m = mark('m1', text, 0, 2)
  const result = evaluate([item('J1', text)], baseParameters, { J1: [m] })
  const finding = result.findings[0]
  assert.ok(finding.spans.some(span => span.start === 0 && span.end === 2 && span.labels.includes('人工补盖')))
  assert.equal(finding.detail.slice(0, 2), '■■')
  assert.equal(finding.source, text)
})

test('演算快照绑定 revision 与卷段 id', () => {
  const items = [item('J1', '阿梅的邮箱 a@b.cn 登记 LM-1205')]
  const snapshot = createSnapshot(items, baseParameters, '常规公开卷', {}, 3)
  assert.equal(snapshot.revision, 3)
  assert.deepEqual(snapshot.itemIds, ['J1'])
})

test('revision 不一致时签发被拒绝：改稿先保存，旧稿签发请求失效', () => {
  const items = [item('J1', '邮箱 a@b.cn 登记 LM-1205')]
  const snapshot = createSnapshot(items, baseParameters, '常规公开卷', {}, 1)
  const reason = publicationCheck(snapshot, { revision: 2, hasReturned: false })
  assert.match(reason, /旧稿/)
  assert.equal(publicationCheck(snapshot, { revision: 1, hasReturned: false }), '')
})

test('存在退回复核卷段时签发被拒绝，其他卷段不受影响', () => {
  const items = [item('J1', '邮箱 a@b.cn 登记 LM-1205'), item('J2', '电话 000-555-0138')]
  const snapshot = createSnapshot(items, baseParameters, '常规公开卷', {}, 1)
  assert.match(publicationCheck(snapshot, { revision: 1, hasReturned: true }), /退回复核/)
})

test('签发冻结：之后规则结果变化，导出仍沿用冻结时的遮盖文字与坐标', () => {
  const items = [item('J1', '邮箱 a@b.cn 登记 LM-1205')]
  const snapshot = createSnapshot(items, baseParameters, '常规公开卷', {}, 1)
  const handoff = { runId: snapshot.id, at: '2026-12-02T09:30:00.000Z', note: '交接' }
  const frozen = freezeExport(snapshot, handoff)
  const frozenText = frozen.preview[0].text
  const frozenIntervals = frozen.preview[0].intervals
  // 模拟后来改稿并重新演算：新快照内容不同，但冻结凭证不变
  const changed = createSnapshot([item('J1', '邮箱 other@new.cn 登记 LM-7777')], baseParameters, '常规公开卷', {}, 2)
  assert.notEqual(changed.result.findings[0].detail, snapshot.result.findings[0].detail)
  assert.equal(frozen.preview[0].text, frozenText)
  assert.equal(frozen.preview[0].intervals, frozenIntervals)
  assert.ok(frozen.preview.every(row => !JSON.stringify(row).includes('a@b.cn')), '导出不得包含被遮盖原文')
})

test('合并与渲染原语对乱序、重叠区间稳定', () => {
  // [1,4) 与 [3,6) 重叠合并，[5,8) 与前者首尾相接继续合并为同一遮盖段
  const spans = mergeSpans([
    { start: 5, end: 8, labels: ['登记码'] },
    { start: 1, end: 4, labels: ['邮箱'] },
    { start: 3, end: 6, labels: ['追加词'] },
  ])
  assert.deepEqual(spans, [
    { start: 1, end: 8, labels: ['邮箱', '追加词', '登记码'] },
  ])
  assert.equal(renderMask('一二三四五六七八', spans), '一■■■■■■■')
  // 仅相邻不重叠（前闭后开边界相等）的两个区间保持独立
  assert.deepEqual(mergeSpans([
    { start: 0, end: 2, labels: ['邮箱'] },
    { start: 2, end: 4, labels: ['登记码'] },
  ]), [
    { start: 0, end: 2, labels: ['邮箱'] },
    { start: 2, end: 4, labels: ['登记码'] },
  ])
})
