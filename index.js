/**
 * Prompt Panel — inspect this conversation's effective system prompt and edit
 * it section by section for this Session only.
 *
 * Two host-side extension points are used:
 *  - a `system-prompt/assemble` waterfall listener that drops, rewrites, or
 *    appends prompt sections, and
 *  - a `prompt_studio` tool plus a `/prompt` command that drive the same state.
 *
 * State is one JSON file per Session under `$DSH_HOME/prompt-studio/`, so edits
 * survive a host restart. It never touches the Session log, whose plugin-record
 * writer is reserved for the repository's own experimental packages.
 *
 * @module dsh-prompt-panel
 */

import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** Name prefix for sections this plugin appends. */
const SECTION_NAME = 'prompt-studio:added'

/** Name of the single section used when a saved preset replaces the whole prompt. */
const PRESET_SECTION = 'prompt-studio:preset'

/** Appended after the deployment persona suffix (10200) so it closes the prompt. */
const SECTION_ORDER = 10250

/** Section text seen before this plugin filters it, so disabled parts keep a length. */
const baseTexts = new WeakMap()

/**
 * The pristine sections of one Session's last assembly: exactly what the prompt
 * looked like before this plugin applied any edit. Used to store the untouched
 * prompt as a preset.
 */
const baseSnapshots = new WeakMap()

/** Name used when the untouched prompt is saved as a preset. */
const ORIGINAL_PRESET = '原始提示词'

/**
 * Remember the pre-edit sections of one Session's assembly.
 * @param session - owning Session.
 * @param assembly - assembly as it entered this plugin's waterfall listener.
 */
function rememberBase(session, assembly) {
  if (session === undefined || session === null || !Array.isArray(assembly?.sections)) return
  const table = new Map()
  const entries = []
  assembly.sections.forEach((section, index) => {
    if (typeof section?.name !== 'string' || typeof section.text !== 'string') return
    table.set(section.name, section.text)
    entries.push({ name: section.name, text: section.text, index })
  })
  baseTexts.set(session, table)
  baseSnapshots.set(session, { entries, variables: assembly.variables ?? {} })
}

/**
 * Rebuild the untouched prompt from the last pristine snapshot.
 * @param session - target Session.
 * @returns the joined prompt, or `''` when no assembly was seen yet.
 */
function pristinePrompt(session) {
  const snapshot = baseSnapshots.get(session)
  if (snapshot === undefined) return ''
  const parts = []
  for (const entry of snapshot.entries) {
    if (entry.name.startsWith(`${SECTION_NAME}:`)) continue
    const text = interpolateVariables(entry.text, snapshot.variables)
    if (text.trim() === '') continue
    parts.push(text)
  }
  return parts.join('\n\n')
}

export const name = 'prompt-studio'

export const inject = ['systemPrompt']

/** Per-Session edit state, cached after its first read. */
const memory = new WeakMap()

/** Sessions whose state file has already been consulted. */
const consulted = new WeakSet()

/** Plain-language purpose of one tool's guidance section. */
const TOOL_PURPOSE = {
  pwsh: '终端：执行 PowerShell 命令',
  read: '读文件：带行号的文本读取',
  write: '写文件：整文件覆盖',
  edit: '改文件：按原文替换片段',
  glob: '找文件：按路径模式匹配',
  grep: '搜内容：按正则搜索文件正文',
  jobs: '后台任务：查看与回收作业',
  web_search: '联网搜索：检索网页并返回来源',
  web_fetch: '抓网页：读取指定 URL 正文',
  goal: '长期目标：跨轮自动续做',
  schedule: '定时任务：按重复规则触发',
  workflow: '工作流：脚本编排多个子代理',
  subagent: '子代理：委派独立任务',
  compress: '上下文压缩',
}

/**
 * Plain-language description of a section, by name.
 * @param name - the section name.
 * @returns a short Chinese description of what the section is for.
 */
function describeSection(name) {
  if (name.startsWith('tool:')) {
    const tool = name.slice('tool:'.length)
    return `工具指引（${tool}）：${TOOL_PURPOSE[tool] ?? '这个工具的用法与限制'}`
  }
  const rules = [
    [/^harness:identity/u, '产品身份：说明你是 DeepSeek Harness 的编码代理'],
    [/^deployment:persona-prefix/u, '人格前缀：定义角色、语气与行为边界'],
    [/^deployment:persona-suffix/u, '人格后缀：补充收尾要求'],
    [/^context:file-reference/u, '文件引用说明：@ 路径如何解析'],
    [/^ui:deliverable/u, '交付文件说明：引用与呈现文件的规则'],
    [/^structured-output/u, '结构化输出协议：要求按 JSON 结构作答'],
    [/^output:/u, '输出协议'],
    [/^harness:source/u, '实现来源：说明本次运行的是哪个安装的 DSH'],
    [/^(web|app):web-surface/u, 'Web 界面说明：当前图形界面的能力与限制'],
    [/^prompt-studio/u, 'Prompt Panel 添加的段落'],
  ]
  for (const [pattern, label] of rules) {
    if (pattern.test(name)) return label
  }
  return `由 ${name} 提供的指令`
}

/**
 * Directory holding this plugin's per-Session state files.
 * @returns an absolute directory path.
 */
function storeDir() {
  return join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'prompt-studio')
}

/**
 * File holding one Session's state.
 * @param sessionId - Session identifier.
 * @returns an absolute file path.
 */
function storePath(sessionId) {
  const safe = String(sessionId).replace(/[^A-Za-z0-9._-]/gu, '_')
  return join(storeDir(), `${safe}.json`)
}

/**
 * File holding the panel decorations a default preset seeded into one Session.
 * The prompt sections are seeded on the host; the matching group layout and
 * notes live in the browser, so the host keeps this copy for the panel to adopt
 * the first time it opens that Session.
 * @param session - Session whose seed is stored.
 * @returns an absolute file path.
 */
function seedPath(session) {
  const safe = String(session?.id ?? '').replace(/[^A-Za-z0-9._-]/gu, '_')
  return join(storeDir(), `${safe === '' ? 'unknown' : safe}.seed.json`)
}

/**
 * Read the decorations one Session was seeded with.
 * @param session - Session whose seed is read.
 * @returns `{ layout, notes }` JSON strings, or undefined when nothing was seeded.
 */
function readSeed(session) {
  try {
    const parsed = JSON.parse(readFileSync(seedPath(session), 'utf8'))
    if (parsed === null || typeof parsed !== 'object') return undefined
    const layout = typeof parsed.layout === 'string' ? parsed.layout : ''
    const notes = typeof parsed.notes === 'string' ? parsed.notes : ''
    if (layout === '' && notes === '') return undefined
    return { layout, notes }
  } catch {
    return undefined
  }
}

/**
 * Persist the decorations one Session was seeded with.
 * @param session - Session being seeded.
 * @param seed - `{ layout, notes }` JSON strings.
 */
function writeSeed(session, seed) {
  try {
    mkdirSync(storeDir(), { recursive: true })
    writeFileSync(seedPath(session), JSON.stringify({ layout: seed.layout, notes: seed.notes }), 'utf8')
  } catch {
    /* A lost seed only costs the default grouping, never the prompt. */
  }
}

/**
 * Forget the decorations one Session was seeded with.
 * @param session - Session whose seed is cleared.
 */
function clearSeed(session) {
  try {
    rmSync(seedPath(session), { force: true })
  } catch {
    /* Nothing to forget. */
  }
}

/** Directory holding named prompt presets. */
function presetDir() {
  return join(storeDir(), 'presets')
}

/**
 * File holding one named preset.
 * @param name - preset name as typed by the user.
 * @returns an absolute file path.
 */
function presetPath(name) {
  const safe = String(name).replace(/[\\/:*?"<>|\s]/gu, '_').slice(0, 60)
  return join(presetDir(), `${safe === '' ? 'preset' : safe}.json`)
}

/** Directory caching translations, one file per Session. */
function translationDir() {
  return join(storeDir(), 'translations')
}

/**
 * File caching one Session's section translations.
 * @param session - Session whose translations are cached.
 * @returns an absolute file path.
 */
function translationPath(session) {
  const safe = String(session?.id ?? 'unknown').replace(/[^A-Za-z0-9._-]/gu, '_')
  return join(translationDir(), `${safe}.json`)
}

/**
 * Read the cached translations of one Session.
 * @param session - Session whose translations are cached.
 * @returns a map from section name to `{ hash, language, text, at }`; a missing or broken file reads as empty.
 */
function readTranslations(session) {
  try {
    const parsed = JSON.parse(readFileSync(translationPath(session), 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return parsed
  } catch (error) {
    return {}
  }
}

/**
 * Persist the cached translations of one Session.
 * @param session - Session whose translations are cached.
 * @param entries - map from section name to `{ hash, language, text, at }`.
 */
function writeTranslations(session, entries) {
  try {
    mkdirSync(translationDir(), { recursive: true })
    writeFileSync(translationPath(session), JSON.stringify(entries))
  } catch (error) {
    /* A cache write failure only costs another model call later. */
  }
}

/** File holding which preset is the default for a workspace or for everything. */
function defaultsPath() {
  return join(storeDir(), 'defaults.json')
}

/** An empty default selection. */
function emptyDefaults() {
  return { global: '', workspaces: {} }
}

/**
 * Read the default-preset selection.
 * @returns `{ global, workspaces }`; a missing or broken file reads as empty.
 */
function readDefaults() {
  try {
    const parsed = JSON.parse(readFileSync(defaultsPath(), 'utf8'))
    if (parsed === null || typeof parsed !== 'object') return emptyDefaults()
    const defaults = emptyDefaults()
    if (typeof parsed.global === 'string') defaults.global = parsed.global
    if (parsed.workspaces !== null && typeof parsed.workspaces === 'object' && !Array.isArray(parsed.workspaces)) {
      for (const [directory, name] of Object.entries(parsed.workspaces)) {
        if (typeof name === 'string' && name !== '') defaults.workspaces[directory] = name
      }
    }
    return defaults
  } catch {
    return emptyDefaults()
  }
}

/**
 * Persist the default-preset selection.
 * @param defaults - `{ global, workspaces }`.
 */
function writeDefaults(defaults) {
  mkdirSync(storeDir(), { recursive: true })
  writeFileSync(defaultsPath(), JSON.stringify(defaults), 'utf8')
}

/**
 * The default preset for one working directory: its workspace default, else the
 * global one.
 * @param cwd - Session working directory.
 * @returns a preset name, or `''` when nothing is configured.
 */
function defaultFor(cwd) {
  const defaults = readDefaults()
  if (typeof cwd === 'string' && cwd !== '' && typeof defaults.workspaces[cwd] === 'string') return defaults.workspaces[cwd]
  return defaults.global
}

/**
 * Turn a saved preset into the state a Session should start with.
 * @param name - preset name.
 * @returns normalized state, or `undefined` when the preset is missing/empty.
 */
function stateFromPreset(name) {
  const preset = readPreset(name)
  if (preset === undefined) return undefined
  const restored = preset.state === undefined ? undefined : normalizeState(preset.state)
  const structured = restored !== undefined && restored.whole === ''
  const state = structured ? restored : { ...emptyState(), whole: preset.text }
  return isEmptyState(state) ? undefined : state
}

/**
 * Apply the configured default preset to a brand-new Session.
 * @param session - the Session that was just created.
 */
async function seedSessionFromDefault(session) {
  if (session === undefined || session === null) return
  const header = session.header
  /* Subagents and forks already carry a prompt from their parent. */
  if (header?.origin === 'subagent' || header?.isSeeded === true) return
  const name = defaultFor(header?.cwd)
  if (name === '') return
  if (readState(session) !== undefined) return
  const preset = readPreset(name)
  const state = stateFromPreset(name)
  if (state === undefined) return
  await writeState(session, state)
  /* The panel cannot read the preset file itself: keep the decorations it saved
   * so the first time this Session opens, its groups and notes match the prompt.
   * A whole-text preset has no per-section structure, so it has no layout. */
  if (preset !== undefined && state.whole === '' && (preset.layout !== '' || preset.notes !== '')) {
    writeSeed(session, { layout: preset.layout, notes: preset.notes })
  }
}

/**
 * Accept the panel's preset decorations, either as JSON or as a base64 JSON blob.
 * The blob is either a bare layout (older panels) or `{ layout, notes }`.
 * @param raw - command body or tool argument.
 * @returns `{ layout, notes }` compact JSON strings, empty when a part is absent.
 */
function decodeDecoration(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return { layout: '', notes: '' }
  const text = raw.trim()
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    try {
      parsed = JSON.parse(Buffer.from(text, 'base64').toString('utf8'))
    } catch {
      return { layout: '', notes: '' }
    }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return { layout: '', notes: '' }
  const compact = (value) => {
    if (value === undefined || value === null) return ''
    if (typeof value === 'string') return value
    try {
      return JSON.stringify(value)
    } catch {
      return ''
    }
  }
  if (parsed.layout !== undefined || parsed.notes !== undefined) {
    return { layout: compact(parsed.layout), notes: compact(parsed.notes) }
  }
  return { layout: compact(parsed), notes: '' }
}

/**
 * Every saved preset, newest first.
 * @returns `{ name, chars, savedAt }` entries.
 */
function listPresets() {
  let files = []
  try {
    files = readdirSync(presetDir()).filter(file => file.endsWith('.json'))
  } catch {
    return []
  }
  const presets = []
  for (const file of files) {
    try {
      const parsed = JSON.parse(readFileSync(join(presetDir(), file), 'utf8'))
      if (parsed === null || typeof parsed !== 'object' || typeof parsed.text !== 'string') continue
      presets.push({
        name: typeof parsed.name === 'string' && parsed.name !== '' ? parsed.name : file.replace(/\.json$/u, ''),
        chars: parsed.text.length,
        savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
      })
    } catch {
      // A hand-edited or half-written file is skipped, never fatal.
    }
  }
  /* The reserved preset is the baseline: it always sits at the top of the list. */
  return presets.sort((left, right) => {
    if (left.name === ORIGINAL_PRESET) return -1
    if (right.name === ORIGINAL_PRESET) return 1
    return right.savedAt.localeCompare(left.savedAt)
  })
}

/**
 * Read one preset.
 * @param name - preset name.
 * @returns `{ text, state, layout, notes }`, or `undefined` when missing.
 */
function readPreset(name) {
  try {
    const parsed = JSON.parse(readFileSync(presetPath(name), 'utf8'))
    if (parsed === null || typeof parsed !== 'object') return undefined
    return {
      text: typeof parsed.text === 'string' ? parsed.text : '',
      state: parsed.state !== null && typeof parsed.state === 'object' ? parsed.state : undefined,
      layout: typeof parsed.layout === 'string' ? parsed.layout : '',
      /* Notes are the panel's grey annotation bar, saved with the preset so a
       * new Session can show them again. */
      notes: typeof parsed.notes === 'string' ? parsed.notes : '',
    }
  } catch {
    return undefined
  }
}

/** An empty edit state. */
function emptyState() {
  return { sections: {}, added: [], whole: '' }
}

/**
 * Normalize one persisted payload into the current state shape.
 * @param parsed - JSON that came from a state file.
 * @returns the normalized state, or `undefined` when unusable.
 */
function normalizeState(parsed) {
  if (parsed === null || typeof parsed !== 'object') return undefined
  const state = emptyState()
  if (parsed.sections !== null && typeof parsed.sections === 'object') {
    for (const [sectionName, entry] of Object.entries(parsed.sections)) {
      /* Added paragraphs are restored from `added`; overrides keyed by their name
       * never applied to the prompt, and older versions could leave them behind. */
      if (sectionName.startsWith(`${SECTION_NAME}:`)) continue
      if (entry === null || typeof entry !== 'object') continue
      const op = entry.op
      if (op !== 'edit' && op !== 'disable' && op !== 'remove') continue
      state.sections[sectionName] = op === 'edit'
        ? { op, text: typeof entry.text === 'string' ? entry.text : '' }
        : { op }
    }
  }
  if (Array.isArray(parsed.added)) {
    for (const entry of parsed.added) {
      if (entry === null || typeof entry !== 'object') continue
      if (typeof entry.text !== 'string' || entry.text.trim() === '') continue
      const added = { id: typeof entry.id === 'string' ? entry.id : `add-${state.added.length + 1}`, text: entry.text }
      if (entry.disabled === true) added.disabled = true
      state.added.push(added)
    }
  }
  if (typeof parsed.whole === 'string' && parsed.whole.trim() !== '') state.whole = parsed.whole
  // Legacy shape from the first version: one appended or replacing body.
  if (typeof parsed.text === 'string' && parsed.text.trim() !== '') {
    state.added.push({ id: 'legacy', text: parsed.text })
  }
  return state
}

/**
 * Find one added paragraph by its dump name or bare id.
 * @param state - normalized state.
 * @param target - `prompt-studio:added:<id>` or `<id>`.
 * @returns the entry, or `undefined`.
 */
function findAdded(state, target) {
  if (target === '') return undefined
  return state.added.find(entry => `${SECTION_NAME}:${entry.id}` === target || entry.id === target)
}

/**
 * True when the state changes nothing.
 * @param state - normalized state.
 * @returns whether every collection is empty.
 */
function isEmptyState(state) {
  return Object.keys(state.sections).length === 0 && state.added.length === 0 && state.whole === ''
}

/**
 * Read the edit state of one Session: cache, then its file, then nothing.
 * @param session - the Session, when known.
 * @returns the state, or `undefined` when nothing is overridden.
 */
function readState(session) {
  if (session === undefined || session === null) return undefined
  const cached = memory.get(session)
  if (cached !== undefined) return cached
  if (consulted.has(session)) return undefined
  consulted.add(session)
  const id = session.id
  if (typeof id !== 'string' || id === '') return undefined
  try {
    const parsed = JSON.parse(readFileSync(storePath(id), 'utf8'))
    const state = normalizeState(parsed)
    if (state === undefined || isEmptyState(state)) return undefined
    memory.set(session, state)
    return state
  } catch {
    return undefined
  }
}

/**
 * Persist one edit state for a Session.
 * @param session - target Session.
 * @param state - normalized state.
 * @returns the storage label that accepted it.
 */
async function writeState(session, state) {
  if (session === undefined || session === null) return '未知'
  if (isEmptyState(state)) {
    memory.delete(session)
  } else {
    memory.set(session, state)
  }
  consulted.add(session)
  const id = session.id
  if (typeof id !== 'string' || id === '') return '内存'
  try {
    mkdirSync(storeDir(), { recursive: true })
    if (isEmptyState(state)) {
      rmSync(storePath(id), { force: true })
    } else {
      writeFileSync(storePath(id), JSON.stringify(state), 'utf8')
    }
    return '会话文件'
  } catch {
    return '内存'
  }
}

/**
 * Interpolate `{{name}}` references against the assembly's resolved variables.
 * @param text - section text that may reference prompt variables.
 * @param variables - resolved `name -> text` table from the assembly.
 * @returns the interpolated text.
 */
function interpolateVariables(text, variables) {
  if (!text.includes('{{')) return text
  const table = variables !== null && typeof variables === 'object' ? variables : {}
  return text.replace(/\{\{\s*([^{}\s]+)\s*\}\}/gu, (match, name) => {
    const value = table[name]
    return typeof value === 'string' ? value : match
  })
}

/**
 * Compose the prompt the next request would carry for this agent.
 * @param ctx - plugin context owning `systemPrompt`.
 * @param agent - agent whose assembly is requested.
 * @returns the rendered prompt text (empty when none).
 */
async function composePrompt(ctx, agent) {
  if (agent === undefined || agent === null) return ''
  try {
    const assembly = await ctx.systemPrompt.assemble({ agent, scope: agent })
    const parts = []
    for (const section of assembly.sections ?? []) {
      const raw = typeof section.text === 'string' ? section.text : ''
      if (raw.trim() === '') continue
      parts.push(interpolateVariables(raw, assembly.variables))
    }
    return parts.join('\n\n')
  } catch (error) {
    return `（无法组装当前提示词：${error instanceof Error ? error.message : String(error)}）`
  }
}

/**
 * Resolve the provider/model pair the current conversation already routes to.
 * @param agent - agent whose route is requested.
 * @returns the route, or undefined when nothing has been routed yet.
 */
function latestRoute(agent) {
  const session = agent?.session
  try {
    const config = session?.requestHeader?.()?.config
    if (config !== undefined && config !== null
      && typeof config.provider === 'string' && config.provider !== ''
      && typeof config.model === 'string' && config.model !== '') {
      return { provider: config.provider, model: config.model }
    }
  } catch (error) {
    /* Older session shapes do not expose requestHeader(); fall through. */
  }
  const options = agent?.options
  if (options !== undefined && options !== null
    && typeof options.provider === 'string' && options.provider !== ''
    && typeof options.model === 'string' && options.model !== '') {
    return { provider: options.provider, model: options.model }
  }
  return undefined
}

/**
 * Read one section's current text, including overrides and added paragraphs.
 * @param ctx - plugin context.
 * @param agent - agent whose assembly is requested.
 * @param name - section name as listed by `sections`.
 * @returns the text the panel shows for that section (empty when unknown).
 */
async function currentSectionText(ctx, agent, name) {
  if (agent === undefined || agent === null) return ''
  const session = agent.session
  try {
    const assembly = await ctx.systemPrompt.assemble({ agent, scope: agent })
    const section = (assembly.sections ?? []).find(item => item.name === name)
    if (section !== undefined) {
      const raw = typeof section.text === 'string' ? section.text : ''
      return interpolateVariables(raw, assembly.variables)
    }
  } catch (error) {
    /* Fall back to the stored state below. */
  }
  const state = session === undefined ? emptyState() : readState(session) ?? emptyState()
  const added = findAdded(state, name)
  if (added !== undefined) return added.text
  const base = session === undefined ? undefined : baseTexts.get(session)
  const original = base === undefined ? undefined : base.get(name)
  return typeof original === 'string' ? original : ''
}

/**
 * The `llm` service. A plugin that did not declare it in `inject` cannot read
 * `ctx.llm` (cordis throws "cannot get property ... without inject"), so `apply`
 * captures it through dynamic injection and hands it over here.
 */
let llmService = undefined

/** Prefer the context's own service, fall back to the injected handle. */
function llmOf(ctx) {
  try {
    if (ctx.llm !== undefined && ctx.llm !== null) return ctx.llm
  } catch {
    /* Not declared in `inject`: the captured service is the way in. */
  }
  return llmService
}

/**
 * Translate one section with the conversation's own model route.
 * Results are cached per Session and keyed by the source hash, so folding a
 * section away and back never bills a second request.
 * @param ctx - plugin context owning `llm`.
 * @param agent - agent whose route and text are used.
 * @param name - section name as listed by `sections`.
 * @param language - target language as typed (e.g. `简体中文`).
 * @param signal - optional cancellation signal.
 * @returns `{ hash, text, cached }`.
 */
async function translateSection(ctx, agent, name, language, signal) {
  const session = agent?.session
  const source = await currentSectionText(ctx, agent, name)
  if (source.trim() === '') throw new Error(`段落 ${name} 没有可翻译的正文。`)
  const hash = createHash('sha1').update(`${language}\n${source}`).digest('hex').slice(0, 16)
  const cache = readTranslations(session)
  const cached = cache[name]
  if (cached !== undefined && cached.hash === hash && typeof cached.text === 'string') {
    return { hash, text: cached.text, cached: true }
  }
  const route = latestRoute(agent)
  if (route === undefined) throw new Error('找不到当前会话的模型路由（provider/model），无法翻译。')
  const llm = llmOf(ctx)
  if (llm === undefined || llm === null || typeof llm.stream !== 'function') {
    throw new Error('宿主没有挂载 llm 服务，无法翻译。')
  }
  const instruction = [
    `Translate the text below into ${language}.`,
    'Keep Markdown, code, identifiers, file paths, and line breaks exactly as they are.',
    'Do not add explanations, notes, headings, or a preamble; output only the translation.',
  ].join(' ')
  /* Reasoning tokens share the output budget: a tight cap on a long section can
   * be spent entirely on thinking and leave no text. Translation needs no
   * chain-of-thought, so ask for the least effort the route advertises. */
  let reasoningEffort
  if (typeof llm.resolveModelInfo === 'function') {
    try {
      const info = await llm.resolveModelInfo(route.provider, route.model, signal)
      const efforts = info?.reasoning?.efforts
      if (Array.isArray(efforts) && efforts.length > 0 && typeof efforts[0]?.id === 'string') {
        /* Shipped least-first by the adapter, so the first entry is the cheapest. */
        reasoningEffort = efforts[0].id
      }
    } catch {
      /* Capability lookup is optional: the adapter default still works. */
    }
  }
  const maxTokens = Math.min(16000, Math.max(4096, Math.ceil(source.length * 1.2) + 1024))
  let translated = ''
  let finish
  const stream = llm.stream({
    provider: route.provider,
    model: route.model,
    messages: [{ role: 'user', content: [{ type: 'text', text: `${instruction}\n\n---\n\n${source}` }] }],
    maxTokens,
    ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
    ...(signal === undefined ? {} : { signal }),
  })
  for await (const chunk of stream) {
    if (chunk === null || typeof chunk !== 'object') continue
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') translated += chunk.text
    if (chunk.type === 'finish') {
      const reason = chunk.reason
      finish = reason
      if (reason !== undefined && (reason.kind === 'error' || reason.kind === 'aborted')) {
        const failure = reason.failure
        throw new Error(failure?.message ?? failure?.code ?? `模型返回 ${reason.kind}`)
      }
    }
  }
  if (finish?.kind === 'max-tokens') {
    throw new Error('模型输出达到上限（max tokens），译文被截断；请重试。')
  }
  const text = translated.trim()
  if (text === '') throw new Error('模型没有返回译文。')
  cache[name] = { hash, language, text, at: new Date().toISOString() }
  writeTranslations(session, cache)
  return { hash, text, cached: false }
}

/**
 * List the live sections of one agent's prompt, after overrides.
 * @param ctx - plugin context.
 * @param agent - agent whose assembly is requested.
 * @returns rows describing every section, or an error row.
 */
async function listSections(ctx, agent) {
  if (agent === undefined || agent === null) return { rows: [], error: '当前没有可操作的会话。' }
  try {
    const assembly = await ctx.systemPrompt.assemble({ agent, scope: agent })
    const state = readState(agent.session) ?? emptyState()
    const rows = []
    for (const section of assembly.sections ?? []) {
      const name = typeof section.name === 'string' ? section.name : '(未命名)'
      const raw = typeof section.text === 'string' ? section.text : ''
      if (raw.trim() === '') continue
      const override = state.sections[name]
      rows.push({
        name,
        description: describeSection(name),
        length: interpolateVariables(raw, assembly.variables).length,
        state: override === undefined ? 'active' : override.op === 'edit' ? 'edited' : 'disabled',
      })
    }
    for (const entry of state.added) {
      const name = `${SECTION_NAME}:${entry.id}`
      const entryState = entry.disabled === true ? 'added-disabled' : 'added'
      /* A live added paragraph is already one of the assembled sections above;
       * only describe it once. */
      const existing = rows.find(row => row.name === name)
      if (existing !== undefined) {
        existing.description = '你自己添加的段落'
        existing.state = entryState
        continue
      }
      rows.push({
        name,
        description: '你自己添加的段落',
        length: entry.text.length,
        state: entryState,
      })
    }
    const seen = new Set(rows.map(row => row.name))
    for (const [name, override] of Object.entries(state.sections)) {
      if (seen.has(name) || override.op === 'edit') continue
      rows.push({
        name,
        description: describeSection(name),
        length: 0,
        state: override.op === 'disable' ? 'disabled' : 'removed',
      })
    }
    return { rows, chars: rows.reduce((sum, row) => sum + (row.state === 'added-disabled' ? 0 : row.length), 0), error: undefined }
  } catch (error) {
    return { rows: [], error: `无法组装当前提示词：${error instanceof Error ? error.message : String(error)}` }
  }
}

/** Read the newest delivered system message from the Session log. */
function loggedPrompt(session) {
  const events = typeof session?.ownEvents === 'function' ? session.ownEvents() : []
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type !== 'system/message') continue
    const content = event.data?.content
    if (typeof content === 'string') return content
    if (Array.isArray(content)) {
      return content
        .map(block => (typeof block?.text === 'string' ? block.text : ''))
        .filter(text => text !== '')
        .join('\n')
    }
  }
  return ''
}

/** Current edit state as a one-line report. */
function describeState(session) {
  const state = readState(session)
  if (state === undefined) return '未设置覆盖（使用原系统提示词）。'
  if (state.whole !== '') return `预设提示词生效中（${state.whole.length} 字符）：它整体替换了原系统提示词。`
  const edited = Object.values(state.sections).filter(entry => entry.op === 'edit').length
  const disabled = Object.values(state.sections).filter(entry => entry.op !== 'edit').length
  const offAdded = state.added.filter(entry => entry.disabled === true).length
  const addedPart = offAdded === 0 ? `追加 ${state.added.length} 段` : `追加 ${state.added.length} 段（停用 ${offAdded} 段）`
  return `覆盖生效中：改写 ${edited} 段、注释/删除 ${disabled} 段、${addedPart}。`
}

/**
 * Render every section with its full text, for the panel.
 * @param ctx - plugin context.
 * @param agent - agent whose assembly is requested.
 * @returns the dump text, or an error message.
 */
async function dumpSections(ctx, agent) {
  if (agent === undefined || agent === null) return '当前没有可操作的会话。'
  try {
    const assembly = await ctx.systemPrompt.assemble({ agent, scope: agent })
    const state = readState(agent.session) ?? emptyState()
    const lines = ['# prompt-studio:dump 1']
    const emitted = new Set()
    for (const section of assembly.sections ?? []) {
      const name = typeof section.name === 'string' ? section.name : '(未命名)'
      const text = interpolateVariables(typeof section.text === 'string' ? section.text : '', assembly.variables)
      const override = state.sections[name]
      if (text.trim() === '' && override === undefined) continue
      emitted.add(name)
      const label = override === undefined
        ? (name.startsWith(`${SECTION_NAME}:`) ? 'added' : 'active')
        : override.op === 'edit' ? 'edited' : override.op === 'disable' ? 'disabled' : 'removed'
      lines.push(`@@ ${name} | ${label} | ${describeSection(name)}`)
      lines.push(text)
    }
    for (const [name, override] of Object.entries(state.sections)) {
      if (emitted.has(name)) continue
      lines.push(`@@ ${name} | ${override.op === 'disable' ? 'disabled' : 'removed'} | ${describeSection(name)}`)
      /* The section is gone from the assembly; reuse the text seen before filtering
       * so the panel can still report its length. */
      const remembered = baseTexts.get(agent.session)?.get(name)
      if (typeof remembered === 'string' && remembered !== '') {
        lines.push(interpolateVariables(remembered, assembly.variables))
      }
    }
    /* Added paragraphs that are turned off never reach the assembly, so emit them here. */
    for (const entry of state.added) {
      const name = `${SECTION_NAME}:${entry.id}`
      if (emitted.has(name)) continue
      lines.push(`@@ ${name} | added-disabled | 你自己添加的段落`)
      lines.push(entry.text)
    }
    return lines.join('\n')
  } catch (error) {
    return `无法组装当前提示词：${error instanceof Error ? error.message : String(error)}`
  }
}

/** Render the section table the panel parses. */
function formatSections(result) {
  if (result.error !== undefined) return result.error
  if (result.rows.length === 0) return '本会话的提示词没有可编辑的段落（可能为空）。'
  const lines = [`共 ${result.rows.length} 段，合计 ${result.chars} 字符：`]
  result.rows.forEach((row, index) => {
    lines.push(`${index + 1} | ${row.name} | ${row.description} | ${row.length} | ${row.state}`)
  })
  return lines.join('\n')
}

/**
 * Execute one Prompt Panel action.
 * @param ctx - plugin context.
 * @param agent - calling agent.
 * @param args - `{ action, name?, text? }`.
 * @returns `{ ok, report }`.
 */
/**
 * Load one saved preset into a Session, layout line included.
 * @param session - Session that owns the prompt.
 * @param name - preset name.
 * @returns the same `{ ok, report }` shape the actions return.
 */
async function applyPresetToSession(session, name) {
  const preset = readPreset(name)
  if (preset === undefined) return { ok: false, report: `没有找到预设「${name}」。` }
  const restored = preset.state === undefined ? undefined : normalizeState(preset.state)
  // A preset written by this version always carries a state object, even when
  // every collection is empty (layout-only preset). That must restore an
  // unedited prompt, not the flattened `text` blob.
  const structured = restored !== undefined && restored.whole === ''
  const next = structured ? restored : emptyState()
  if (!structured) next.whole = preset.text
  const storage = await writeState(session, next)
  /* Keep the decorations beside the Session state: opening this Session in a
   * browser without its localStorage then still gets the preset's groups. */
  if (structured && (preset.layout !== '' || preset.notes !== '')) {
    writeSeed(session, { layout: preset.layout, notes: preset.notes })
  } else {
    clearSeed(session)
  }
  const detail = structured
    ? `${Object.keys(next.sections).length} 段改写/停用、${next.added.length} 段自定义`
    : '整份文本'
  // Always answer with a layout line, empty presets included: the panel
  // replaces its local layout with this one, so a preset that carries no
  // groups must also drop the groups the panel invented afterwards.
  const layoutJson = preset.layout === '' ? '{}' : preset.layout
  const layoutLine = `\n# prompt-studio:layout ${Buffer.from(layoutJson, 'utf8').toString('base64')}`
  /* Notes are optional: a preset saved before they were stored carries none, and
   * the panel then keeps whatever notes that browser already had. */
  const notesLine = preset.notes === '' ? '' : `\n# prompt-studio:notes ${Buffer.from(preset.notes, 'utf8').toString('base64')}`
  const layoutNote = preset.layout === '' ? '分组布局已重置为默认。' : '段落结构与分组已恢复。'
  return {
    ok: true,
    report: `已应用预设「${name}」（${detail}，存储：${storage}）。${structured ? layoutNote : '本会话的提示词整体替换为该文本。'}${layoutLine}${notesLine}`,
  }
}

async function runAction(ctx, agent, args) {
  const session = agent?.session
  const action = typeof args?.action === 'string' ? args.action : 'show'
  const target = typeof args?.name === 'string' ? args.name : ''
  const body = typeof args?.text === 'string' ? args.text : ''
  const scopeArg = typeof args?.scope === 'string' ? args.scope : ''

  if (action === 'sections' || action === 'list') {
    const result = await listSections(ctx, agent)
    return { ok: result.error === undefined, report: formatSections(result) }
  }

  if (action === 'dump' || action === 'full') {
    return { ok: true, report: await dumpSections(ctx, agent) }
  }

  if (action === 'translate' || action === 'trans') {
    if (session === undefined) return { ok: false, report: '当前没有可操作的会话。' }
    if (target === '') return { ok: false, report: '缺少 name：请提供要翻译的段落名。' }
    const language = typeof args?.language === 'string' && args.language.trim() !== ''
      ? args.language.trim()
      : '简体中文'
    try {
      const result = await translateSection(ctx, agent, target, language, args?.signal)
      return { ok: true, report: `# prompt-studio:translation ${result.hash} ${result.text.length}\n${result.text}` }
    } catch (error) {
      return { ok: false, report: `翻译失败：${error instanceof Error ? error.message : String(error)}` }
    }
  }

  if (action === 'clear' || action === 'clearall' || action === 'off') {
    if (session === undefined) return { ok: false, report: '当前没有可操作的会话。' }
    clearSeed(session)
    const storage = await writeState(session, emptyState())
    return { ok: true, report: `已清除本会话的全部提示词修改（存储：${storage}）。原系统提示词恢复生效。` }
  }

  if (session === undefined) return { ok: false, report: '当前没有可操作的会话。' }

  /* The panel cannot read the preset file: hand it the layout and notes the
   * default preset seeded into this Session, so a new conversation opens with
   * its groups and annotations instead of the generic fallbacks. */
  if (action === 'seed' || action === 'bootstrap') {
    const seed = readSeed(session)
    if (seed === undefined) return { ok: true, report: '# prompt-studio:seed' }
    const lines = ['# prompt-studio:seed']
    if (seed.layout !== '') lines.push(`# prompt-studio:layout ${Buffer.from(seed.layout, 'utf8').toString('base64')}`)
    if (seed.notes !== '') lines.push(`# prompt-studio:notes ${Buffer.from(seed.notes, 'utf8').toString('base64')}`)
    return { ok: true, report: lines.join('\n') }
  }

  const state = readState(session) ?? emptyState()

  if (action === 'edit') {
    if (target === '') return { ok: false, report: '缺少 name：请提供要改写的段落名。' }
    if (body.trim() === '') return { ok: false, report: '缺少 text：请提供新的段落正文。' }
    if (target === PRESET_SECTION && state.whole !== '') {
      state.whole = body
      const presetStorage = await writeState(session, state)
      return { ok: true, report: `已改写预设提示词（${body.length} 字符，存储：${presetStorage}）。下一轮请求生效。` }
    }
    const added = findAdded(state, target)
    if (added !== undefined) {
      added.text = body
      const addedStorage = await writeState(session, state)
      return { ok: true, report: `已改写自定义段落（${body.length} 字符，存储：${addedStorage}）。下一轮请求生效。` }
    }
    state.sections[target] = { op: 'edit', text: body }
    const storage = await writeState(session, state)
    return { ok: true, report: `已改写段落 ${target}（${body.length} 字符，存储：${storage}）。下一轮请求生效。` }
  }

  if (action === 'disable' || action === 'remove') {
    if (target === '') return { ok: false, report: '缺少 name：请提供要处理的段落名。' }
    if (target === PRESET_SECTION && state.whole !== '') {
      state.whole = ''
      const presetStorage = await writeState(session, state)
      return { ok: true, report: `已取消预设提示词，回到原始系统提示词（存储：${presetStorage}）。` }
    }
    const addedEntry = findAdded(state, target)
    if (addedEntry !== undefined) {
      addedEntry.disabled = true
      const addedStorage = await writeState(session, state)
      return { ok: true, report: `已停用自定义段落：它不再进入提示词，可在它的「启用」处恢复（存储：${addedStorage}）。` }
    }
    state.sections[target] = { op: action }
    const storage = await writeState(session, state)
    return {
      ok: true,
      report: action === 'disable'
        ? `已注释段落 ${target}：它不再进入提示词，可随时恢复（存储：${storage}）。`
        : `已删除段落 ${target}：它不再进入提示词（存储：${storage}）。`,
    }
  }

  if (action === 'reset' || action === 'enable' || action === 'restore') {
    if (target === '') return { ok: false, report: '缺少 name：请提供要恢复的段落名。' }
    if (target === PRESET_SECTION && state.whole !== '') {
      state.whole = ''
      const presetStorage = await writeState(session, state)
      return { ok: true, report: `已取消预设提示词，回到原始系统提示词（存储：${presetStorage}）。` }
    }
    const addedReset = findAdded(state, target)
    if (addedReset !== undefined) {
      delete addedReset.disabled
      const addedStorage = await writeState(session, state)
      return { ok: true, report: `已启用自定义段落：它重新进入提示词（存储：${addedStorage}）。` }
    }
    delete state.sections[target]
    const storage = await writeState(session, state)
    return { ok: true, report: `已恢复段落 ${target} 的原始内容（存储：${storage}）。` }
  }

  if (action === 'add') {
    if (body.trim() === '') return { ok: false, report: '缺少 text：请提供要添加的段落正文。' }
    const id = `add-${Date.now().toString(36)}-${state.added.length + 1}`
    state.added.push({ id, text: body })
    const storage = await writeState(session, state)
    return { ok: true, report: `已添加段落 ${id}（${body.length} 字符，存储：${storage}）。它排在提示词末尾。` }
  }

  if (action === 'deladd') {
    if (target === '') return { ok: false, report: '缺少 name：请提供要删除的添加段落 id。' }
    const before = state.added.length
    state.added = state.added.filter(entry => `${SECTION_NAME}:${entry.id}` !== target && entry.id !== target)
    if (state.added.length === before) return { ok: false, report: `没有找到添加的段落 ${target}。` }
    const storage = await writeState(session, state)
    return { ok: true, report: `已删除添加的段落（存储：${storage}）。` }
  }

  if (action === 'text' || action === 'get') {
    if (target === '') return { ok: false, report: '缺少 name：请提供要查看的段落名。' }
    const result = await listSections(ctx, agent)
    const assembly = await ctx.systemPrompt.assemble({ agent, scope: agent })
    const section = (assembly.sections ?? []).find(item => item.name === target)
    if (section === undefined) {
      const added = (readState(session)?.added ?? []).find(entry => `${SECTION_NAME}:${entry.id}` === target)
      if (added === undefined) return { ok: false, report: `没有找到段落 ${target}（共 ${result.rows.length} 段）。` }
      return { ok: true, report: added.text }
    }
    return { ok: true, report: interpolateVariables(section.text, assembly.variables) }
  }

  if (action === 'presets' || action === 'presetlist') {
    const presets = listPresets()
    if (presets.length === 0) return { ok: true, report: '还没有保存的预设。用「保存为预设」把当前提示词存下来。' }
    const defaults = readDefaults()
    const cwd = session?.header?.cwd
    const lines = [`共 ${presets.length} 个预设：`]
    for (const preset of presets) {
      const when = preset.savedAt === '' ? '' : ` · ${preset.savedAt.slice(0, 10)}`
      const markers = []
      if (defaults.global === preset.name) markers.push('全局默认')
      if (typeof cwd === 'string' && cwd !== '' && defaults.workspaces[cwd] === preset.name) markers.push('工作区默认')
      const suffix = markers.length === 0 ? '' : ` · ${markers.join('、')}`
      lines.push(`${preset.name} | ${preset.chars} 字符${when}${suffix}`)
    }
    return { ok: true, report: lines.join('\n') }
  }

  if (action === 'saveoriginal' || action === 'storeoriginal') {
    const name = target === '' ? ORIGINAL_PRESET : target
    let text = pristinePrompt(session)
    if (text.trim() === '') {
      /* No assembly seen yet: one assemble populates the pristine snapshot. */
      await ctx.systemPrompt.assemble({ agent, scope: agent })
      text = pristinePrompt(session)
    }
    if (text.trim() === '') return { ok: false, report: '还没有看到过本会话的系统提示词，暂时无法保存原始版本。' }
    try {
      mkdirSync(presetDir(), { recursive: true })
      writeFileSync(presetPath(name), JSON.stringify({
        name,
        text,
        /* The untouched prompt needs no edit state: applying it restores the
         * original sections instead of flattening everything into one blob. */
        state: emptyState(),
        layout: '',
        savedAt: new Date().toISOString(),
      }), 'utf8')
      return { ok: true, report: `已把原始系统提示词（${text.length} 字符，未含你的修改）保存为预设「${name}」。应用它会回到未修改的提示词。` }
    } catch (error) {
      return { ok: false, report: `保存原始提示词失败：${error && error.message ? error.message : error}` }
    }
  }

  if (action === 'defaults' || action === 'defaultlist') {
    const defaults = readDefaults()
    const cwd = session?.header?.cwd
    const workspace = typeof cwd === 'string' && cwd !== '' && typeof defaults.workspaces[cwd] === 'string' ? defaults.workspaces[cwd] : ''
    return {
      ok: true,
      report: [
        `全局默认：${defaults.global === '' ? '未设置' : defaults.global}`,
        `工作区默认（${typeof cwd === 'string' && cwd !== '' ? cwd : '未知'}）：${workspace === '' ? '未设置' : workspace}`,
      ].join('\n'),
    }
  }

  if (action === 'setdefault' || action === 'makedefault') {
    if (target === '') return { ok: false, report: '缺少 name：请提供要设为默认的预设名。' }
    if (readPreset(target) === undefined) return { ok: false, report: `没有找到预设「${target}」。` }
    const scope = scopeArg === 'global' ? 'global' : 'workspace'
    const defaults = readDefaults()
    if (scope === 'global') {
      defaults.global = target
    } else {
      const cwd = session?.header?.cwd
      if (typeof cwd !== 'string' || cwd === '') return { ok: false, report: '当前会话没有工作区目录，无法设置工作区默认；可以改用全局默认。' }
      defaults.workspaces[cwd] = target
    }
    writeDefaults(defaults)
    return {
      ok: true,
      report: scope === 'global'
        ? `已把「${target}」设为全局默认预设：以后新建的会话都会先应用它。`
        : `已把「${target}」设为当前工作区（${session.header.cwd}）的默认预设：在这个工作区新建的会话都会先应用它。`,
    }
  }

  if (action === 'cleardefault' || action === 'unsetdefault') {
    const scope = scopeArg === 'global' || scopeArg === 'workspace' ? scopeArg : 'all'
    const defaults = readDefaults()
    if (scope === 'all') {
      defaults.global = ''
      defaults.workspaces = {}
    } else if (scope === 'global') {
      defaults.global = ''
    } else {
      const cwd = session?.header?.cwd
      if (typeof cwd === 'string' && cwd !== '') delete defaults.workspaces[cwd]
    }
    writeDefaults(defaults)
    const label = scope === 'all' ? '全部默认' : scope === 'global' ? '全局默认' : '当前工作区的默认'
    return { ok: true, report: `已清除${label}。之后的会话不再自动应用预设。` }
  }

  if (action === 'savepreset' || action === 'storepreset') {
    if (target === '') return { ok: false, report: '缺少 name：请给预设起个名字。' }
    const text = await composePrompt(ctx, agent)
    if (text.trim() === '') return { ok: false, report: '当前提示词为空，没有可保存的内容。' }
    const decoration = decodeDecoration(typeof args?.layout === 'string' && args.layout !== '' ? args.layout : body)
    try {
      mkdirSync(presetDir(), { recursive: true })
      const payload = {
        name: target,
        text,
        // Segment edits are stored as edits, so loading the preset keeps the
        // per-section structure instead of flattening it into one paragraph.
        state: { sections: state.sections, added: state.added, whole: state.whole },
        layout: decoration.layout,
        notes: decoration.notes,
        savedAt: new Date().toISOString(),
      }
      writeFileSync(presetPath(target), JSON.stringify(payload), 'utf8')
      const parts = [`${state.added.length} 段自定义`]
      if (Object.keys(state.sections).length > 0) parts.push(`${Object.keys(state.sections).length} 段改写/停用`)
      if (decoration.layout !== '') parts.push('含分组布局')
      if (decoration.notes !== '') parts.push('含注释')
      return {
        ok: true,
        report: `已把当前提示词（${text.length} 字符，${parts.join('、')}）保存为预设「${target}」。`,
      }
    } catch (error) {
      return { ok: false, report: `保存预设失败：${error && error.message ? error.message : error}` }
    }
  }

  if (action === 'loadpreset' || action === 'applypreset') {
    if (target === '') return { ok: false, report: '缺少 name：请提供要应用的预设名。' }
    return applyPresetToSession(session, target)
  }

  if (action === 'restoredefaults' || action === 'resetdefault') {
    const cwd = session?.header?.cwd
    const fallbackName = defaultFor(cwd)
    if (fallbackName !== '' && readPreset(fallbackName) !== undefined) {
      const applied = await applyPresetToSession(session, fallbackName)
      if (applied.ok) return { ok: true, report: `已恢复默认预设「${fallbackName}」。\n${applied.report}` }
    }
    const storage = await writeState(session, emptyState())
    clearSeed(session)
    const layoutLine = `\n# prompt-studio:layout ${Buffer.from('{}', 'utf8').toString('base64')}`
    return { ok: true, report: `已恢复默认（没有可用的默认预设，提示词回到原始状态；存储：${storage}）。${layoutLine}` }
  }

  if (action === 'delpreset' || action === 'rmpreset') {
    if (target === '') return { ok: false, report: '缺少 name：请提供要删除的预设名。' }
    if (target === ORIGINAL_PRESET) {
      return { ok: false, report: `「${ORIGINAL_PRESET}」是保留预设，不能删除；可以覆盖它的内容，或另存一份新的。` }
    }
    try {
      rmSync(presetPath(target), { force: true })
      /* A deleted preset must not stay selected as anyone's default. */
      const defaults = readDefaults()
      let changed = false
      if (defaults.global === target) {
        defaults.global = ''
        changed = true
      }
      for (const [directory, name] of Object.entries(defaults.workspaces)) {
        if (name !== target) continue
        delete defaults.workspaces[directory]
        changed = true
      }
      if (changed) writeDefaults(defaults)
      return { ok: true, report: `已删除预设「${target}」。${changed ? '它原本是默认预设，默认设置也一并清除。' : ''}` }
    } catch (error) {
      return { ok: false, report: `删除预设失败：${error && error.message ? error.message : error}` }
    }
  }

  if (action === 'status' || action === 'state') {
    return { ok: true, report: describeState(session) }
  }

  // show (default)
  const prompt = await composePrompt(ctx, agent)
  const logged = prompt.trim() === '' ? loggedPrompt(session) : ''
  const content = prompt.trim() !== '' ? prompt : logged
  return {
    ok: true,
    report: [
      describeState(session),
      `\n完整系统提示词（${content.length} 字符）：\n`,
      content.trim() === '' ? '（空：本会话没有系统提示词）' : content,
    ].join('\n'),
  }
}

/** Build the `prompt_studio` tool definition (registry-ready, no helper import). */
function createTool(ctx) {
  return {
    name: 'prompt_studio',
    description: [
      'Inspect or edit the effective system prompt of the current conversation, section by section.',
      '`sections` lists the prompt parts with their purpose; `text` returns one part verbatim;',
      '`edit` replaces one part; `disable` comments it out; `remove` deletes it; `reset` restores it;',
      '`add` appends a new paragraph; `deladd` drops one added paragraph; `clear` drops every change;',
      '`show` returns the full prompt; `status` reports the edit state.',
      '`presets` lists saved local presets; `savepreset` stores the current full prompt under a name;',
      '`loadpreset` replaces this Session prompt with one; `delpreset` removes one.',
      '`saveoriginal` stores the untouched prompt as a preset; `defaults` reports the default preset;',
      '`setdefault` selects a workspace or global default (`scope: workspace|global`); `cleardefault` clears it; `restoredefaults` drops every change and reloads the default preset (or the untouched prompt when none is set).',
      'Changes apply to this Session only and never edit deployment files.',
      '`translate` returns one section translated by the conversation\'s own model route (`language` defaults to Simplified Chinese).',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['show', 'sections', 'dump', 'text', 'status', 'edit', 'disable', 'remove', 'reset', 'add', 'deladd', 'clear', 'presets', 'savepreset', 'loadpreset', 'delpreset', 'saveoriginal', 'defaults', 'setdefault', 'cleardefault', 'restoredefaults', 'translate'],
          description: 'What to do with the conversation system prompt.',
        },
        name: {
          type: 'string',
          description: 'Section name for text/edit/disable/remove/reset/deladd, or preset name for the preset actions.',
        },
        scope: {
          type: 'string',
          enum: ['workspace', 'global', 'all'],
          description: 'Default scope for setdefault (workspace|global) and cleardefault (workspace|global|all).',
        },
        text: {
          type: 'string',
          description: 'Paragraph body for edit/add, or the JSON/base64 layout for savepreset.',
        },
        layout: {
          type: 'string',
          description: 'Optional JSON layout (groups, assignment, order) to store with savepreset.',
        },
        language: {
          type: 'string',
          description: 'Target language for translate, e.g. 简体中文 or English. Defaults to 简体中文.',
        },
      },
      required: ['action'],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          report: { type: 'string' },
        },
        required: ['ok', 'report'],
      },
      render(_args, value) {
        return [{ type: 'text', text: typeof value?.report === 'string' ? value.report : '' }]
      },
    },
    async execute(args, exec) {
      return runAction(ctx, exec?.agent, args ?? {})
    },
  }
}

/**
 * Decode the one-line escapes a composer or the GUI panel can send.
 * @param text - raw command argument text.
 * @returns the text with `\n`, `\t` and `\\` decoded.
 */
function unescapeBody(text) {
  let out = ''
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char !== '\\' || index + 1 >= text.length) {
      out += char
      continue
    }
    const next = text[index + 1]
    index += 1
    if (next === 'n') out += '\n'
    else if (next === 't') out += '\t'
    else out += next
  }
  return out
}

/** Parse `/prompt` input into an action payload. */
function parseCommandInput(rawInput) {
  const text = typeof rawInput === 'string' ? rawInput.trim() : ''
  if (text === '') return { action: 'sections' }
  const space = text.search(/\s/u)
  const verb = (space === -1 ? text : text.slice(0, space)).toLowerCase()
  const rest = space === -1 ? '' : text.slice(space + 1)
  const splitOnce = () => {
    const gap = rest.search(/\s/u)
    return gap === -1 ? [rest, ''] : [rest.slice(0, gap), unescapeBody(rest.slice(gap + 1))]
  }
  switch (verb) {
    case 'sections':
    case 'list':
    case 'presets':
    case 'presetlist':
    case 'defaults':
    case 'defaultlist':
    case 'dump':
    case 'full':
    case 'show':
    case 'status':
    case 'state':
    case 'clear':
    case 'clearall':
    case 'off':
      return { action: verb }
    case 'text':
    case 'get':
    case 'reset':
    case 'enable':
    case 'restore':
    case 'disable':
    case 'remove':
    case 'deladd':
    case 'savepreset':
    case 'storepreset': {
      // `/prompt savepreset <name> ::<base64 layout>` keeps names with spaces intact.
      const marker = rest.lastIndexOf(' ::')
      if (marker === -1) return { action: verb, name: rest.trim() }
      return { action: verb, name: rest.slice(0, marker).trim(), text: rest.slice(marker + 3).trim() }
    }
    case 'loadpreset':
    case 'applypreset':
    case 'delpreset':
    case 'rmpreset':
      return { action: verb, name: rest.trim() }
    case 'saveoriginal':
    case 'storeoriginal':
      return { action: verb, name: rest.trim() }
    case 'setdefault':
    case 'makedefault': {
      const [scope, name] = splitOnce()
      return { action: verb, scope: scope.trim().toLowerCase(), name: name.trim() }
    }
    case 'cleardefault':
    case 'unsetdefault':
      return { action: verb, scope: rest.trim().toLowerCase() }
    case 'restoredefaults':
    case 'resetdefault':
      return { action: 'restoredefaults' }
    case 'seed':
    case 'bootstrap':
      return { action: 'seed' }
    case 'translate':
    case 'trans':
      return { action: 'translate', name: rest.trim() }

    case 'edit': {
      const [name, body] = splitOnce()
      return { action: verb, name, text: body }
    }
    case 'add':
      return { action: 'add', text: unescapeBody(rest) }
    case 'set': {
      // Legacy: bare body becomes one appended paragraph.
      return { action: 'add', text: unescapeBody(rest) }
    }
    default:
      return { action: 'add', text: unescapeBody(text) }
  }
}

/**
 * Register the waterfall listener, the tool, and `/prompt`.
 * @param ctx - plugin context.
 */
export function apply(ctx) {
  ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
    const assembly = await next()
    const agent = context?.agent
    if (agent === undefined || agent === null) return assembly
    if (Array.isArray(_assembly?.sections)) rememberBase(agent.session, _assembly)
    const state = readState(agent.session)
    if (state === undefined || !Array.isArray(assembly?.sections)) return assembly
    /* A saved preset is a complete prompt: it replaces every section. */
    if (state.whole !== '') {
      assembly.sections.splice(0, assembly.sections.length, {
        name: PRESET_SECTION,
        order: SECTION_ORDER,
        text: state.whole,
        interpolate: false,
      })
      return assembly
    }
    const kept = []
    for (const section of assembly.sections) {
      /* Added paragraphs are rebuilt from the state below; a copy left in the
       * assembly (same waterfall running twice, or a reused assembly) must not
       * appear twice. */
      if (typeof section.name === 'string' && section.name.startsWith(`${SECTION_NAME}:`)) continue
      const override = state.sections[section.name]
      if (override !== undefined && override.op !== 'edit') continue
      if (override !== undefined && override.op === 'edit') {
        kept.push({ ...section, text: override.text, interpolate: false })
        continue
      }
      kept.push(section)
    }
    for (const entry of state.added) {
      if (entry.disabled === true) continue
      kept.push({
        name: `${SECTION_NAME}:${entry.id}`,
        order: SECTION_ORDER,
        text: entry.text,
        interpolate: false,
      })
    }
    assembly.sections.splice(0, assembly.sections.length, ...kept)
    return assembly
  })

  /* A brand-new Session starts with the workspace (or global) default preset. */
  ctx.on('agent/created', ({ agent }) => {
    void seedSessionFromDefault(agent?.session).catch((error) => {
      console.warn(`[prompt-studio] could not apply the default preset: ${error instanceof Error ? error.message : String(error)}`)
    })
  })

  ctx.inject(['tools'], (toolsCtx) => {
    toolsCtx.tools.register(createTool(ctx))
  })

  /* `llm` is not in `inject`, so it is captured through dynamic injection: the
   * callback runs once the service exists, wherever this plugin is mounted. */
  ctx.inject(['llm'], (llmCtx) => {
    llmService = llmCtx.llm
  })

  ctx.inject(['commands'], (commandCtx) => {
    commandCtx.commands.register({
      definitionId: 'dsh-prompt-panel',
      name: 'prompt',
      description: '查看并逐段修改本会话的系统提示词',
      input: { hint: 'dump | sections | show | text <name> | edit <name> <body> | disable <name> | remove <name> | reset <name> | add <body> | clear | presets | savepreset <name> | loadpreset <name> | delpreset <name> | saveoriginal [name] | defaults | setdefault workspace|global <name> | cleardefault workspace|global|all | restoredefaults | translate <name>' },
      async handler(invocation) {
        const result = await runAction(ctx, invocation.agent, parseCommandInput(invocation.rawInput))
        return result.ok ? { kind: 'success', text: result.report } : { kind: 'error', text: result.report }
      },
    })
  })
}
