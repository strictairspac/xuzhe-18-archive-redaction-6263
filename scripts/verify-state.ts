// 状态机集成验证：用内存版 localStorage 模拟两个标签页的提交时序
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { meta } from '../src/core/workspace'

const storageKey = meta.slug + ':workspace:v1'
const store = new Map<string, string>()
const storage = {
  getItem: (key: string) => store.has(key) ? store.get(key)! : null,
  setItem: (key: string, value: string) => { store.set(key, value) },
  removeItem: (key: string) => { store.delete(key) },
  clear: () => store.clear(),
}
Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
Object.defineProperty(globalThis, 'window', { value: { addEventListener() {}, removeEventListener() {} }, configurable: true })

const { createWorkspace } = await import('../src/core/state')
const { createSnapshot } = await import('../src/core/snapshots')

/** 构造一份绑定到旧 revision 的演算，模拟改稿前生成、改稿后才提交签发的请求 */
function createSnapshotLike(workspace: ReturnType<typeof createWorkspace>, itemId: string, revision: number) {
  const state = workspace.state()
  const item = state.items.find(row => row.id === itemId)!
  const run = createSnapshot([item], { ...baseParameters }, '常规公开卷', state.manualMarks, revision)
  // 直接写入存储；sign 内部会先 pull() 重读，从而看到这份旧版演算
  localStorage.setItem(storageKey, JSON.stringify({ ...state, runs: [run, ...state.runs] }))
  return run
}

function freshWorkspace() {
  store.delete(storageKey)
  return createWorkspace()
}

const baseParameters = { contacts: '遮盖', references: '遮盖', keywords: '无', scope: '公开候选' } as const

function makeItem(id: string, text: string) {
  return { id, name: '卷段 ' + id, group: '分组', note: '', values: { text, volume: '甲卷 01', publication: '公开候选' } }
}

/** 新建记录并返回保存后的完整记录（新记录追加在种子数据之后） */
function createRecord(workspace: ReturnType<typeof createWorkspace>, id: string, text: string) {
  const position = workspace.state().items.length
  assert.equal(workspace.save({ ...makeItem(id, text), id: '' }), '')
  const saved = workspace.state().items[position]
  assert.ok(saved, '新记录应已追加保存')
  return saved
}

test('完整链路：圈选补盖 -> 改稿跟随 -> 确认照旧；旧稿签发被拒；重导沿用冻结版', () => {
  const workspace = freshWorkspace()
  workspace.role('reviewer')

  // 录入员录入一条卷段
  workspace.role('operator')
  const saved = createRecord(workspace, 'J1', '阿珍住在桐梅公房，邮箱 a@b.cn，登记 LM-1205')
  const savedId = saved.id

  // 复核员圈选「阿珍」补盖并确认
  workspace.role('reviewer')
  const text = String(saved.values.text)
  const start = [...text].indexOf('阿')
  const end = start + 2
  assert.equal(workspace.addManualMark(savedId, start, end), '')
  assert.equal(workspace.confirmReview(savedId), '')
  assert.equal(workspace.state().reviews[savedId], 'confirmed')

  // 生成演算并签发（revision 一致，放行）
  assert.equal(workspace.run({ ...baseParameters }, '常规公开卷', [savedId]), '')
  const firstRun = workspace.state().runs[0]
  assert.equal(firstRun.revision, workspace.state().revision)
  assert.equal(workspace.sign(firstRun.id, '交接说明'), '')
  const handoff = workspace.state().handoffs[0]
  assert.ok(handoff.frozen)
  const frozenText = handoff.frozen!.preview[0].text
  assert.ok(!frozenText.includes('阿珍'))
  assert.ok(!frozenText.includes('a@b.cn'))

  // 改稿：把「阿珍」唯一地挪到后面 -> 选区跟随，已确认状态照旧
  workspace.role('operator')
  const moved = { ...saved, values: { ...saved.values, text: '雨季那天，阿珍住在桐梅公房，邮箱 a@b.cn，登记 LM-1205' } }
  assert.equal(workspace.save(moved), '')
  const marksAfter = workspace.state().manualMarks[savedId]
  assert.equal(marksAfter[0].doubtful, undefined)
  assert.equal(marksAfter[0].excerpt, '阿珍')
  assert.equal([...String(moved.values.text)].slice(marksAfter[0].start, marksAfter[0].end).join(''), '阿珍')
  assert.equal(workspace.state().reviews[savedId], 'confirmed', '能唯一找回原处的卷段，确认照旧')

  // 改稿后 revision 已递增：未签发的旧演算签发请求失效并被拒绝
  workspace.role('reviewer')
  assert.equal(workspace.state().revision, firstRun.revision + 1)
  const staleRun = createSnapshotLike(workspace, savedId, firstRun.revision)
  const secondAttempt = workspace.sign(staleRun.id, '旧稿再签')
  assert.match(secondAttempt, /旧稿/)

  // 已签发凭证再次导出：冻结版内容不随后续改稿变化
  assert.equal(handoff.frozen!.preview[0].text, frozenText)

  // 重新演算后可正常签发
  assert.equal(workspace.run({ ...baseParameters }, '常规公开卷', [savedId]), '')
  const freshRun = workspace.state().runs[0]
  assert.equal(freshRun.revision, workspace.state().revision)
  // 同一 run 不能重复签发
  assert.equal(workspace.sign(freshRun.id, '新一轮交接'), '')
  assert.match(workspace.sign(freshRun.id, '重复'), /已签发/)
})

test('存疑路径：圈选文字在改稿后出现多次，卷段单独退回且签发被拦截', () => {
  const workspace = freshWorkspace()
  workspace.role('operator')
  const saved = createRecord(workspace, 'J2', '阿梅住在桐梅公房，邮箱 a@b.cn，登记 LM-1205')
  const id = saved.id

  workspace.role('reviewer')
  const text = String(saved.values.text)
  const start = [...text].indexOf('阿')
  assert.equal(workspace.addManualMark(id, start, start + 2), '')
  assert.equal(workspace.confirmReview(id), '')
  assert.equal(workspace.run({ ...baseParameters }, '常规公开卷', [id]), '')

  // 改稿后「阿梅」出现两次
  workspace.role('operator')
  const duplicated = { ...saved, values: { ...saved.values, text: '阿梅和阿梅住在桐梅公房，邮箱 a@b.cn，登记 LM-1205' } }
  assert.equal(workspace.save(duplicated), '')
  assert.equal(workspace.state().reviews[id], 'returned')
  assert.equal(workspace.state().manualMarks[id][0].doubtful, true)

  // 存疑未处理：新演算也无法签发
  workspace.role('reviewer')
  assert.equal(workspace.run({ ...baseParameters }, '常规公开卷', [id]), '')
  const run = workspace.state().runs[0]
  assert.match(workspace.sign(run.id, '尝试签发'), /退回复核/)

  // 删除存疑标记后解除退回，可以重新圈选并签发
  const markId = workspace.state().manualMarks[id][0].id
  assert.equal(workspace.removeManualMark(id, markId), '')
  assert.notEqual(workspace.state().reviews[id], 'returned')
  assert.equal(workspace.addManualMark(id, 0, 1), '')
  assert.equal(workspace.confirmReview(id), '')
  assert.equal(workspace.run({ ...baseParameters }, '常规公开卷', [id]), '')
  assert.equal(workspace.sign(workspace.state().runs[0].id, '重新交接'), '')
})

test('权限：访客不能演算/圈选/签发，录入员不能圈选签发', () => {
  const workspace = freshWorkspace()
  workspace.role('operator')
  const id = createRecord(workspace, 'J3', '邮箱 a@b.cn 登记 LM-1205').id
  assert.match(workspace.addManualMark(id, 0, 1), /复核员/)
  assert.match(workspace.confirmReview(id), /复核员/)
  assert.match(workspace.sign('x', 'n'), /复核员/)

  workspace.role('reader')
  assert.match(workspace.run({ ...baseParameters }, '常规公开卷', [id]), /访客/)
  assert.match(workspace.addManualMark(id, 0, 1), /复核员/)
})
