import { publicationCheck, freezeExport } from '../domain/publication'
import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { reconcileMarks } from '../domain/manual'
import { readState, writeState, watchStorage } from './storage'
import { createSnapshot } from './snapshots'
import { validateFields } from './validation'
import type { Item, ManualMark, Parameters, Role, State } from './types'

export function createWorkspace() {
  let current: State = readState() ?? {
    items: structuredClone(seedRecords),
    runs: [],
    handoffs: [],
    role: 'operator',
    manualMarks: {},
    reviews: {},
    revision: 0,
  }
  const observers = new Set<() => void>()

  function emit() {
    for (const refresh of observers) refresh()
  }

  function adopt(next: State) {
    current = next
    emit()
  }

  // 另一个标签页的改动（改稿先保存、已签发等）通过 storage 事件同步进来
  if (typeof window !== 'undefined') {
    watchStorage(remote => { if (JSON.stringify(remote) !== JSON.stringify(current)) adopt(remote) })
  }

  function commit(next: State) {
    const error = writeState(next)
    if (!error) adopt(next)
    return error
  }

  /** 签发等关键操作前，主动重读一次存储，覆盖两个标签页几乎同时提交的时序 */
  function pull() {
    const latest = readState()
    if (latest) current = latest
  }

  function bump(next: Omit<State, 'revision'>): State {
    return { ...next, revision: current.revision + 1 }
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error

      if (!item.id) {
        const created = { ...item, id: crypto.randomUUID() }
        return commit(bump({ ...current, items: [...current.items, created] }))
      }

      const existing = current.items.find(row => row.id === item.id)
      const previousText = existing ? String(existing.values.text ?? '') : ''
      const nextText = String(item.values.text ?? '')
      const previousMarks = current.manualMarks[item.id] ?? []
      const { marks, doubtful } = reconcileMarks(previousText, nextText, previousMarks)

      const manualMarks = { ...current.manualMarks, [item.id]: marks }
      const previousReview = current.reviews[item.id]
      // 文本改动后：存疑卷段单独退回；选区能唯一跟随或没有人工选区的卷段，已确认状态照旧
      const review = previousText === nextText
        ? previousReview
        : doubtful
          ? 'returned'
          : previousReview === 'confirmed'
            ? 'confirmed'
            : 'pending'
      const reviews = { ...current.reviews, [item.id]: review }

      return commit(bump({
        ...current,
        items: current.items.map(row => row.id === item.id ? item : row),
        manualMarks,
        reviews,
      }))
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const manualMarks = { ...current.manualMarks }
      const reviews = { ...current.reviews }
      delete manualMarks[id]
      delete reviews[id]
      return commit(bump({ ...current, items: current.items.filter(item => item.id !== id), manualMarks, reviews }))
    },
    addManualMark(itemId: string, start: number, end: number) {
      if (current.role !== 'reviewer') return '请切换到复核员后圈选补盖。'
      const item = current.items.find(row => row.id === itemId)
      if (!item) return '这条卷段已经不存在。'
      const text = String(item.values.text ?? '')
      const codePointCount = [...text].length
      if (start < 0 || end > codePointCount || end <= start) return '请在原文上圈选有效的遮盖范围。'
      const mark: ManualMark = { id: crypto.randomUUID(), start, end, excerpt: [...text].slice(start, end).join('') }
      const marks = [...(current.manualMarks[itemId] ?? []), mark]
      return commit(bump({ ...current, manualMarks: { ...current.manualMarks, [itemId]: marks } }))
    },
    removeManualMark(itemId: string, markId: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后调整圈选。'
      const marks = (current.manualMarks[itemId] ?? []).filter(mark => mark.id !== markId)
      const manualMarks = { ...current.manualMarks, [itemId]: marks }
      const stillDoubtful = marks.some(mark => mark.doubtful)
      const reviews = { ...current.reviews }
      if (!stillDoubtful && reviews[itemId] === 'returned') reviews[itemId] = 'pending'
      return commit(bump({ ...current, manualMarks, reviews }))
    },
    confirmReview(itemId: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后确认卷段。'
      const doubtful = (current.manualMarks[itemId] ?? []).some(mark => mark.doubtful)
      if (doubtful) return '该卷段仍有位置存疑的选区，请先重新圈选或删除存疑标记。'
      return commit(bump({ ...current, reviews: { ...current.reviews, [itemId]: 'confirmed' } }))
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run = createSnapshot(items, parameters, scenario, current.manualMarks, current.revision)
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和规则。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      pull()
      const run = current.runs.find(row => row.id === runId)
      if (!run) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const hasReturned = run.itemIds.some(id => {
        if (current.reviews[id] === 'returned') return true
        return (current.manualMarks[id] ?? []).some(mark => mark.doubtful)
      })
      const blocked = publicationCheck(run, { revision: current.revision, hasReturned })
      if (blocked) return blocked
      const handoffBase = { runId, at: new Date().toISOString(), note: note.trim() }
      const handoff = { ...handoffBase, frozen: freezeExport(run, handoffBase) }
      return commit({ ...current, handoffs: [handoff, ...current.handoffs] })
    },
  }
}

export const workspace = createWorkspace()
