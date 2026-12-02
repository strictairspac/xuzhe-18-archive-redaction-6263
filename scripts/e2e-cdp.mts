// 通过 Chrome DevTools Protocol 驱动真实浏览器，验证四条需求的端到端交互
const base = 'http://127.0.0.1:5199'

const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json()
const page = tabs.find((t: any) => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let seq = 0
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>()
const logs: string[] = []

function send(method: string, params: Record<string, unknown> = {}) {
  const id = ++seq
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

await new Promise<void>((resolve, reject) => {
  ws.onopen = () => resolve()
  ws.onerror = reject
})
ws.onmessage = event => {
  const message = JSON.parse(event.data as string)
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id)!
    pending.delete(message.id)
    message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result)
  }
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    logs.push('console.error: ' + message.params.args.map((a: any) => a.value ?? a.description).join(' '))
  }
  if (message.method === 'Runtime.exceptionThrown') {
    logs.push('exception: ' + (message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text))
  }
}
await send('Runtime.enable')
await send('Page.enable')

async function evaluate<T>(expression: string): Promise<T> {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }) as any
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
  return result.result.value as T
}
async function navigate(path: string) {
  await send('Page.navigate', { url: base + path })
  await new Promise(r => setTimeout(r, 700))
}

const results: { name: string; ok: boolean; detail?: string }[] = []
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail })
  if (!ok) console.error('FAIL', name, detail)
}

try {
  await navigate('/')
  // 清空浏览器存储，保证从初始状态开始
  await evaluate(`localStorage.clear()`)
  await navigate('/workbench')

  // 1) 录入员身份生成一次演算
  await evaluate(`document.querySelector('.switch-role select').value = 'operator'; document.querySelector('.switch-role select').dispatchEvent(new Event('change', {bubbles:true}))`)
  await new Promise(r => setTimeout(r, 200))
  await evaluate(`[...document.querySelectorAll('.checklist input')].forEach(cb => { if (!cb.checked) cb.click() })`)
  await evaluate(`document.querySelector('form .app-button.primary, form button.primary').click()`)
  await new Promise(r => setTimeout(r, 400))
  const runCount = await evaluate<number>(`JSON.parse(localStorage.getItem('xuzhe-18-archive-redaction:workspace:v1')).runs.length`)
  check('录入员生成演算', runCount >= 1, `runs=${runCount}`)

  // 2) 切到复核员，在第一条卷段圈选补盖
  await evaluate(`document.querySelector('.switch-role select').value = 'reviewer'; document.querySelector('.switch-role select').dispatchEvent(new Event('change', {bubbles:true}))`)
  await new Promise(r => setTimeout(r, 200))
  const selectable = await evaluate<number>(`document.querySelectorAll('.mask-text.selectable').length`)
  check('复核员看到可圈选原文', selectable >= 1, `selectable=${selectable}`)

  // 用 DOM Range 模拟圈选：在第一条原文的前两个码点上建立选区
  const markResult = await evaluate<string>(`(() => {
    const layer = document.querySelector('.mask-text.selectable');
    const chars = layer.querySelectorAll('[data-code]');
    const startNode = chars[0];
    const endNode = chars[1];
    const range = document.createRange();
    range.setStart(startNode.firstChild, 0);
    range.setEnd(endNode.firstChild, 1);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    layer.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    return 'done';
  })()`)
  check('模拟圈选操作执行', markResult === 'done')
  await new Promise(r => setTimeout(r, 200))
  const manualCount = await evaluate<number>(`Object.values(JSON.parse(localStorage.getItem('xuzhe-18-archive-redaction:workspace:v1')).manualMarks).flat().length`)
  check('圈选保存为人工补盖标记', manualCount >= 1, `marks=${manualCount}`)
  const manualVisible = await evaluate<number>(`document.querySelectorAll('.mask-manual').length`)
  check('人工补盖在页面上以区别样式呈现', manualVisible >= 1, `manualSegs=${manualVisible}`)

  // 撤销按钮存在
  const clearBtn = await evaluate<number>(`document.querySelectorAll('.mask-manual .mask-clear').length`)
  check('人工遮盖提供撤销入口', clearBtn >= 1)

  // 3) 确认卷段
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent?.includes('确认本卷段'))?.click()`)
  await new Promise(r => setTimeout(r, 200))
  const confirmed = await evaluate<number>(`Object.values(JSON.parse(localStorage.getItem('xuzhe-18-archive-redaction:workspace:v1')).reviews).filter(v => v === 'confirmed').length`)
  check('复核员确认卷段', confirmed >= 1, `confirmed=${confirmed}`)

  // 4) 改稿：到样本文段页编辑第一条种子记录，让人工圈选文字唯一移动
  await navigate('/records')
  await evaluate(`document.querySelector('.switch-role select').value = 'operator'; document.querySelector('.switch-role select').dispatchEvent(new Event('change', {bubbles:true}))`)
  await new Promise(r => setTimeout(r, 200))
  // 读取第一条记录当前文本，前置一段唯一文字后保存
  const before = await evaluate<any>(`(() => {
    const state = JSON.parse(localStorage.getItem('xuzhe-18-archive-redaction:workspace:v1'));
    const item = state.items[0];
    return { id: item.id, text: item.values.text, marked: state.manualMarks[item.id]?.length ?? 0 };
  })()`)
  check('演算记录上确实带人工标记', before.marked >= 1, JSON.stringify(before).slice(0, 120))

  await evaluate(`document.querySelector('table tbody button')?.click()`)
  await new Promise(r => setTimeout(r, 300))
  const editorOpen = await evaluate<boolean>(`!!document.querySelector('.edit-sheet')`)
  check('记录编辑器打开', editorOpen)
  const textareaIndex = await evaluate<number>(`[...document.querySelectorAll('.edit-sheet input, .edit-sheet textarea')].findIndex(el => el.value && el.value.includes('${before.text.slice(0, 4)}'))`)
  // 通过 React 原生 setter 修改文本字段
  const editOutcome = await evaluate<string>(`(() => {
    const state0 = JSON.parse(localStorage.getItem('xuzhe-18-archive-redaction:workspace:v1'));
    const target = state0.items[0];
    const fields = [...document.querySelectorAll('.edit-sheet input')];
    const textInput = fields.find(el => el.value === target.values.text);
    if (!textInput) return 'no text input';
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(textInput, '新增前置说明：' + target.values.text);
    textInput.dispatchEvent(new Event('input', { bubbles: true }));
    [...document.querySelectorAll('.edit-sheet button')].find(b => b.textContent.includes('保存记录')).click();
    return 'saved';
  })()`)
  check('编辑器保存改稿', editOutcome === 'saved', editOutcome)
  await new Promise(r => setTimeout(r, 300))
  const stateAfter = await evaluate<any>(`(() => { const s = JSON.parse(localStorage.getItem('xuzhe-18-archive-redaction:workspace:v1')); const item = s.items[0]; return { revision: s.revision, text: item.values.text, marks: s.manualMarks[item.id] ?? [], review: s.reviews[item.id] } })()`)
  check('改稿后版本号递增', stateAfter.revision >= 2, `revision=${stateAfter.revision}`)
  check('改稿后选区跟随且未存疑', stateAfter.marks.every((m: any) => !m.doubtful), JSON.stringify(stateAfter.marks).slice(0, 160))
  check('能唯一映射的卷段确认状态照旧', stateAfter.review === 'confirmed', `review=${stateAfter.review}`)

  // 5) 旧稿签发失效：当前最新 run 的 revision 落后，切复核员去交接页尝试签发
  await navigate('/handoff')
  await evaluate(`document.querySelector('.switch-role select').value = 'reviewer'; document.querySelector('.switch-role select').dispatchEvent(new Event('change', {bubbles:true}))`)
  await new Promise(r => setTimeout(r, 200))
  const blockedText = await evaluate<string>(`[...document.querySelectorAll('.feedback')].map(el => el.textContent).join(' | ')`)
  check('交接页提示旧稿签发失效', /旧稿|重新生成/.test(blockedText), blockedText.slice(0, 160))
  const signDisabled = await evaluate<boolean>(`[...document.querySelectorAll('button')].find(b => b.textContent?.includes('保存编目复核清单'))?.disabled ?? false`)
  check('失效演算的签发按钮被禁用', signDisabled)

  // 6) 重新演算 -> 签发 -> 导出冻结
  await navigate('/workbench')
  await new Promise(r => setTimeout(r, 200))
  await evaluate(`document.querySelector('form button.primary').click()`)
  await new Promise(r => setTimeout(r, 400))
  await navigate('/handoff')
  await new Promise(r => setTimeout(r, 300))
  const canSign = await evaluate<boolean>(`![...document.querySelectorAll('button')].find(b => b.textContent?.includes('保存编目复核清单'))?.disabled`)
  check('重新演算后可签发', canSign)
  await evaluate(`(() => { const ta = document.querySelector('textarea'); const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set; setter.call(ta, '端到端交接说明'); ta.dispatchEvent(new Event('input', {bubbles:true})); })()`)
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent?.includes('保存编目复核清单'))?.click()`)
  await new Promise(r => setTimeout(r, 300))
  const signed = await evaluate<any>(`(() => { const s = JSON.parse(localStorage.getItem('xuzhe-18-archive-redaction:workspace:v1')); const h = s.handoffs[0]; return { hasFrozen: !!h.frozen, rows: h.frozen?.preview.length ?? 0, leaks: JSON.stringify(h.frozen).includes('receipt7@example.invalid') || JSON.stringify(h.frozen).includes('LM-5821') } })()`)
  check('签发时冻结遮盖预览与坐标', signed.hasFrozen && signed.rows >= 1, JSON.stringify(signed))
  check('冻结凭证不含被遮盖原文', !signed.leaks)

  // 再次导出：拦截下载内容，确认与冻结版一致
  const exportCheck = await evaluate<string>(`new Promise(resolve => {
    URL.createObjectURL = (blob) => {
      blob.text().then(text => {
        const state = JSON.parse(localStorage.getItem('xuzhe-18-archive-redaction:workspace:v1'));
        const frozen = state.handoffs[0].frozen;
        const parsed = JSON.parse(text);
        resolve(JSON.stringify(parsed.preview) === JSON.stringify(frozen.preview) ? 'frozen-match' : 'mismatch');
      });
      return 'blob:test';
    };
    [...document.querySelectorAll('button')].find(b => b.textContent.includes('导出凭证')).click();
    setTimeout(() => resolve('timeout'), 1500);
  })`)
  check('重复导出沿用签发时冻结版', exportCheck === 'frozen-match', exportCheck)

  // 7) 访客无圈选入口
  await evaluate(`document.querySelector('.switch-role select').value = 'reader'; document.querySelector('.switch-role select').dispatchEvent(new Event('change', {bubbles:true}))`)
  await new Promise(r => setTimeout(r, 200))
  const readerSelectable = await evaluate<number>(`document.querySelectorAll('.mask-text.selectable').length`)
  check('访客看不到圈选能力', readerSelectable === 0, `selectable=${readerSelectable}`)
} catch (error) {
  results.push({ name: '脚本异常', ok: false, detail: String(error) })
}

console.log('\n==== 端到端结果 ====')
for (const r of results) console.log((r.ok ? 'PASS' : 'FAIL') + ' - ' + r.name + (r.detail ? ' :: ' + r.detail : ''))
console.log('浏览器错误日志:', logs.length ? logs : '无')
ws.close()
process.exit(results.every(r => r.ok) && logs.length === 0 ? 0 : 1)
