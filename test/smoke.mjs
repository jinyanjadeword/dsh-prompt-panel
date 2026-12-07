/**
 * Smoke test for the Prompt Panel host half: section listing, per-section
 * edit / comment / delete / restore, adding and deleting paragraphs, and the
 * `/prompt` command grammar. Runs with no DSH runtime: the fake context
 * reproduces the published `systemPrompt`, `tools`, `commands` and
 * `system-prompt/assemble` contracts.
 *
 * Run with: node test/smoke.mjs (or ELECTRON_RUN_AS_NODE=1 with the desktop exe)
 */

import { apply } from '../index.js'

const session = {
  id: 'smoke-session',
  ownEvents: () => [],
  requestHeader: () => ({ config: { provider: 'test-provider', model: 'test-model' } }),
}

const BASE = [
  { name: 'harness:identity', order: -1000, text: 'You are an AI agent.' },
  { name: 'deployment:persona-prefix', order: 0, text: 'You are a coding agent using {{model}}.' },
  { name: 'tool:read', order: 1100, text: 'Use read to inspect files.' },
  { name: 'harness:source', order: 10000, text: 'Checkout: {{cwd}}' },
]
const variables = { model: 'deepseek-flash', cwd: 'C:/work' }

const listeners = []
let tool = undefined
let command = undefined

/** `agent/created` listeners registered by the plugin. */
const createdListeners = []

/** Every `llm.stream` call, in order. */
const llmCalls = []

const systemPrompt = {
  section() {},
  async assemble() {
    const assembly = {
      sections: BASE.map(section => ({ ...section })),
      contexts: [],
      variables,
      tools: [],
    }
    let index = 0
    const next = async () => {
      if (index >= listeners.length) return assembly
      const listener = listeners[index]
      index += 1
      return listener(assembly, { agent: { session } }, next)
    }
    return next()
  },
}

const ctx = {
  systemPrompt,
  /** Records every model call, so caching can be asserted. */
  llm: {
    async *stream(options) {
      llmCalls.push(options)
      yield { type: 'text-delta', text: `译文(${options.model})：` }
      yield { type: 'text-delta', text: '读文件请用 read。' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
    /** Advertise reasoning efforts least-first, as the real adapter does. */
    async resolveModelInfo() {
      return { reasoning: { efforts: [{ id: 'off' }, { id: 'high' }], defaultEffort: 'high' } }
    },
  },
  on(event, listener) {
    if (event === 'system-prompt/assemble') listeners.push(listener)
    if (event === 'agent/created') createdListeners.push(listener)
  },
  inject(services, callback) {
    if (services.includes('tools')) {
      callback({ tools: { register(definition) { tool = definition } } })
    }
    if (services.includes('llm')) {
      callback({ llm: ctx.llm })
    }
    if (services.includes('commands')) {
      callback({ commands: { register(definition) { command = definition } } })
    }
  },
}

apply(ctx)

const agent = { session }
const call = args => tool.execute(args, { agent })
const run = async line => {
  const result = await command.handler({ agent, rawInput: line, attachments: [] })
  return result
}

const assert = (condition, message) => {
  if (!condition) {
    console.error(`FAIL: ${message}`)
    process.exitCode = 1
  }
}

const text = () => tool.execute({ action: 'show' }, { agent }).then(result => result.report)

let report = await call({ action: 'sections' })
assert(report.report.includes('| tool:read | 工具指引（read）：读文件：带行号的文本读取 |'), 'sections lists tool:read with a purpose')
assert(report.report.includes('| harness:identity |'), 'sections lists harness:identity')

// Edit one section: its original text disappears, the new text is used.
await call({ action: 'edit', name: 'tool:read', text: '读文件请用 read。' })
let prompt = await text()
assert(prompt.includes('读文件请用 read。'), 'edit replaces the section body')
assert(!prompt.includes('Use read to inspect files.'), 'edit removes the original body')

// The dump carries every section with its full text, for the panel's cards.
const dump = (await call({ action: 'dump' })).report
assert(dump.includes('@@ tool:read | edited | 工具指引（read）'), 'dump marks the edited section')
assert(dump.split('\n').includes('读文件请用 read。'), 'dump carries the section text')
assert(dump.includes('@@ harness:identity | active | 产品身份'), 'dump marks an untouched section')

// Comment a section out, then restore it.
await call({ action: 'disable', name: 'harness:source' })
prompt = await text()
assert(!prompt.includes('Checkout: C:/work'), 'disable drops the section')
assert((await call({ action: 'sections' })).report.includes('| disabled'), 'disabled section stays listed')

await call({ action: 'reset', name: 'harness:source' })
prompt = await text()
assert(prompt.includes('Checkout: C:/work'), 'reset restores the section')

// Delete a section: it stays listed as removed so the panel can restore it.
await call({ action: 'remove', name: 'harness:identity' })
prompt = await text()
assert(!prompt.includes('You are an AI agent.'), 'remove drops the section')
assert((await call({ action: 'sections' })).report.includes('| removed'), 'removed section stays listed')

// Append a paragraph at the end.
await call({ action: 'add', text: '额外要求：回答要简短。' })
prompt = await text()
assert(prompt.trim().endsWith('额外要求：回答要简短。'), 'added paragraph closes the prompt')

// The command grammar reaches the same actions.
let result = await run('sections')
assert(result.kind === 'success' && result.text.includes('tool:read'), 'command: sections')
result = await run('edit tool:read 统一用中文回答')
assert(result.kind === 'success', 'command: edit')
assert((await text()).includes('统一用中文回答'), 'command: edit lands')
result = await run('add 命令加一段')
assert(result.kind === 'success' && (await text()).includes('命令加一段'), 'command: add')
result = await run('text harness:identity')
assert(result.kind === 'error', 'command: text on a removed section is an error')
result = await run('reset harness:identity')
assert(result.kind === 'success', 'command: reset')
// Bare text is treated as an added paragraph.
result = await run('裸文本也当作新段落')
assert(result.kind === 'success' && (await text()).includes('裸文本也当作新段落'), 'command: bare text adds a paragraph')

// New paragraphs can be deleted by their full name.
const addedLines = (await call({ action: 'sections' })).report.split('\n').filter(line => line.includes('prompt-studio:added'))
const addedName = addedLines[addedLines.length - 1].split(' | ')[1]
await call({ action: 'deladd', name: addedName })
assert(!(await text()).includes('裸文本也当作新段落'), 'deladd removes the paragraph')

// An added paragraph behaves like any other section: it can be turned off and back on.
await call({ action: 'add', text: '开关测试段落' })
const switchName = (await call({ action: 'sections' })).report.split('\n')
  .filter(line => line.includes('prompt-studio:added'))
  .pop()
  ?.split(' | ')[1]
assert(switchName !== undefined && (await text()).includes('开关测试段落'), 'added paragraph starts enabled')
await call({ action: 'disable', name: switchName })
assert(!(await text()).includes('开关测试段落'), 'disabled added paragraph leaves the prompt')
const switchDump = (await call({ action: 'dump' })).report
assert(switchDump.includes(`@@ ${switchName} | added-disabled |`), 'dump marks the off paragraph')
assert(switchDump.split('\n').includes('开关测试段落'), 'dump keeps the off paragraph text')
assert((await call({ action: 'sections' })).report.includes(`${switchName} | 你自己添加的段落`), 'sections lists the off paragraph')
assert((await call({ action: 'sections' })).report.includes('added-disabled'), 'sections marks it added-disabled')
await call({ action: 'reset', name: switchName })
assert((await text()).includes('开关测试段落'), 'reset turns the added paragraph back on')
await call({ action: 'deladd', name: switchName })

// A disabled section keeps its own text in the dump, so the panel can show its
// length even though it no longer reaches the model.
await call({ action: 'disable', name: 'tool:read' })
const disabledDump = (await call({ action: 'dump' })).report
assert(disabledDump.includes('@@ tool:read | disabled | 工具指引（read）'), 'dump marks the disabled section')
assert(disabledDump.split('\n').includes('Use read to inspect files.'), 'dump keeps the disabled section text')
await call({ action: 'reset', name: 'tool:read' })

// Clear everything.
await call({ action: 'clear' })
prompt = await text()
assert(prompt.includes('You are an AI agent.'), 'clear restores every section')
assert(!(await call({ action: 'sections' })).report.includes('prompt-studio:added'), 'clear drops added paragraphs')

// Presets keep the section structure: a layout-only preset (no section edits)
// must restore "no edits", not a flattened single paragraph.
const { mkdtempSync, readFileSync: readPresetFile, rmSync } = await import('node:fs')
const { tmpdir } = await import('node:os')
const { join } = await import('node:path')
const scratch = mkdtempSync(join(tmpdir(), 'prompt-studio-smoke-'))
process.env.DSH_HOME = scratch

await call({ action: 'savepreset', name: 'layout-only', text: JSON.stringify({ groups: [{ id: 'g1', title: 'g' }], assign: {}, order: [], containers: ['custom:g1'], titles: {} }) })
await call({ action: 'clear' })
result = await call({ action: 'loadpreset', name: 'layout-only' })
assert(result.report.includes('段落结构与分组已恢复'), 'layout-only preset restores structure')
assert(result.report.includes('# prompt-studio:layout '), 'layout-only preset returns the layout line')
assert(!(await text()).includes('prompt-studio:preset'), 'layout-only preset does not flatten the prompt')

// A preset with a section edit restores that edit.
await call({ action: 'edit', name: 'tool:read', text: '预设里的改法。' })
await call({ action: 'savepreset', name: 'with-edit' })
await call({ action: 'clear' })
result = await call({ action: 'loadpreset', name: 'with-edit' })
assert(result.report.includes('1 段改写'), 'structured preset stores the edit')
assert((await text()).includes('预设里的改法。'), 'structured preset restores the edit')

// A preset saved without a layout still answers with an empty layout line, so
// the panel replaces (and thus clears) its local groups instead of keeping them.
await call({ action: 'savepreset', name: 'no-layout' })
await call({ action: 'clear' })
result = await call({ action: 'loadpreset', name: 'no-layout' })
assert(result.report.includes('# prompt-studio:layout '), 'layoutless preset still answers with a layout line')
const emptyLayoutLine = result.report.split('\n').find(line => line.startsWith('# prompt-studio:layout '))
const emptyLayoutJson = Buffer.from(emptyLayoutLine.slice('# prompt-studio:layout '.length).trim(), 'base64').toString('utf8')
assert(emptyLayoutJson === '{}', 'layoutless preset answers with an empty layout')

// The untouched prompt can be stored as a preset while edits are active.
const { existsSync, readFileSync: readFileSyncNow } = await import('node:fs')
session.header = { cwd: 'C:/work' }
await call({ action: 'edit', name: 'tool:read', text: '临时改动' })
result = await call({ action: 'saveoriginal' })
assert(result.ok === true && result.report.includes('原始系统提示词'), 'saveoriginal succeeds')
const originalFile = join(scratch, 'prompt-studio', 'presets', '原始提示词.json')
const original = JSON.parse(readFileSyncNow(originalFile, 'utf8'))
assert(original.text.includes('Use read to inspect files.'), 'saveoriginal keeps the untouched body')
assert(!original.text.includes('临时改动'), 'saveoriginal ignores the active edit')
assert(original.state !== undefined && Object.keys(original.state.sections).length === 0, 'saveoriginal stores an empty edit state')

// The untouched prompt is a reserved preset: it cannot be deleted.
result = await call({ action: 'delpreset', name: '原始提示词' })
assert(result.ok === false && result.report.includes('保留预设'), 'reserved preset cannot be deleted')
assert(existsSync(originalFile) === true, 'reserved preset file survives the delete attempt')

// A preset can become the workspace or global default.
result = await call({ action: 'setdefault', scope: 'global', name: 'layout-only' })
assert(result.ok === true && result.report.includes('全局默认'), 'setdefault global')
result = await call({ action: 'setdefault', scope: 'workspace', name: 'with-edit' })
assert(result.ok === true && result.report.includes('C:/work'), 'setdefault workspace')
const defaultsReport = (await call({ action: 'defaults' })).report
assert(defaultsReport.includes('全局默认：layout-only'), 'defaults reports the global default')
assert(defaultsReport.includes('工作区默认（C:/work）：with-edit'), 'defaults reports the workspace default')
assert((await call({ action: 'presets' })).report.includes('· 全局默认'), 'presets marks the global default')

// The reserved preset stays at the top no matter when the others were saved.
await call({ action: 'savepreset', name: 'newest', text: '最新的预设正文' })
const presetLines = (await call({ action: 'presets' })).report.split('\n').slice(1)
assert(presetLines[0].startsWith('原始提示词 |'), 'reserved preset leads the list')
assert(presetLines.some(line => line.startsWith('newest |')), 'newest preset is still listed')

// Restoring drops the local edits and reloads the workspace default preset.
result = await call({ action: 'restoredefaults' })
assert(result.ok === true && result.report.includes('已恢复默认预设「with-edit」'), 'restoredefaults reloads the default preset')
assert(result.report.includes('# prompt-studio:layout'), 'restoredefaults answers with a layout line')
const restoredState = JSON.parse(readFileSyncNow(join(scratch, 'prompt-studio', 'smoke-session.json'), 'utf8'))
assert(restoredState.sections['tool:read']?.text === '预设里的改法。', 'restoredefaults applies the preset edit')

// The panel also saves the grey notes, so applying a preset brings its group
// names and annotations back instead of the generic fallbacks.
const decoratedLayout = {
  groups: [{ id: 'g1', title: '新建分组' }],
  assign: {},
  order: [],
  containers: ['custom:g1'],
  titles: { 'custom:g1': '本工作区指引' },
}
const decoratedNotes = { 'prompt-studio:added:add-1': '这条注释来自预设' }
await call({ action: 'savepreset', name: 'decorated', text: JSON.stringify({ layout: decoratedLayout, notes: decoratedNotes }) })
const decoratedPreset = JSON.parse(readPresetFile(join(scratch, 'prompt-studio', 'presets', 'decorated.json'), 'utf8'))
assert(decoratedPreset.notes === JSON.stringify(decoratedNotes), 'preset stores the panel notes')
assert(decoratedPreset.layout === JSON.stringify(decoratedLayout), 'preset still stores the panel layout')
await call({ action: 'clear' })
result = await call({ action: 'loadpreset', name: 'decorated' })
assert(result.report.includes('# prompt-studio:notes '), 'loadpreset echoes the notes')
const echoedNotesLine = result.report.split('\n').find(line => line.startsWith('# prompt-studio:notes '))
const echoedNotes = JSON.parse(Buffer.from(echoedNotesLine.slice('# prompt-studio:notes '.length).trim(), 'base64').toString('utf8'))
assert(echoedNotes['prompt-studio:added:add-1'] === '这条注释来自预设', 'loadpreset restores the exact notes')
assert(existsSync(join(scratch, 'prompt-studio', 'smoke-session.seed.json')), 'applying a preset seeds its decorations')
const seedReport = (await call({ action: 'seed' })).report
assert(seedReport.includes('# prompt-studio:seed'), 'seed answers with a marker')
const seededLayoutLine = seedReport.split('\n').find(line => line.startsWith('# prompt-studio:layout '))
assert(seededLayoutLine !== undefined, 'seed echoes the seeded layout')
const seededLayout = JSON.parse(Buffer.from(seededLayoutLine.slice('# prompt-studio:layout '.length).trim(), 'base64').toString('utf8'))
assert(seededLayout.titles['custom:g1'] === '本工作区指引', 'seed echoes the renamed group')
const seededNotesLine = seedReport.split('\n').find(line => line.startsWith('# prompt-studio:notes '))
assert(seededNotesLine !== undefined, 'seed echoes the notes')

// A brand-new Session is seeded from its workspace default.
const created = { id: 'smoke-new-session', header: { cwd: 'C:/work' } }
await call({ action: 'setdefault', scope: 'workspace', name: 'decorated' })
createdListeners[0]({ agent: { session: created } })
await new Promise(resolve => setTimeout(resolve, 20))
const seededFile = join(scratch, 'prompt-studio', 'smoke-new-session.json')
assert(existsSync(seededFile), 'a new Session gets the default preset')
const seeded = JSON.parse(readFileSyncNow(seededFile, 'utf8'))
assert(seeded.sections['tool:read']?.text === '预设里的改法。', 'the seeded Session carries the preset edit')
const decoratedSeed = JSON.parse(readFileSyncNow(join(scratch, 'prompt-studio', 'smoke-new-session.seed.json'), 'utf8'))
assert(JSON.parse(decoratedSeed.layout).titles['custom:g1'] === '本工作区指引', 'the seeded Session gets the group name')
assert(JSON.parse(decoratedSeed.notes)['prompt-studio:added:add-1'] === '这条注释来自预设', 'the seeded Session gets the notes')

// Subagents and forks already have a prompt: they are never seeded.
const child = { id: 'smoke-child-session', header: { cwd: 'C:/work', origin: 'subagent' } }
createdListeners[0]({ agent: { session: child } })
await new Promise(resolve => setTimeout(resolve, 20))
assert(!existsSync(join(scratch, 'prompt-studio', 'smoke-child-session.json')), 'subagents are not seeded')

// Clearing the defaults stops future Sessions from being seeded.
result = await call({ action: 'cleardefault' })
assert(result.ok === true && result.report.includes('全部默认'), 'cleardefault without scope clears everything')
assert((await call({ action: 'defaults' })).report.includes('全局默认：未设置'), 'cleardefault leaves nothing behind')

// Translation goes through the conversation's own model route and is cached
// per source text, so opening the same section twice costs one call.
const callsBefore = llmCalls.length
result = await call({ action: 'translate', name: 'tool:read' })
assert(result.ok === true, 'translate succeeds')
assert(/^# prompt-studio:translation [0-9a-f]+ \d+\n/u.test(result.report), 'translate answers with a hash header')
assert(result.report.includes('译文(test-model)：读文件请用 read。'), 'translate returns the streamed text')
assert(llmCalls.length === callsBefore + 1, 'one model call per translation')
assert(llmCalls[callsBefore].provider === 'test-provider' && llmCalls[callsBefore].model === 'test-model', 'translate reuses the session route')
assert(llmCalls[callsBefore].messages[0].content[0].text.includes('Translate the text below into 简体中文'), 'translate asks for the target language')
assert(llmCalls[callsBefore].maxTokens >= 4096, 'translate asks for a budget that leaves room for reasoning')
assert(llmCalls[callsBefore].reasoningEffort === 'off', 'translate selects the least reasoning effort')
assert(existsSync(join(scratch, 'prompt-studio', 'translations', 'smoke-session.json')), 'the translation is cached on disk')

result = await call({ action: 'translate', name: 'tool:read' })
assert(result.ok === true && llmCalls.length === callsBefore + 1, 'the same text is served from cache')

result = await call({ action: 'translate', name: 'tool:read', language: 'English' })
assert(result.ok === true && llmCalls.length === callsBefore + 2, 'another language is translated again')

result = await call({ action: 'translate', name: 'no:such:section' })
assert(result.ok === false && result.report.includes('没有可翻译的正文'), 'a missing section is reported')

await call({ action: 'clear' })
assert(!existsSync(join(scratch, 'prompt-studio', 'smoke-session.seed.json')), 'clear forgets the seeded decorations')
await call({ action: 'delpreset', name: 'layout-only' })
await call({ action: 'delpreset', name: 'with-edit' })
await call({ action: 'delpreset', name: 'decorated' })
await call({ action: 'delpreset', name: 'newest' })
rmSync(scratch, { recursive: true, force: true })

// Locale files are parsed as JSON by the host: a UTF-8 BOM makes JSON.parse
// fail, which surfaces in the plugin list as "包元信息错误".
const { readFileSync } = await import('node:fs')
for (const file of ['locale/en.json', 'locale/zh.json']) {
  const bytes = readFileSync(new URL(`../${file}`, import.meta.url))
  assert(!(bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF), `${file} has no UTF-8 BOM`)
  const meta = JSON.parse(bytes.toString('utf8')).meta
  assert(typeof meta.title === 'string' && typeof meta.description === 'string', `${file} carries meta.title/description`)
}

console.log(process.exitCode === 1 ? 'FAIL' : 'PASS')
