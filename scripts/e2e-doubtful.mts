// 端到端补充：改稿后圈选文字出现多次 -> 位置存疑 -> 卷段单独退回 -> 签发被拦截 -> 重新圈选后放行
const base = 'http://127.0.0.1:5199'
const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json()
const page = tabs.find((t: any) => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let seq = 0
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>()
const logs: string[] = []
function send(method: string, params: Record<string, unknown> = {}) {
  const id = ++seq
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })) })
}
await new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = reject })
ws.onmessage = event => {
  const message = JSON.parse(event.data as string)
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id)!
    pending.delete(message.id)
    message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result)
  }
  if (message.method === 'Runtime.exceptionThrown') logs.push(message.params.exceptionDetails.text)
}
await send('Runtime.enable'); await send('Page.enable')
async function evaluate<T>(expression: string): Promise<T> {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }) as any
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
  return result.result.value as T
}
async function navigate(path: string) { await send('Page.navigate', { url: base + path }); await new Promise(r => setTimeout(r, 600)) }
const results: { name: string; ok: boolean; detail?: string }[] = []
const check = (name: string, ok: boolean, detail = '') => { results.push({ name, ok, detail }); if (!ok) console.error('FAIL', name, detail) }

try {
  await navigate('/workbench'); await evaluate(`localStorage.clear()`); await navigate('/workbench')
  const setRole = (role: string) => evaluate(`document.querySelector('.switch-role select').value='${role}'; document.querySelector('.switch-role select').dispatchEvent(new Event('change',{bubbles:true}))`)

  // 录入员演算一次，保证工作区有 run
  await setRole('operator'); await new Promise(r => setTimeout(r, 150))
  await evaluate(`document.querySelector('form button.primary').click()`); await new Promise(r => setTimeout(r, 300))

  // 复核员在 J01 圈选两个稳定汉字（跳过开头的 emoji 与空格）
  await setRole('reviewer'); await new Promise(r => setTimeout(r, 150))
  await evaluate(`(() => {
    const layer = document.querySelector('.mask-text.selectable');
    const chars = layer.querySelectorAll('[data-code]');
    const range = document.createRange();
    range.setStart(chars[2].firstChild, 0); range.setEnd(chars[3].firstChild, 1);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    layer.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  })()`)
  await new Promise(r => setTimeout(r, 200))
  const excerpt = await evaluate<string>(`JSON.parse(localStorage.getItem('xuzhe-18-archive-redaction:workspace:v1')).manualMarks.J01[0].excerpt`)
  check('圈选原文已记录', /^[一-鿿]{2}$/.test(excerpt), JSON.stringify(excerpt))

  // 录入员改稿：把圈选的两个字在开头再复制一份，制造两处命中
  await navigate('/records'); await setRole('operator'); await new Promise(r => setTimeout(r, 150))
  await evaluate(`document.querySelector('table tbody button').click()`); await new Promise(r => setTimeout(r, 250))
  const outcome = await evaluate<string>(`(() => {
    const state0 = JSON.parse(localStorage.getItem('xuzhe-18-archive-redaction:workspace:v1'));
    const target = state0.items.find(i => i.id === 'J01');
    const input = [...document.querySelectorAll('.edit-sheet input')].find(el => el.value === target.values.text);
    if (!input) return 'missing';
    const dup = state0.manualMarks.J01[0].excerpt;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, dup + target.values.text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    [...document.querySelectorAll('.edit-sheet button')].find(b => b.textContent.includes('保存记录')).click();
    return 'saved';
  })()`)
  check('制造重复命中的改稿已保存', outcome === 'saved', outcome)
  await new Promise(r => setTimeout(r, 250))
  const doubtful = await evaluate<any>(`(() => { const s = JSON.parse(localStorage.getItem('xuzhe-18-archive-redaction:workspace:v1')); return { mark: s.manualMarks.J01[0], review: s.reviews.J01 } })()`)
  check('选区标记为存疑并给出原因', doubtful.mark.doubtful === true && /出现 2 处/.test(doubtful.mark.reason), JSON.stringify(doubtful.mark))
  check('该卷段单独退回复核', doubtful.review === 'returned', doubtful.review)

  // 预演页出现存疑提示，且存疑选区不参与遮盖
  await navigate('/workbench'); await setRole('reviewer'); await new Promise(r => setTimeout(r, 200))
  const ui = await evaluate<any>(`(() => ({
    doubtfulCards: document.querySelectorAll('.doubtful-list li').length,
    bannerText: [...document.querySelectorAll('.doubtful-list small')].map(el => el.textContent).join(' '),
    returnedPill: [...document.querySelectorAll('.pill')].some(el => el.textContent.includes('退回复核')),
  }))()`)
  check('预演页展示存疑退回提示', ui.doubtfulCards >= 1 && ui.returnedPill, JSON.stringify(ui))

  // 重新演算后，交接页签发应被拦截
  await evaluate(`document.querySelector('form button.primary').click()`); await new Promise(r => setTimeout(r, 300))
  await navigate('/handoff'); await new Promise(r => setTimeout(r, 250))
  const blocked = await evaluate<string>(`[...document.querySelectorAll('.feedback')].map(el => el.textContent).join(' | ')`)
  check('存疑未处理时签发被拦截', /退回复核/.test(blocked), blocked.slice(0, 120))

  // 删除存疑标记 -> 状态解除退回 -> 重新圈选 -> 确认 -> 可签发
  await navigate('/workbench'); await new Promise(r => setTimeout(r, 200))
  await evaluate(`document.querySelector('.doubtful-clear').click()`); await new Promise(r => setTimeout(r, 200))
  const cleared = await evaluate<string>(`JSON.parse(localStorage.getItem('xuzhe-18-archive-redaction:workspace:v1')).reviews.J01`)
  check('删除存疑标记后解除退回', cleared !== 'returned', cleared)
  await evaluate(`(() => {
    const layer = document.querySelector('.mask-text.selectable');
    const chars = layer.querySelectorAll('[data-code]');
    const range = document.createRange();
    range.setStart(chars[2].firstChild, 0); range.setEnd(chars[3].firstChild, 1);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    layer.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  })()`)
  await new Promise(r => setTimeout(r, 200))
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('确认本卷段')).click()`)
  await new Promise(r => setTimeout(r, 200))
  await evaluate(`document.querySelector('form button.primary').click()`); await new Promise(r => setTimeout(r, 300))
  await navigate('/handoff'); await new Promise(r => setTimeout(r, 250))
  const signEnabled = await evaluate<boolean>(`![...document.querySelectorAll('button')].find(b => b.textContent.includes('保存编目复核清单')).disabled`)
  check('重新圈选确认后签发恢复可用', signEnabled)
} catch (error) {
  results.push({ name: '脚本异常', ok: false, detail: String(error) })
}
console.log('\n==== 存疑退回链路 ====')
for (const r of results) console.log((r.ok ? 'PASS' : 'FAIL') + ' - ' + r.name + (r.detail ? ' :: ' + r.detail : ''))
console.log('浏览器异常:', logs.length ? logs : '无')
ws.close()
process.exit(results.every(r => r.ok) && logs.length === 0 ? 0 : 1)
