/**
 * Prompt Panel — the client half.
 *
 * Adds a right-sidebar pane that shows every system-prompt section in full,
 * with a note bar and an inline editor on each card. A card can be folded so a
 * long section does not crowd the list. Every write is submitted as a
 * `/prompt …` command, so the host plugin stays the only writer and the
 * conversation keeps an audit trail.
 *
 * The pane injects only published slots and the `commands` remote; it never
 * depends on a private protocol.
 */

window.__ModuleLoader__.load({
  id: 'dsh-prompt-panel',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    /* react-dom is not part of the documented module table; probe for it and fall back. */
    let ReactDOM = null
    try {
      ReactDOM = require('react-dom')
    } catch (error) {
      ReactDOM = null
    }
    /* Reserved preset written by `saveoriginal`; the host refuses to delete it. */
    const ORIGINAL_PRESET = '原始提示词'

    const ID = 'dsh-prompt-panel'
    const NS = 'promptStudio'
    const KIND = 'prompt-studio'

    const zh = {
      title: '提示词',
      guide: '逐段查看并直接修改本会话的系统提示词',
      intro: '读出本次对话实际发送的系统提示词；每一段都完整展示，可直接在框里改写。',
      view: '查看系统提示词',
      sectionCount: (count, chars) => `共 ${count} 段 · ${chars} 字符`,
      loadedLabel: '已读取系统提示词',
      loading: '正在读取系统提示词…',
          collapseGroups: '折叠全部分组',
      collapseSections: '折叠全部段落',
      expandAll: '全部展开',
      expandGroups: '展开全部分组',
      expandSections: '展开全部段落',
      chars: count => `${count} 字符`,
      collapse: '折叠',
      expand: '展开',
      remove: '删除',
      restore: '恢复',
      enable: '启用',
      enableHint: '启用或停用这一段',
      save: '保存',
      revert: '撤销改动',
      cancelAdd: '取消添加',
      addSection: '添加新段落',
      clearAll: '恢复默认',
      confirmClearTitle: '确定恢复默认吗？',
      confirmClearMessage: '所有段落改动、添加的段落和分组布局都会撤销；设了默认预设就恢复成那份预设，否则回到原始提示词。',
      confirmRemoveTitle: '确定删除这一段落吗？',
      confirmRemoveMessage: (name, chars) => `${name}（${chars} 字符）将不再进入提示词；之后可以在它的「启用」处恢复。`,
      confirmRemoveAddedMessage: (name, chars) => `${name}（${chars} 字符）是新增的段落，删除后内容就没有了。`,
      confirmRemoveGroupTitle: '确定删除这个分组吗？',
      confirmRemoveCustomGroupMessage: (count, added) => count === 0
        ? '这个空分组会被删除。'
        : added === count
          ? `分组和组内 ${count} 段新增段落都会被删除，内容就没有了。`
          : added > 0
            ? `分组会被删除，组内 ${count - added} 段回到原来的分组；你添加的 ${added} 段会一并删除。`
            : `分组会被删除，组内 ${count} 段会回到原来的分组，内容不变。`,
      confirmYes: '确认',
      savePreset: '保存为预设',
      savePresetTitle: '保存为预设',
      savePresetHint: '把此刻生效的完整系统提示词存成一份本地预设，之后可在任何会话里应用。',
      presetNamePlaceholder: '预设名，例如：简洁版',
      savePresetConfirm: '保存',
      savePresetEmpty: '先给预设起个名字。',
      overwritePresetTitle: '已存在同名预设',
      overwritePresetMessage: name => `「${name}」已经存在，保存会覆盖它。确定替换吗？`,
      presets: '预设',
      presetsTitle: '本地预设',
      presetsEmpty: '还没有保存的预设。',
      applyPreset: '应用',
      applyPresetTitle: '应用这个预设？',
      applyPresetMessage: name => `「${name}」会整体替换本会话的系统提示词。`,
      deletePreset: '删除',
      deletePresetTitle: '删除这个预设？',
      deletePresetMessage: name => `「${name}」会从本地删除，无法撤销。`,
      defaultAskTitle: '设为默认预设？',
      defaultAskMessage: name => `「${name}」已保存。要让它成为默认预设吗？默认预设会在新建会话时自动应用。`,
      defaultAskMessageApplied: name => `「${name}」已应用。要让它成为默认预设吗？默认预设会在新建会话时自动应用。`,
      setWorkspaceDefault: '设为当前工作区的默认',
      setGlobalDefault: '设为全局默认',
      noDefault: '不设置',
      closeDialog: '关闭',
      cancel: '取消',
      empty: '本会话的提示词没有可编辑的段落。',
      noDraft: '内容不能为空；要移除这一段请点「删除」。',
      state: {
        active: '生效中',
        edited: '已改写',
        disabled: '已停用',
        removed: '已删除',
        added: '自定义',
        'added-disabled': '自定义 · 已停用',
      },
      notePlaceholder: '添加注释…（只显示在这里，不会发送给模型）',
      noteHint: '这一段的注释，默认是用途说明；改掉后点 ↺ 可以恢复',
      resetNote: '恢复默认说明',
      addPlaceholder: '新段落的内容…它会追加到提示词末尾。',
      addName: '新段落',
      addGroupPick: '加入分组：',
      addNotePlaceholder: '给这一段写个注释（只留在面板里，不会发送给模型）',
      groupMeta: (count, chars) => `${count} 段 · ${chars} 字符`,
      groupTools: '工具指引',
      groupPersona: '部署人格',
      groupIdentity: '产品身份',
      groupContext: '上下文说明',
      groupSurface: '界面说明',
      groupSource: '实现来源',
      groupCustom: '自定义段落',
      groupOther: '其它段落',
      groupEnableHint: '启用或停用这一组的所有段落',
      newGroup: '新建分组',
      groupName: '分组名称，直接改',
      removeGroupTitle: '删除这个分组（段落到回原来的组）',
      dragHint: '拖动段落可以调整顺序，也可以拖进别的分组；拖动分组左侧的 ⠿ 可以调整分组顺序。',
      dragGroupHint: '拖动这个分组，调整分组的先后',
      tip: '保存会以 `/prompt …` 命令提交，对话里会多一条命令记录。',
      dirty: '未保存',
      saved: '已保存',
      translate: '译文',
      translating: '翻译中…',
      translateFailed: '翻译失败',
      retranslate: '重新翻译',
      translateNow: '翻译',
      showTranslation: '展开译文',
      hideTranslation: '收起译文',
      autoTranslate: '自动翻译',
      autoTranslateHint: '展开段落时自动翻译成中文；每次新内容会调用一次模型',
      translationOff: '（这一段已停用，译文仍按原文生成）',
    }
    const en = {
      title: 'Prompt',
      guide: 'Read and edit this conversation system prompt, section by section',
      intro: 'Read what this conversation sends. Every section is shown in full and can be edited in place.',
      view: 'View system prompt',
      sectionCount: (count, chars) => `${count} sections · ${chars} characters`,
      loadedLabel: 'System prompt loaded',
      loading: 'Reading the system prompt…',
          collapseGroups: 'Collapse groups',
      collapseSections: 'Collapse sections',
      expandAll: 'Expand all',
      expandGroups: 'Expand groups',
      expandSections: 'Expand sections',
      chars: count => `${count} chars`,
      collapse: 'Fold',
      expand: 'Unfold',
      remove: 'Delete',
      restore: 'Restore',
      enable: 'Enabled',
      enableHint: 'Enable or disable this section',
      save: 'Save',
      revert: 'Revert',
      cancelAdd: 'Cancel',
      addSection: 'Add section',
      clearAll: 'Restore defaults',
      confirmClearTitle: 'Restore the defaults?',
      confirmClearMessage: 'Every section edit, added section and group layout is undone; the default preset is reloaded when one is set, otherwise the prompt returns to its original text.',
      confirmRemoveTitle: 'Delete this section?',
      confirmRemoveMessage: (name, chars) => `${name} (${chars} chars) stops reaching the model; turn it back on later with its "Enabled" checkbox.`,
      confirmRemoveAddedMessage: (name, chars) => `${name} (${chars} chars) is a section you added, so its text is gone for good.`,
      confirmRemoveGroupTitle: 'Delete this group?',
      confirmRemoveCustomGroupMessage: (count, added) => count === 0
        ? 'This empty group will be deleted.'
        : added === count
          ? `The group and its ${count} custom sections are deleted, so their text is gone for good.`
          : added > 0
            ? `The group is deleted; its ${count - added} sections return to their original groups, and the ${added} custom sections are deleted.`
            : `The group is deleted and its ${count} sections return to their original groups, unchanged.`,
      confirmYes: 'Confirm',
      savePreset: 'Save as preset',
      savePresetTitle: 'Save as preset',
      savePresetHint: 'Store the full system prompt in effect right now as a local preset, usable in any Session later.',
      presetNamePlaceholder: 'Preset name, e.g. compact',
      savePresetConfirm: 'Save',
      savePresetEmpty: 'Give the preset a name first.',
      overwritePresetTitle: 'Preset already exists',
      overwritePresetMessage: name => `“${name}” already exists. Saving replaces it — continue?`,
      presets: 'Presets',
      presetsTitle: 'Local presets',
      presetsEmpty: 'No presets saved yet.',
      applyPreset: 'Apply',
      applyPresetTitle: 'Apply this preset?',
      applyPresetMessage: name => `"${name}" replaces this Session's system prompt as a whole.`,
      deletePreset: 'Delete',
      deletePresetTitle: 'Delete this preset?',
      deletePresetMessage: name => `"${name}" is removed from disk; this cannot be undone.`,
      defaultAskTitle: 'Make it the default?',
      defaultAskMessage: name => `"${name}" is saved. Should it become a default preset? Defaults are applied to new Sessions automatically.`,
      defaultAskMessageApplied: name => `"${name}" is applied. Should it become a default preset? Defaults are applied to new Sessions automatically.`,
      setWorkspaceDefault: 'Default for this workspace',
      setGlobalDefault: 'Global default',
      noDefault: 'Not now',
      closeDialog: 'Close',
      cancel: 'Cancel',
      empty: 'This prompt has no editable sections.',
      noDraft: 'The text cannot be empty; use Delete to drop the section.',
      state: {
        active: 'active',
        edited: 'edited',
        disabled: 'disabled',
        removed: 'deleted',
        added: 'custom',
        'added-disabled': 'custom · off',
      },
      notePlaceholder: 'Add a note… (kept in this pane, never sent to the model)',
      noteHint: 'Note for this section; defaults to the purpose text. Change it, then ↺ restores the default.',
      resetNote: 'Restore default',
      addPlaceholder: 'Text of the new section; it is appended at the end.',
      addName: 'New section',
      addGroupPick: 'Add to group:',
      addNotePlaceholder: 'A note for this section (kept in the panel, never sent)',
      groupMeta: (count, chars) => `${count} sections · ${chars} characters`,
      groupTools: 'Tool guidance',
      groupPersona: 'Deployment persona',
      groupIdentity: 'Product identity',
      groupContext: 'Context notes',
      groupSurface: 'Surface notes',
      groupSource: 'Source',
      groupCustom: 'Custom sections',
      groupOther: 'Other sections',
      groupEnableHint: 'Enable or disable every section in this group',
      newGroup: 'New group',
      groupName: 'Group name, editable',
      removeGroupTitle: 'Delete this group (its sections return to their own group)',
      dragHint: 'Drag a section to reorder it or drop it into another group; drag the ⠿ on a group to reorder groups.',
      dragGroupHint: 'Drag this group to reorder groups',
      tip: 'Saving submits a `/prompt …` command, so the conversation keeps a record.',
      dirty: 'unsaved',
      saved: 'saved',
      translate: 'Translation',
      translating: 'Translating…',
      translateFailed: 'Translation failed',
      retranslate: 'Translate again',
      translateNow: 'Translate',
      showTranslation: 'Show translation',
      hideTranslation: 'Hide translation',
      autoTranslate: 'Auto-translate',
      autoTranslateHint: 'Translate a section when it is expanded; new text costs one model call',
      translationOff: '(section is off; its translation still follows the text)',
    }

    const baseButton = {
      font: 'inherit', fontSize: '12px', padding: '4px 10px', borderRadius: '6px', lineHeight: '1.4',
      boxSizing: 'border-box', maxWidth: '100%', whiteSpace: 'nowrap', flexShrink: 0,
      border: '1px solid var(--dsw-border, rgba(127,127,127,.35))',
      background: 'transparent', color: 'inherit', cursor: 'pointer',
      transition: 'background .12s ease, border-color .12s ease, filter .12s ease, transform .04s ease',
    }

    /** Visual variants; hover adds the matching HOVER entry. */
    const VARIANTS = {
      primary: { background: 'var(--dsw-accent, #247bbf)', color: '#fff', borderColor: 'transparent' },
      danger: { color: 'var(--dsw-danger, #c0392b)', borderColor: 'rgba(192,57,43,.55)' },
      ghost: {},
    }

    const HOVER = {
      primary: { filter: 'brightness(1.12)' },
      danger: { background: 'rgba(192,57,43,.10)' },
      ghost: { background: 'rgba(127,127,127,.12)' },
    }

    /**
     * A real button: hover, press and focus all change it, because CSS
     * pseudo-classes are unavailable to inline styles.
     */
    function Btn(props) {
      const variant = props.variant ?? 'ghost'
      const disabled = props.disabled === true
      const [hover, setHover] = React.useState(false)
      const [press, setPress] = React.useState(false)
      return h('button', {
        type: 'button',
        disabled,
        title: props.title,
        onClick: props.onClick,
        onMouseEnter: () => setHover(true),
        onMouseLeave: () => { setHover(false); setPress(false) },
        onMouseDown: () => setPress(true),
        onMouseUp: () => setPress(false),
        onFocus: () => setHover(true),
        onBlur: () => { setHover(false); setPress(false) },
        style: {
          ...baseButton,
          ...VARIANTS[variant],
          ...(hover && !disabled ? HOVER[variant] : null),
          ...(press && !disabled ? { transform: 'scale(0.97)' } : null),
          ...(disabled ? { opacity: 0.55, cursor: 'default' } : null),
          ...(props.style ?? null),
        },
      }, props.children)
    }

    /**
     * A checkbox that can also report "some of my children are on".
     * `indeterminate` is a DOM property, not an attribute, so it is set on the
     * element after every render.
     */
    function GroupCheck(props) {
      const ref = React.useRef(null)
      React.useEffect(() => {
        if (ref.current !== null) ref.current.indeterminate = props.mixed === true
      }, [props.mixed, props.checked])
      return h('input', {
        ref,
        type: 'checkbox',
        checked: props.checked,
        disabled: props.disabled,
        onChange: props.onChange,
        style: { margin: 0, accentColor: 'var(--dsw-accent, #247bbf)', cursor: 'inherit' },
      })
    }

    /** A textarea that always grows to fit its content. */
    function AutoTextarea(props) {
      const ref = React.useRef(null)
      const resize = () => {
        const el = ref.current
        if (el === null) return
        el.style.height = 'auto'
        el.style.height = `${el.scrollHeight + 2}px`
      }
      React.useEffect(resize, [props.value])
      return h('textarea', {
        ...props,
        ref,
        onInput: resize,
        style: { ...props.style, resize: 'none', overflow: 'hidden' },
      })
    }

    /**
     * Escape one body into a single command line.
     * @param text - multi-line body.
     * @returns the body with `\` and newlines escaped.
     */
    function escapeBody(text) {
      return text.replace(/\\/gu, '\\\\').replace(/\n/gu, '\\n').replace(/\t/gu, '\\t')
    }

    /**
     * Parse the host's full dump into section rows.
     * @param text - `/prompt dump` output.
     * @returns rows shaped `{ name, state, description, text }`.
     */
    function parseDump(text) {
      const rows = []
      let current = null
      for (const line of String(text).split('\n')) {
        if (line.startsWith('# prompt-studio:dump')) continue
        const match = /^@@ (.+?) \| (active|edited|disabled|removed|added|added-disabled) \| (.*)$/u.exec(line)
        if (match !== null) {
          current = { name: match[1], state: match[2], description: match[3], lines: [] }
          rows.push(current)
          continue
        }
        if (current !== null) current.lines.push(line)
      }
      return rows.map(row => ({
        name: row.name,
        state: row.state,
        description: row.description,
        text: row.lines.join('\n').replace(/\n$/u, ''),
      }))
    }

    /** Notes are local to this browser; they never reach the model. */
    function notesKey(sessionId) {
      return `dsh.prompt-studio.notes.${sessionId ?? 'unknown'}`
    }

    function readNotes(sessionId) {
      try {
        const parsed = JSON.parse(window.localStorage.getItem(notesKey(sessionId)) ?? '{}')
        return parsed !== null && typeof parsed === 'object' ? parsed : {}
      } catch {
        return {}
      }
    }

    function writeNotes(sessionId, notes) {
      try {
        window.localStorage.setItem(notesKey(sessionId), JSON.stringify(notes))
      } catch {
        // Storage can be unavailable; notes are a convenience, not state.
      }
    }

    /** Translations are cached in this browser, keyed by the section text hash. */
    function translationsKey(sessionId) {
      return `dsh.prompt-studio.translations.${sessionId ?? 'unknown'}`
    }

    function readTranslations(sessionId) {
      try {
        const parsed = JSON.parse(window.localStorage.getItem(translationsKey(sessionId)) ?? '{}')
        return parsed !== null && typeof parsed === 'object' ? parsed : {}
      } catch {
        return {}
      }
    }

    function writeTranslations(sessionId, entries) {
      try {
        window.localStorage.setItem(translationsKey(sessionId), JSON.stringify(entries))
      } catch {
        // Caching is a convenience: a lost write only costs another model call.
      }
    }

    /** FNV-1a over the section text; changes whenever the text changes. */
    function textHash(text) {
      let hash = 0x811c9dc5
      for (let index = 0; index < text.length; index += 1) {
        hash ^= text.charCodeAt(index)
        hash = Math.imul(hash, 0x01000193) >>> 0
      }
      return hash.toString(16).padStart(8, '0')
    }

    /** Split the host report into its hash header and the translated body. */
    function parseTranslation(report) {
      const match = /^# prompt-studio:translation ([0-9a-f]+) (\d+)\r?\n([\s\S]*)$/u.exec(String(report ?? ''))
      if (match === null) return null
      return { hash: match[1], text: match[3] }
    }

    /** Auto-translate is a browser preference, defaulting to on. */
    function readAutoTranslate() {
      try {
        return window.localStorage.getItem('dsh.prompt-studio.autotranslate') !== '0'
      } catch {
        return true
      }
    }

    function writeAutoTranslate(value) {
      try {
        window.localStorage.setItem('dsh.prompt-studio.autotranslate', value ? '1' : '0')
      } catch {
        // Preference only.
      }
    }

    /** Group layout is local to this browser; it never reaches the model. */
    function layoutKey(sessionId) {
      return `dsh.prompt-studio.layout.${sessionId ?? 'unknown'}`
    }

    /** Coerce whatever was stored into the shape the panel renders. */
    function normalizeLayout(parsed) {
      const empty = { groups: [], assign: {}, order: [], containers: [], titles: {} }
      if (parsed === null || typeof parsed !== 'object') return empty
      return {
        groups: Array.isArray(parsed.groups)
          ? parsed.groups.filter(group => group !== null && typeof group === 'object' && typeof group.id === 'string')
          : [],
        assign: parsed.assign !== null && typeof parsed.assign === 'object' ? parsed.assign : {},
        order: Array.isArray(parsed.order) ? parsed.order.filter(name => typeof name === 'string') : [],
        containers: Array.isArray(parsed.containers)
          ? parsed.containers.filter(id => typeof id === 'string')
          : [],
        /* Renamed groups, built-in ones included, keyed by container id. */
        titles: parsed.titles !== null && typeof parsed.titles === 'object' ? parsed.titles : {},
      }
    }

    function readLayout(sessionId) {
      try {
        const parsed = JSON.parse(window.localStorage.getItem(layoutKey(sessionId)) ?? 'null')
        return normalizeLayout(parsed)
      } catch {
        return normalizeLayout(null)
      }
    }

    /** Base64 keeps the layout on one command line without escaping games. */
    function encodeLayout(layout) {
      if (typeof window.btoa !== 'function') return ''
      try {
        return window.btoa(unescape(encodeURIComponent(JSON.stringify(layout))))
      } catch {
        return ''
      }
    }

    function decodeLayout(text) {
      if (typeof window.atob !== 'function') return undefined
      try {
        return JSON.parse(decodeURIComponent(escape(window.atob(text))))
      } catch {
        return undefined
      }
    }

    /** Pull the layout the host echoes when a preset is applied. */
    function layoutFromReport(report) {
      for (const line of String(report ?? '').split('\n')) {
        if (line.startsWith('# prompt-studio:layout ')) {
          const parsed = decodeLayout(line.slice('# prompt-studio:layout '.length).trim())
          return parsed === undefined ? undefined : normalizeLayout(parsed)
        }
      }
      return undefined
    }

    function writeLayout(sessionId, layout) {
      try {
        window.localStorage.setItem(layoutKey(sessionId), JSON.stringify(layout))
      } catch {
        // Storage can be unavailable; the layout is a convenience, not state.
      }
    }

    /** Pull the notes the host echoes when a preset is applied or seeded. */
    function notesFromReport(report) {
      for (const line of String(report ?? '').split('\n')) {
        if (!line.startsWith('# prompt-studio:notes ')) continue
        const parsed = decodeLayout(line.slice('# prompt-studio:notes '.length).trim())
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
        return parsed
      }
      return undefined
    }

    /** Marks a Session whose seeded decorations were already adopted. */
    function seededKey(sessionId) {
      return `dsh.prompt-studio.seeded.${sessionId ?? 'unknown'}`
    }

    /** True while a Session has no local grouping, ordering or renamed group. */
    function layoutIsEmpty(layout) {
      return layout.groups.length === 0
        && layout.order.length === 0
        && layout.containers.length === 0
        && Object.keys(layout.assign).length === 0
        && Object.keys(layout.titles).length === 0
    }

    /** Drop the machine-readable decoration lines from a status report. */
    function stripDecorationLines(report) {
      return String(report ?? '')
        .split('\n')
        .filter(line => !line.startsWith('# prompt-studio:layout ') && !line.startsWith('# prompt-studio:notes '))
        .join('\n')
    }

    /** Name the host uses when storing the untouched prompt. */
    const ORIGINAL_PRESET_NAME = '原始提示词'

    /** The panel body. */
    function Panel(props) {
      const run = props.run
      const t = props.t
      const sessionId = props.sessionId
      const [busy, setBusy] = React.useState(false)
      const [status, setStatus] = React.useState('')
      const [rows, setRows] = React.useState([])
      /** Progressive disclosure: the cards appear after a first read. */
      const [loaded, setLoaded] = React.useState(false)
      const [notes, setNotes] = React.useState(() => readNotes(sessionId))
      const [drafts, setDrafts] = React.useState({})
      /** Section names the reader folded away. */
      const [folded, setFolded] = React.useState({})
      /** Group keys the reader opened; groups start folded. */
      const [opened, setOpened] = React.useState({})
      const [adding, setAdding] = React.useState(false)
      /** A pending destructive action, shown as a modal until confirmed or cancelled. */
      const [confirm, setConfirm] = React.useState(null)
      /** Name prompt for saving the current prompt as a local preset. */
      const [saveOpen, setSaveOpen] = React.useState(false)
      const [saveName, setSaveName] = React.useState('')
      /** The local preset manager. */
      const [presetsOpen, setPresetsOpen] = React.useState(false)
      const [presetRows, setPresetRows] = React.useState([])
      const [presetError, setPresetError] = React.useState('')
      /** The preset just saved, offered as the workspace or global default. */
      const [defaultAsk, setDefaultAsk] = React.useState(null)
      const [addDraft, setAddDraft] = React.useState('')
      const [addNote, setAddNote] = React.useState('')
      /** Where the section being composed should land. */
      const [addTarget, setAddTarget] = React.useState('')
      /** Local grouping and ordering: custom groups plus a global section order. */
      const [layout, setLayout] = React.useState(() => readLayout(sessionId))
      /** The section being dragged, and the drop slot it hovers. */
      const [dragName, setDragName] = React.useState(null)
      const [drop, setDrop] = React.useState(null)
      /** The group being dragged, by container id, and the group slot it hovers. */
      const [dragGroup, setDragGroup] = React.useState(null)
      const [dropGroup, setDropGroup] = React.useState(null)
      /** The group whose title is being renamed, and the text being typed. */
      const [editingTitle, setEditingTitle] = React.useState(null)
      const [titleDraft, setTitleDraft] = React.useState('')
      /** Cached translations by section name; the value carries the source hash. */
      const [translations, setTranslations] = React.useState(() => readTranslations(sessionId))
      /** Sections with a translation in flight, or the failure text of the last attempt. */
      const [translating, setTranslating] = React.useState({})
      /** Translations the reader folded away; they start open. */
      const [translationOpen, setTranslationOpen] = React.useState({})
      const [autoTranslate, setAutoTranslate] = React.useState(() => readAutoTranslate())
      /** Sections a request is already in flight for, so effects cannot double-fire. */
      const inFlight = React.useRef(new Set())
      /* `(section, text)` pairs already asked for in this page load. */
      /* One automatic request per (section, source text) per page load. Without it
   * a failed or cached request would be re-issued on every render, filling the
   * chat with commands. */
  const requested = React.useRef(new Set())

      const defaultsApplied = React.useRef(false)
      /** A note typed for a section that does not exist yet. */
      const pendingNote = React.useRef('')
      /** The group chosen in the add form, applied once the section exists. */
      const pendingAssign = React.useRef(null)
      const knownNames = React.useRef(new Set())
      const applyDump = React.useCallback((text) => {
        const parsed = parseDump(text ?? '')
        setRows(parsed)
        setDrafts({})
        setLoaded(parsed.length > 0)
        if (parsed.length === 0) setStatus(t('empty'))
        /* Every section starts folded, so the whole list fits on one screen. */
        if (!defaultsApplied.current) {
          defaultsApplied.current = true
          const foldedAll = {}
          for (const row of parsed) foldedAll[row.name] = true
          setFolded(foldedAll)
        }
        /* Move a note typed in the add form onto the section it just created. */
        const note = pendingNote.current
        const target = pendingAssign.current
        if (note !== '' || target !== null) {
          const fresh = parsed.find(row => row.state === 'added' && !knownNames.current.has(row.name))
          if (fresh !== undefined) {
            pendingNote.current = ''
            pendingAssign.current = null
            if (note !== '') {
              setNotes((current) => {
                const next = { ...current, [fresh.name]: note }
                writeNotes(sessionId, next)
                return next
              })
              setFolded((current) => ({ ...current, [fresh.name]: false }))
            }
            if (target !== null) {
              const assign = { ...layout.assign }
              if (target.startsWith('custom:')) assign[fresh.name] = target.slice('custom:'.length)
              else delete assign[fresh.name]
              const order = layout.order.includes(fresh.name)
                ? layout.order
                : [...layout.order, fresh.name]
              const next = { ...layout, assign, order }
              setLayout(next)
              writeLayout(sessionId, next)
            }
          }
        }
        knownNames.current = new Set(parsed.map(row => row.name))
      }, [t, sessionId, layout])

      const loadSections = React.useCallback(async () => {
        const outcome = await run('/prompt dump')
        if (!outcome.ok) {
          setLoaded(false)
          setStatus(outcome.text ?? '')
          return
        }
        applyDump(outcome.text ?? '')
      }, [run, applyDump])

      /** Run one command, then refresh every section. */
      const act = React.useCallback(async (line) => {
        const isDump = line.trim() === '/prompt dump'
        setBusy(true)
        try {
          const outcome = await run(line)
          if (isDump) {
            if (!outcome.ok) {
              setLoaded(false)
              setStatus(outcome.text ?? '')
            } else {
              applyDump(outcome.text ?? '')
            }
            return
          }
          setStatus(outcome.text ?? '')
          if (outcome.ok) await loadSections()
        } catch (error) {
          setStatus(String((error && error.message) || error))
        } finally {
          setBusy(false)
        }
      }, [run, loadSections, applyDump])

      /** Opening the pane reads the prompt once, without a click. */
      const started = React.useRef(false)
      React.useEffect(() => {
        if (started.current) return
        started.current = true
        void act('/prompt dump')
      }, [act])

      /* A new Session gets its prompt sections from the host, but the local
       * grouping and notes live in this browser. Adopt the copy the default
       * preset seeded before the first local edit can replace it. */
      const seedChecked = React.useRef(false)
      React.useEffect(() => {
        if (seedChecked.current || sessionId === undefined) return
        seedChecked.current = true
        const flag = seededKey(sessionId)
        try {
          if (window.localStorage.getItem(flag) === '1') return
          if (!layoutIsEmpty(readLayout(sessionId)) || Object.keys(readNotes(sessionId)).length > 0) {
            window.localStorage.setItem(flag, '1')
            return
          }
        } catch {
          return
        }
        void (async () => {
          try {
            const outcome = await run('/prompt seed')
            if (!outcome.ok) return
            const report = String(outcome.text ?? '')
            const seededLayout = layoutFromReport(report)
            const seededNotes = notesFromReport(report)
            if (seededLayout === undefined && seededNotes === undefined) return
            if (seededLayout !== undefined) {
              setLayout(seededLayout)
              writeLayout(sessionId, seededLayout)
            }
            if (seededNotes !== undefined) {
              setNotes(seededNotes)
              writeNotes(sessionId, seededNotes)
            }
            window.localStorage.setItem(flag, '1')
          } catch {
            /* A missing seed only leaves the default grouping. */
          }
        })()
      }, [run, sessionId])

      const setNote = (name, value) => {
        const next = { ...notes, [name]: value }
        setNotes(next)
        writeNotes(sessionId, next)
      }

      const draftOf = (row) => (drafts[row.name] === undefined ? row.text : drafts[row.name])
      const dirty = (row) => drafts[row.name] !== undefined && drafts[row.name].trimEnd() !== row.text.trimEnd()

      const save = (row) => {
        const body = draftOf(row).trim()
        if (body === '') {
          setStatus(t('noDraft'))
          return
        }
        void act(`/prompt edit ${row.name} ${escapeBody(body)}`)
      }

      const groupKeyOf = (name) => {
        if (name.startsWith('tool:')) return 'tools'
        if (name.startsWith('prompt-studio:')) return 'custom'
        if (name.startsWith('deployment:')) return 'persona'
        if (name.startsWith('context:')) return 'context'
        if (name === 'harness:identity') return 'identity'
        if (name === 'harness:source') return 'source'
        if (name.startsWith('ui:') || name.startsWith('app:')) return 'surface'
        return 'other'
      }

      const groupLabels = {
        tools: t('groupTools'), persona: t('groupPersona'), identity: t('groupIdentity'),
        context: t('groupContext'), surface: t('groupSurface'), source: t('groupSource'),
        custom: t('groupCustom'), other: t('groupOther'),
      }

      const containerOf = (name) => (layout.assign[name] === undefined
        ? `derived:${groupKeyOf(name)}`
        : `custom:${layout.assign[name]}`)

      const byName = {}
      for (const row of rows) byName[row.name] = row

      /** Local order first, then sections the latest read just introduced. */
      /** True for a paragraph the user added, whether or not it is enabled. */
      const isAddedRow = row => row.state === 'added' || row.state === 'added-disabled'
      /** True when the section is turned off and no longer reaches the model. */
      const isOffRow = row => row.state === 'disabled' || row.state === 'removed' || row.state === 'added-disabled'
      /** Characters a section still contributes; disabled and removed ones drop out. */
      const visibleChars = row => (isOffRow(row) ? 0 : row.text.length)

      const orderedRows = (() => {
        const placed = []
        const seen = new Set()
        for (const name of layout.order) {
          if (byName[name] === undefined || seen.has(name)) continue
          seen.add(name)
          placed.push(byName[name])
        }
        for (const row of rows) if (!seen.has(row.name)) placed.push(row)
        return placed
      })()

      const deriveOrder = ['identity', 'persona', 'context', 'tools', 'surface', 'source', 'custom', 'other']
      /* Container order: the reader's own order first, then anything new it has not seen yet. */
      const containerIds = (() => {
        const ids = []
        const known = new Set()
        const all = [
          ...layout.groups.map(group => `custom:${group.id}`),
          ...deriveOrder.map(key => `derived:${key}`),
        ]
        for (const id of [...layout.containers, ...all]) {
          if (!all.includes(id) || known.has(id)) continue
          known.add(id)
          ids.push(id)
        }
        for (const id of all) if (!known.has(id)) ids.push(id)
        return ids
      })()
      const containers = containerIds
        .map((id) => {
          if (id.startsWith('custom:')) {
            const group = layout.groups.find(item => `custom:${item.id}` === id)
            if (group === undefined) return null
            return {
              id,
              key: group.id,
              custom: true,
              title: layout.titles[id] ?? group.title,
              rows: orderedRows.filter(row => containerOf(row.name) === id),
            }
          }
          const key = id.slice('derived:'.length)
          return {
            id,
            key,
            custom: false,
            title: layout.titles[id] ?? groupLabels[key] ?? key,
            rows: orderedRows.filter(row => containerOf(row.name) === id),
          }
        })
        .filter(container => container !== null && (container.custom || container.rows.length > 0))

      const persist = (next) => {
        setLayout(next)
        writeLayout(sessionId, next)
      }

      /** Drop one section into a container, before a sibling or at its end. */
      const move = (name, containerId, beforeName) => {
        const assign = { ...layout.assign }
        if (containerId.startsWith('custom:')) assign[name] = containerId.slice('custom:'.length)
        else delete assign[name]
        /* Normalize onto the visible order so sections added since the last drag keep their place. */
        const order = orderedRows.map(row => row.name).filter(item => item !== name)
        const at = beforeName === null ? -1 : order.indexOf(beforeName)
        if (at >= 0) order.splice(at, 0, name)
        else order.push(name)
        persist({ ...layout, assign, order })
      }

      /** The sibling that follows `name` in `container`, or null at its end. */
      const rowAfter = (container, name) => {
        const index = container.rows.findIndex(row => row.name === name)
        const next = index >= 0 ? container.rows[index + 1] : undefined
        return next === undefined ? null : next.name
      }

      /** Move one whole group before another group, or to the end. */
      const moveGroup = (id, beforeId) => {
        const order = containerIds.filter(item => item !== id)
        const at = beforeId === null ? -1 : order.indexOf(beforeId)
        if (at >= 0) order.splice(at, 0, id)
        else order.push(id)
        persist({ ...layout, containers: order })
      }

      const addGroup = () => {
        const id = `g${Date.now().toString(36)}`
        persist({
          ...layout,
          groups: [...layout.groups, { id, title: t('newGroup') }],
          containers: [...containerIds, `custom:${id}`],
        })
        setOpened(current => ({ ...current, [id]: true }))
        return id
      }

      /** Rename any group, built-in ones included; an empty title restores the default. */
      const setContainerTitle = (id, title) => {
        const titles = { ...layout.titles }
        const trimmed = title.trim()
        if (trimmed === '') delete titles[id]
        else titles[id] = trimmed
        persist({ ...layout, titles })
      }

      const removeCustomGroup = async (container) => {
        const id = container.key
        /* Sections the user added belong to this group only; deleting the group takes them with it. */
        for (const row of container.rows.filter(row => isAddedRow(row))) {
          await act(`/prompt deladd ${row.name}`)
        }
        const assign = { ...layout.assign }
        for (const name of Object.keys(assign)) if (assign[name] === id) delete assign[name]
        persist({
          ...layout,
          groups: layout.groups.filter(group => group.id !== id),
          assign,
          containers: containerIds.filter(item => item !== `custom:${id}`),
        })
      }

      /** Ask before an action that throws content away. */
      const askConfirm = (title, message, onConfirm) => setConfirm({ title, message, onConfirm })

      /** Clear every override, the local layout and the seeded notes. */
      const clearEverything = () => {
        askConfirm(t('confirmClearTitle'), t('confirmClearMessage'), async () => {
          setDrafts({})
          setAdding(false)
          /* The host reloads the default preset when one is configured, so the
           * returned layout and notes are whatever that preset carries; no
           * default means no changes and no groups. */
          const outcome = await run('/prompt restoredefaults')
          const report = String(outcome.text ?? '')
          const restored = layoutFromReport(report) ?? normalizeLayout(null)
          setLayout(restored)
          writeLayout(sessionId, restored)
          const restoredNotes = notesFromReport(report)
          if (restoredNotes !== undefined) {
            setNotes(restoredNotes)
            writeNotes(sessionId, restoredNotes)
          }
          setStatus(stripDecorationLines(report))
          if (outcome.ok) await loadSections()
        })
      }

      /** Read the saved presets into the manager dialog. */
      const openPresets = async () => {
        setPresetsOpen(true)
        setPresetError('')
        const outcome = await run('/prompt presets')
        const rows = []
        if (outcome.ok) {
          for (const line of String(outcome.text ?? '').split('\n')) {
            const match = line.match(/^(.+?) \| (\d+) 字符(?: · (.+))?$/u)
            if (match === null) continue
            const extras = (match[3] ?? '').split(' · ').map(part => part.trim()).filter(part => part !== '')
            rows.push({
              name: match[1],
              chars: Number(match[2]),
              when: extras.find(part => /^\d{4}-\d{2}-\d{2}$/u.test(part)) ?? '',
              markers: extras.filter(part => part.endsWith('默认')),
            })
          }
        } else {
          setPresetError(String(outcome.text ?? ''))
        }
        /* The reserved baseline is always listed first, whatever the host order. */
        rows.sort((left, right) => {
          if (left.name === ORIGINAL_PRESET) return -1
          if (right.name === ORIGINAL_PRESET) return 1
          return 0
        })
        setPresetRows(rows)
      }

      /** Store the effective prompt (plus the local layout) under the typed name. */
      const saveAsPreset = async () => {
        const name = saveName.trim()
        if (name === '') {
          setStatus(t('savePresetEmpty'))
          return
        }
        const existing = await presetNames()
        if (existing.includes(name)) {
          askConfirm(t('overwritePresetTitle'), t('overwritePresetMessage')(name), () => storePreset(name))
          return
        }
        await storePreset(name)
      }

      /** Write the preset, replacing a same-named file only after confirmation. */
      const storePreset = async name => {
        /* The blob carries both halves of the panel decoration: groups/order
         * and the grey notes, so a preset can restore them on another Session. */
        const encoded = encodeLayout({ layout, notes })
        const outcome = await run(`/prompt savepreset ${name}${encoded === '' ? '' : ` ::${encoded}`}`)
        setStatus(String(outcome.text ?? ''))
        if (outcome.ok) {
          setSaveOpen(false)
          setSaveName('')
          /* Every save asks whether this preset should become a default. */
          setDefaultAsk({ name, reason: 'saved' })
        }
      }

      /** Answer the "make this the default?" question. */
      const setAsDefault = async scope => {
        const ask = defaultAsk
        setDefaultAsk(null)
        if (ask === null || scope === 'skip') return
        const outcome = await run(`/prompt setdefault ${scope} ${ask.name}`)
        setStatus(String(outcome.text ?? ''))
      }

      /** Names of the presets already on disk. */
      const presetNames = async () => {
        const outcome = await run('/prompt presets')
        if (!outcome.ok) return []
        return String(outcome.text ?? '')
          .split('\n')
          .map(line => line.split(' | ')[0].trim())
          .filter(name => name !== '' && !name.startsWith('共'))
      }

      /** Markers (`全局默认` / `工作区默认`) the listing carries for one preset. */
      const presetMarkers = async name => {
        const outcome = await run('/prompt presets')
        if (!outcome.ok) return []
        const line = String(outcome.text ?? '')
          .split('\n')
          .find(entry => entry.startsWith(`${name} | `))
        if (line === undefined) return []
        const extras = line.split(' | ')[1] ?? ''
        const tail = extras.split('字符')[1] ?? ''
        return tail.split(' · ').map(part => part.trim()).filter(part => part !== '')
      }

      /** Ask for a default only when the preset is not one already. */
      const askDefaultIfNeeded = async name => {
        const markers = await presetMarkers(name)
        if (markers.some(marker => marker.endsWith('默认'))) return
        setDefaultAsk({ name, reason: 'applied' })
      }

      /** Replace this Session's prompt with a saved one, decorations included. */
      const applyPreset = name => askConfirm(t('applyPresetTitle'), t('applyPresetMessage')(name), async () => {
        setPresetsOpen(false)
        const outcome = await run(`/prompt loadpreset ${name}`)
        const report = String(outcome.text ?? '')
        /* The preset owns the layout: no layout line means "no custom groups",
           so replace instead of keeping whatever the panel had invented. */
        const restored = layoutFromReport(report) ?? normalizeLayout(null)
        setLayout(restored)
        writeLayout(sessionId, restored)
        /* Notes travel with the preset only when it carries them; older presets
         * keep whatever notes this browser already has. */
        const restoredNotes = notesFromReport(report)
        if (restoredNotes !== undefined) {
          setNotes(restoredNotes)
          writeNotes(sessionId, restoredNotes)
        }
        setStatus(stripDecorationLines(report))
        if (outcome.ok) {
          await loadSections()
          await askDefaultIfNeeded(name)
        }
      })

      /** Delete a saved preset after confirmation. */
      const dropPreset = name => askConfirm(t('deletePresetTitle'), t('deletePresetMessage')(name), async () => {
        const outcome = await run(`/prompt delpreset ${name}`)
        setStatus(String(outcome.text ?? ''))
        void openPresets()
      })

      /** Close every group without touching the sections inside them. */
      const collapseGroups = () => setOpened({})
      /** Open every group without touching the sections inside them. */
      const expandGroups = () => {
        const next = {}
        for (const container of containers) next[container.key] = true
        setOpened(next)
      }
      /** Fold every section without touching the groups. */
      const collapseSections = () => {
        const next = {}
        for (const row of rows) next[row.name] = true
        setFolded(next)
      }
      /** Unfold every section without touching the groups. */
      const expandSections = () => setFolded({})

      /** Ask the host to translate one section; the host bills at most one call per text. */
      const requestTranslation = async (row) => {
        if (inFlight.current.has(row.name)) return
        inFlight.current.add(row.name)
        const sourceHash = textHash(row.text)
        setTranslating(current => ({ ...current, [row.name]: 'pending' }))
        try {
          const outcome = await run(`/prompt translate ${row.name}`)
          const parsed = parseTranslation(outcome?.text)
          if (parsed === null) {
            const reason = String(outcome?.text ?? '').trim()
            setTranslating(current => ({ ...current, [row.name]: reason === '' ? t('translateFailed') : reason }))
            return
          }
          setTranslations(current => {
            /* `hash` is the host's cache key, `sourceHash` the panel's own digest of
             * the same text: only the latter can be compared with `textHash`, the
             * two hashes come from different algorithms. */
            const next = { ...current, [row.name]: { ...parsed, sourceHash } }
            writeTranslations(sessionId, next)
            return next
          })
          setTranslating(current => {
            const next = { ...current }
            delete next[row.name]
            return next
          })
        } catch (error) {
          setTranslating(current => ({ ...current, [row.name]: error instanceof Error ? error.message : String(error) }))
        } finally {
          inFlight.current.delete(row.name)
        }
      }

      /*
       * Auto-translate what the reader opened. At most two requests run at once,
       * a cached translation for the same text is reused, and each (section, text)
       * pair is requested once per page load: a failed section waits for the
       * reader's retry instead of looping.
       */
      React.useEffect(() => {
        if (!autoTranslate) return
        let started = 0
        for (const row of rows) {
          if (folded[row.name] === true) continue
          if (row.text.trim() === '') continue
          if (inFlight.current.has(row.name)) continue
          if (translating[row.name] !== undefined) continue
          const sourceHash = textHash(row.text)
          const cached = translations[row.name]
          if (cached !== undefined && cached.sourceHash === sourceHash) continue
          const key = `${row.name}:${sourceHash}`
          if (requested.current.has(key)) continue
          if (started >= 2) break
          started += 1
          requested.current.add(key)
          void requestTranslation(row)
        }
      }, [rows, folded, autoTranslate, translations, translating])

      if (!loaded) {
        return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px', fontSize: '13px', lineHeight: '1.5' } },
          h('div', null, h(Btn, { variant: 'primary', disabled: busy, onClick: () => { void act('/prompt dump') } }, t('view'))),
          h('div', { style: { fontSize: '12px', opacity: 0.75 } }, busy ? t('loading') : t('intro')),
          status === '' ? null : h('div', { style: { fontSize: '12px', opacity: 0.85, whiteSpace: 'pre-wrap' } }, status),
        )
      }

      const card = {
        border: '1px solid var(--dsw-border, rgba(127,127,127,.28))',
        borderRadius: '8px', overflow: 'hidden', display: 'flex', flexDirection: 'column',
      }
      const noteBar = {
        display: 'flex', alignItems: 'flex-start', gap: '6px',
        background: 'var(--dsw-surface-sunken, rgba(127,127,127,.10))',
        borderBottom: '1px solid var(--dsw-border, rgba(127,127,127,.22))',
        padding: '4px 10px',
      }
      const foldButton = {
        font: 'inherit', fontSize: '11px', lineHeight: '1.4', padding: '1px 5px', borderRadius: '4px',
        border: 'none', background: 'transparent', color: 'inherit', opacity: 0.65, cursor: 'pointer',
      }
      const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', fontSize: '10px', opacity: 0.55 }
      const dialogPanel = {
        width: '100%', maxWidth: '340px', boxSizing: 'border-box', padding: '14px 16px',
        borderRadius: '10px', background: 'var(--dsw-surface, #fff)', color: 'inherit',
        border: '1px solid var(--dsw-border, rgba(127,127,127,.35))',
      }
      /*
       * On Windows the caption buttons are painted by the system above every page
       * layer, so the modal mask cannot darken that corner. The desktop preload
       * mirrors `--dsw-specific-sidebar-fill` onto the native caption, so dimming
       * that variable while a dialog is open dims the caption too. The app tree
       * keeps the original fill (`#root` re-declares it) so the mask is the only
       * thing that darkens panels — tinting both would dim the sidebar twice.
       * The mask still covers the caption band, so band and caption end up equal.
       */
      const CHROME_FILL_VAR = '--dsw-specific-sidebar-fill'
      const chromeTint = { depth: 0, previous: null, rootPrevious: null }

      const canTintChrome = () => typeof document !== 'undefined'
        && document.body !== null && document.body !== undefined
        && document.documentElement !== null
        && typeof document.documentElement.hasAttribute === 'function'
        && document.documentElement.hasAttribute('data-windows-titlebar')

      const appRoot = () => (typeof document.getElementById === 'function'
        ? document.getElementById('root')
        : null)

      const parseRgb = value => {
        const match = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/iu.exec(value)
        return match === null ? null : [Number(match[1]), Number(match[2]), Number(match[3])]
      }

      /* Same 18% black veil the mask paints, applied to the system caption. */
      const tintChrome = () => {
        if (!canTintChrome()) return
        chromeTint.depth += 1
        if (chromeTint.depth > 1) return
        try {
          const root = appRoot()
          if (root === null || root === undefined) return
          const probe = document.createElement('span')
          probe.style.cssText = `position:fixed;left:-100px;top:-100px;background-color:var(${CHROME_FILL_VAR})`
          document.body.append(probe)
          const resolved = window.getComputedStyle(probe).backgroundColor
          probe.remove()
          const rgb = parseRgb(resolved)
          if (rgb === null) return
          chromeTint.previous = document.body.style.getPropertyValue(CHROME_FILL_VAR) || null
          chromeTint.rootPrevious = root.style.getPropertyValue(CHROME_FILL_VAR) || null
          const dimmed = rgb.map(channel => Math.round(channel * 0.82)).join(', ')
          document.body.style.setProperty(CHROME_FILL_VAR, `rgb(${dimmed})`)
          root.style.setProperty(CHROME_FILL_VAR, resolved)
        } catch (error) {
          /* Cosmetic only: a failure just leaves the caption at its normal color. */
        }
      }

      const untintChrome = () => {
        if (!canTintChrome()) return
        chromeTint.depth = Math.max(0, chromeTint.depth - 1)
        if (chromeTint.depth > 0) return
        try {
          const root = appRoot()
          if (root !== null && root !== undefined) {
            if (chromeTint.rootPrevious === null) root.style.removeProperty(CHROME_FILL_VAR)
            else root.style.setProperty(CHROME_FILL_VAR, chromeTint.rootPrevious)
          }
          if (chromeTint.previous === null) document.body.style.removeProperty(CHROME_FILL_VAR)
          else document.body.style.setProperty(CHROME_FILL_VAR, chromeTint.previous)
        } catch (error) {
          /* Cosmetic only. */
        }
        chromeTint.previous = null
        chromeTint.rootPrevious = null
      }

      /*
       * One centered modal used by every confirmation and the preset manager.
       * It is portalled onto document.body so the shell's column resize strips,
       * which sit above the right sidebar's stacking context, cannot take the
       * pointer away from a button. Without react-dom the modal stays inline and
       * the strips are disabled for as long as it is open instead.
       */
      const Dialog = props => {
        React.useEffect(() => {
          tintChrome()
          return () => { untintChrome() }
        }, [])
        React.useEffect(() => {
          if (ReactDOM !== null) return
          if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return
          const strips = Array.from(document.querySelectorAll('[class*="handle"]'))
          const saved = strips.map(node => node.style.pointerEvents)
          strips.forEach(node => { node.style.pointerEvents = 'none' })
          return () => { strips.forEach((node, index) => { node.style.pointerEvents = saved[index] }) }
        }, [])
        const modal = h('div', {
          role: 'dialog',
          'aria-modal': 'true',
          style: {
            position: 'fixed', inset: 0, zIndex: props.layer ?? 60,
            background: 'rgba(0, 0, 0, 0.18)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
          },
        },
          h('div', { style: dialogPanel },
            h('div', { style: { fontWeight: 600, fontSize: '13px', marginBottom: '8px' } }, props.title),
            ...(Array.isArray(props.children) ? props.children : [props.children]),
          ))
        if (ReactDOM !== null && typeof ReactDOM.createPortal === 'function' && typeof document !== 'undefined' && document.body !== undefined) {
          return ReactDOM.createPortal(modal, document.body)
        }
        return modal
      }

      const renderCard = (row, container) => {
        const containerId = container.id
        const foldedAway = folded[row.name] === true
        const current = draftOf(row)
        const changed = dirty(row)
        const dimmed = isOffRow(row)
        const dropBefore = drop !== null && drop.container === containerId && drop.before === row.name
        /* Only the grip starts a drag, so selecting text in the editors still works. */
        const dragHandle = h('span', {
          draggable: true,
          title: t('dragHint'),
          onDragStart: (event) => {
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData('text/plain', row.name)
            setDragName(row.name)
          },
          onDragEnd: () => {
            setDragName(null)
            setDrop(null)
          },
          style: {
            flex: '0 0 auto', alignSelf: 'flex-start', cursor: 'grab', opacity: 0.45,
            fontSize: '12px', lineHeight: '1.5', userSelect: 'none',
          },
        }, '⠿')
        const enableBox = h('label', {
          title: t('enableHint'),
          style: { display: 'flex', alignItems: 'center', gap: '3px', fontSize: '11px', opacity: 0.8, cursor: busy ? 'default' : 'pointer', flex: '0 0 auto', alignSelf: 'center' },
        },
          h('input', {
            type: 'checkbox',
            checked: !isOffRow(row),
            disabled: busy,
            onChange: event => {
              void act(event.target.checked ? `/prompt reset ${row.name}` : `/prompt disable ${row.name}`)
            },
            style: { margin: 0, accentColor: 'var(--dsw-accent, #247bbf)', cursor: 'inherit' },
          }),
          t('enable'),
        )
        const trashBtn = h(Btn, {
          variant: 'danger',
          title: t('remove'),
          disabled: busy,
          onClick: () => {
            const command = isAddedRow(row) ? `/prompt deladd ${row.name}` : `/prompt remove ${row.name}`
            if (row.text.trim() === '') {
              void act(command)
              return
            }
            const message = isAddedRow(row)
              ? t('confirmRemoveAddedMessage')(row.name, row.text.length)
              : t('confirmRemoveMessage')(row.name, row.text.length)
            askConfirm(t('confirmRemoveTitle'), message, () => { void act(command) })
          },
          style: { padding: '2px 6px', fontSize: '12px', lineHeight: 1, alignSelf: 'center' },
        }, '🗑')
        const translation = translations[row.name]
        const translationStale = translation === undefined || translation.sourceHash !== textHash(row.text)
        const translationState = translating[row.name]
        const translationShown = translationOpen[row.name] !== false
        const translationFold = () => setTranslationOpen({ ...translationOpen, [row.name]: !translationShown })
        const translationBlock = h('div', {
          style: {
            margin: '2px 10px 8px', paddingTop: '6px',
            borderTop: '1px dashed var(--dsw-border, rgba(127,127,127,.35))',
            display: 'flex', flexDirection: 'column', gap: '4px',
          },
        },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
            h('span', { style: { fontSize: '11px', opacity: 0.6, flex: '1 1 auto' } }, t('translate')),
            translationState === 'pending'
              ? h('span', { style: { fontSize: '11px', opacity: 0.6, flex: '0 0 auto' } }, t('translating'))
              : null,
            translationState === undefined && translation !== undefined && !translationStale
              ? h('button', { type: 'button', onClick: translationFold, style: { ...foldButton, flex: '0 0 auto' } },
                  t(translationShown ? 'hideTranslation' : 'showTranslation'))
              : null,
            translationState === undefined
              ? h('button', {
                  type: 'button',
                  disabled: busy,
                  onClick: () => { void requestTranslation(row) },
                  style: { ...foldButton, flex: '0 0 auto' },
                }, t(translation !== undefined && !translationStale ? 'retranslate' : 'translateNow'))
              : translationState === 'pending'
                ? null
                : h('button', {
                    type: 'button',
                    disabled: busy,
                    onClick: () => {
                      setTranslating(current => {
                        const next = { ...current }
                        delete next[row.name]
                        return next
                      })
                      void requestTranslation(row)
                    },
                    style: { ...foldButton, flex: '0 0 auto' },
                  }, t('retranslate')),
          ),
          translationState !== undefined && translationState !== 'pending'
            ? h('div', { style: { fontSize: '11px', opacity: 0.7, whiteSpace: 'pre-wrap' } },
                `${t('translateFailed')}：${translationState}`)
            : null,
          translation !== undefined && translationShown && translationState !== 'pending'
            ? h('div', { style: { fontSize: '12px', lineHeight: '1.65', whiteSpace: 'pre-wrap', wordBreak: 'break-word', opacity: 0.9 } },
                translation.text)
            : null,
        )
        return h('div', {
          key: row.name,
          onDragOver: (event) => {
            if (dragName === null || dragGroup !== null) return
            event.preventDefault()
            event.stopPropagation()
            const rect = event.currentTarget.getBoundingClientRect()
            const before = event.clientY < rect.top + rect.height / 2 ? row.name : rowAfter(container, row.name)
            setDrop({ container: containerId, before })
          },
          onDrop: (event) => {
            if (dragName === null || dragGroup !== null) return
            event.preventDefault()
            event.stopPropagation()
            const rect = event.currentTarget.getBoundingClientRect()
            const before = event.clientY < rect.top + rect.height / 2 ? row.name : rowAfter(container, row.name)
            move(dragName, containerId, before)
            setDragName(null)
            setDrop(null)
          },
          style: {
            ...card,
            ...(dimmed ? { opacity: 0.65 } : null),
            ...(dragName === row.name ? { opacity: 0.4 } : null),
            ...(dropBefore ? { boxShadow: '0 -2px 0 0 var(--dsw-accent, #247bbf)' } : null),
          },
        },
          h('div', { style: noteBar },
            dragHandle,
            h('button', {
              type: 'button',
              title: foldedAway ? t('expand') : t('collapse'),
              onClick: () => setFolded({ ...folded, [row.name]: !foldedAway }),
              style: { ...foldButton, fontSize: '13px', width: '18px', flex: '0 0 auto' },
            }, foldedAway ? '▸' : '▾'),
            h(AutoTextarea, {
              value: notes[row.name] ?? row.description,
              title: t('noteHint'),
              rows: 1,
              onChange: event => setNote(row.name, event.target.value),
              style: {
                flex: '1 1 auto', minWidth: 0, width: '100%', boxSizing: 'border-box', border: 'none', outline: 'none',
                background: 'transparent', color: 'inherit', font: 'inherit', fontSize: '11px',
                lineHeight: '1.5', padding: '2px 0', opacity: notes[row.name] === undefined ? 0.62 : 0.85,
              },
            }),
            notes[row.name] === undefined
              ? null
              : h('button', {
                  type: 'button',
                  title: t('resetNote'),
                  onClick: () => setNote(row.name, undefined),
                  style: { ...foldButton, flex: '0 0 auto', alignSelf: 'center' },
                }, '↺'),
            h('span', { style: { ...mono, flex: '0 0 auto', alignSelf: 'center' } }, t('chars')(row.text.length)),
            enableBox,
            trashBtn,
          ),
          foldedAway ? null : h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', padding: '6px 10px 0' } },
            h('div', { style: { ...mono, flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, row.name),
            row.state === 'active' ? null : h('span', { style: { fontSize: '10px', opacity: 0.6, whiteSpace: 'nowrap', flex: '0 0 auto' } }, t('state')[row.state] ?? row.state),
          ),
          foldedAway ? null : h('div', { style: { padding: '2px 10px 0' } },
            h(AutoTextarea, {
              value: current,
              onChange: event => setDrafts({ ...drafts, [row.name]: event.target.value }),
              spellCheck: false,
              style: {
                width: '100%', boxSizing: 'border-box', font: 'inherit', fontSize: '12px', lineHeight: '1.6',
                padding: '4px 0', border: 'none', outline: 'none',
                background: 'transparent', color: 'inherit',
              },
            }),
          ),
          foldedAway ? null : translationBlock,
          changed
            ? h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', padding: '4px 10px 6px' } },
                h(Btn, { variant: 'primary', disabled: busy, onClick: () => save(row) }, t('save')),
                h(Btn, {
                  variant: 'ghost',
                  disabled: busy,
                  onClick: () => setDrafts({ ...drafts, [row.name]: row.text }),
                }, t('revert')),
                h('span', { style: { fontSize: '11px', opacity: 0.7 } }, t('dirty')),
              )
            : null,
        )
      }

      /** Enable or disable every section of one group. */
      const setGroupEnabled = async (group, enabled) => {
        setBusy(true)
        try {
          for (const row of group.rows) {
            const off = isOffRow(row)
            if (enabled && off) await run(`/prompt reset ${row.name}`)
            if (!enabled && !off) await run(`/prompt disable ${row.name}`)
          }
          await loadSections()
        } finally {
          setBusy(false)
        }
      }

      const groupBar = {
        display: 'flex', alignItems: 'center', gap: '6px', width: '100%', maxWidth: '100%',
        boxSizing: 'border-box', textAlign: 'left',
        font: 'inherit', padding: '5px 10px', borderRadius: '6px',
        border: '1px solid var(--dsw-border, rgba(127,127,127,.28))',
        background: 'var(--dsw-surface-sunken, rgba(127,127,127,.08))', color: 'inherit',
      }
      const groupElements = containers.map(container => {
        const open = opened[container.key] === true
        const chars = container.rows.reduce((sum, row) => sum + visibleChars(row), 0)
        const dropAtEnd = drop !== null && drop.container === container.id && drop.before === null
        const groupDropHere = dropGroup !== null && dropGroup.id === container.id
        const acceptDrop = (event) => {
          if (dragGroup !== null) return
          if (dragName === null) return
          event.preventDefault()
          event.stopPropagation()
          move(dragName, container.id, null)
          setDragName(null)
          setDrop(null)
        }
        /* A group dragged by its grip lands before or after this group's bar. */
        const dropGroupHere = (event) => {
          if (dragGroup === null) return
          event.preventDefault()
          event.stopPropagation()
          const rect = event.currentTarget.getBoundingClientRect()
          const next = containers[containers.findIndex(item => item.id === container.id) + 1]
          const beforeId = event.clientY < rect.top + rect.height / 2 ? container.id : (next === undefined ? null : next.id)
          moveGroup(dragGroup, beforeId)
          setDragGroup(null)
          setDropGroup(null)
        }
        const groupGrip = h('span', {
          draggable: true,
          title: t('dragGroupHint'),
          onDragStart: (event) => {
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData('text/plain', container.id)
            setDragGroup(container.id)
          },
          onDragEnd: () => {
            setDragGroup(null)
            setDropGroup(null)
          },
          style: {
            flex: '0 0 auto', cursor: 'grab', opacity: 0.45, fontSize: '12px',
            lineHeight: '1.5', userSelect: 'none',
          },
        }, '⠿')
        /* Every group title is editable in place: click it, type, Enter or blur commits. */
        const titleNode = editingTitle === container.id
          ? h(AutoTextarea, {
              value: titleDraft,
              rows: 1,
              title: t('groupName'),
              autoFocus: true,
              onFocus: event => event.target.select(),
              onChange: event => setTitleDraft(event.target.value),
              onBlur: () => {
                setContainerTitle(container.id, titleDraft)
                setEditingTitle(null)
              },
              onKeyDown: (event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  setContainerTitle(container.id, titleDraft)
                  setEditingTitle(null)
                }
                if (event.key === 'Escape') setEditingTitle(null)
              },
              style: {
                flex: '1 1 auto', minWidth: 0, font: 'inherit', fontWeight: 600, fontSize: '12px',
                lineHeight: '1.6', border: '1px solid var(--dsw-accent, #247bbf)', borderRadius: '4px',
                outline: 'none', background: 'transparent', color: 'inherit', padding: '0 2px',
                boxSizing: 'border-box',
              },
            })
          : h('span', {
              title: t('groupName'),
              onClick: () => {
                setEditingTitle(container.id)
                setTitleDraft(container.title)
              },
              style: {
                fontWeight: 600, fontSize: '12px', flex: '1 1 auto', minWidth: 0, lineHeight: '1.6',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'text',
              },
            }, container.title)
        return h('div', { key: `group:${container.id}`, style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
          h('div', {
            style: {
              ...groupBar,
              ...(dropAtEnd ? { boxShadow: '0 2px 0 0 var(--dsw-accent, #247bbf)' } : null),
              ...(groupDropHere && dropGroup.after !== true ? { boxShadow: '0 -2px 0 0 var(--dsw-accent, #247bbf)' } : null),
              ...(groupDropHere && dropGroup.after === true ? { boxShadow: '0 2px 0 0 var(--dsw-accent, #247bbf)' } : null),
            },
            onDragOver: (event) => {
              if (dragGroup !== null) {
                event.preventDefault()
                event.stopPropagation()
                const rect = event.currentTarget.getBoundingClientRect()
                setDropGroup({ id: container.id, after: event.clientY >= rect.top + rect.height / 2 })
                return
              }
              if (dragName === null) return
              event.preventDefault()
              event.stopPropagation()
              setDrop({ container: container.id, before: null })
            },
            onDrop: (event) => {
              if (dragGroup !== null) {
                dropGroupHere(event)
                return
              }
              acceptDrop(event)
            },
          },
            groupGrip,
            h('button', {
              type: 'button',
              title: open ? t('collapse') : t('expand'),
              onClick: () => setOpened({ ...opened, [container.key]: !open }),
              style: {
                display: 'flex', alignItems: 'center', background: 'transparent', border: 'none',
                color: 'inherit', font: 'inherit', padding: 0, cursor: 'pointer', flex: '0 0 auto',
              },
            },
              h('span', { style: { fontSize: '11px', opacity: 0.7, width: '14px' } }, open ? '▾' : '▸'),
            ),
            titleNode,
            h('span', { style: { ...mono, flex: '0 0 auto', minWidth: '86px', textAlign: 'right' } }, t('groupMeta')(container.rows.length, chars)),
            container.rows.length === 0
              ? h('label', {
                  title: t('groupEnableHint'),
                  style: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', opacity: 0.45, cursor: 'default', flex: '0 0 auto' },
                },
                  h('input', {
                    type: 'checkbox',
                    checked: false,
                    disabled: true,
                    style: { margin: 0, accentColor: 'var(--dsw-accent, #247bbf)', cursor: 'default' },
                  }),
                  t('enable'),
                )
              : h('label', {
                  title: t('groupEnableHint'),
                  style: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', opacity: 0.8, cursor: busy ? 'default' : 'pointer', flex: '0 0 auto' },
                },
                  h(GroupCheck, {
                    checked: container.rows.every(row => !isOffRow(row)),
                    mixed: container.rows.some(row => !isOffRow(row)) && container.rows.some(row => isOffRow(row)),
                    disabled: busy,
                    onChange: event => { void setGroupEnabled(container, event.target.checked) },
                  }),
                  t('enable'),
                ),
            container.custom
              ? h(Btn, {
                  variant: 'danger',
                  title: t('removeGroupTitle'),
                  disabled: busy,
                  onClick: () => {
                    const drop = () => { void removeCustomGroup(container) }
                    const lost = container.rows.reduce((sum, row) => sum + visibleChars(row), 0)
                    const added = container.rows.filter(row => isAddedRow(row)).length
                    if (lost === 0) {
                      drop()
                      return
                    }
                    askConfirm(t('confirmRemoveGroupTitle'), t('confirmRemoveCustomGroupMessage')(container.rows.length, added), drop)
                  },
                  style: { padding: '2px 6px', fontSize: '13px', lineHeight: 1, flex: '0 0 auto' },
                }, '🗑')
              : null,
          ),
          open
            ? h('div', {
                style: {
                  display: 'flex', flexDirection: 'column', gap: '6px', paddingLeft: '6px',
                  marginLeft: '4px', borderLeft: '2px solid var(--dsw-border, rgba(127,127,127,.35))',
                },
              },
                ...container.rows.map(row => renderCard(row, container)),
                dropAtEnd ? h('div', { style: { height: '2px', borderRadius: '1px', background: 'var(--dsw-accent, #247bbf)' } }) : null,
              )
            : null,
        )
      })

      /** Whether any group is open, or any section unfolded; the two header toggles follow. */
      const groupsOpen = containers.some(container => opened[container.key] === true)
      const sectionsOpen = rows.some(row => folded[row.name] !== true)
      /** The group the add form targets, defaulting to the first visible group. */
      const addContainerId = containers.some(container => container.id === addTarget)
        ? addTarget
        : (containers[0] === undefined ? 'derived:custom' : containers[0].id)

      return h('div', {
        style: {
          height: '100%',
          boxSizing: 'border-box', padding: '12px', overflowY: 'auto', overflowX: 'hidden',
          /* Reserve the scrollbar track, so content does not jump when it appears. */
          scrollbarGutter: 'stable',
          fontSize: '13px', lineHeight: '1.5',
        },
      },
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
      h('div', { style: { fontSize: '11px', opacity: 0.7 } },
        `${t('loadedLabel')} · ${t('sectionCount')(rows.length, rows.reduce((sum, row) => sum + visibleChars(row), 0))}`),
      h('div', { style: { fontSize: '11px', opacity: 0.6 } }, t('dragHint')),
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
        h(Btn, {
          variant: 'ghost',
          disabled: busy,
          onClick: groupsOpen ? collapseGroups : expandGroups,
        }, t(groupsOpen ? 'collapseGroups' : 'expandGroups')),
        groupsOpen
          ? h(Btn, {
              variant: 'ghost',
              disabled: busy,
              onClick: sectionsOpen ? collapseSections : expandSections,
            }, t(sectionsOpen ? 'collapseSections' : 'expandSections'))
          : null,
        h(Btn, { variant: 'ghost', disabled: busy, onClick: () => { setSaveName(''); setSaveOpen(true) } }, t('savePreset')),
        h(Btn, { variant: 'ghost', disabled: busy, onClick: () => { void openPresets() } }, t('presets')),
        h(Btn, {
          variant: 'ghost',
          disabled: busy,
          onClick: clearEverything,
        }, t('clearAll')),
      ),
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, ...groupElements),
      adding
        ? h('div', { style: card },
            h('div', { style: noteBar },
              h('span', {
                style: {
                  flex: '0 0 auto', alignSelf: 'flex-start', opacity: 0.3, fontSize: '12px',
                  lineHeight: '1.5', userSelect: 'none',
                },
              }, '⠿'),
              h('span', { style: { ...foldButton, fontSize: '13px', width: '18px', flex: '0 0 auto', opacity: 0.35, cursor: 'default' } }, '▾'),
              h(AutoTextarea, {
                value: addNote,
                title: t('noteHint'),
                rows: 1,
                onChange: event => setAddNote(event.target.value),
                placeholder: t('addNotePlaceholder'),
                style: {
                  flex: '1 1 auto', minWidth: 0, width: '100%', boxSizing: 'border-box', border: 'none',
                  outline: 'none', background: 'transparent', color: 'inherit', font: 'inherit', fontSize: '11px',
                  lineHeight: '1.5', padding: '2px 0', opacity: addNote === '' ? 0.62 : 0.85,
                },
              }),
              h('span', { style: { ...mono, flex: '0 0 auto', alignSelf: 'center' } }, t('chars')(addDraft.length)),
            ),
            h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', padding: '6px 10px 0', flexWrap: 'wrap' } },
              h('select', {
                value: addContainerId,
                title: t('addGroupPick'),
                onChange: (event) => {
                  const value = event.target.value
                  if (value === '__new__') setAddTarget(`custom:${addGroup()}`)
                  else setAddTarget(value)
                },
                style: {
                  font: 'inherit', fontSize: '11px', padding: '1px 4px', borderRadius: '4px',
                  border: '1px solid var(--dsw-border, rgba(127,127,127,.35))',
                  background: 'transparent', color: 'inherit', maxWidth: '170px', flex: '0 0 auto',
                },
              },
                ...containers.map(container => h('option', { key: container.id, value: container.id }, container.title)),
                h('option', { key: '__new__', value: '__new__' }, `+ ${t('newGroup')}`),
              ),
              h('span', { style: { ...mono, flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, t('addName')),
            ),
            h('div', { style: { padding: '2px 10px 0' } },
              h(AutoTextarea, {
                value: addDraft,
                onChange: event => setAddDraft(event.target.value),
                placeholder: t('addPlaceholder'),
                style: {
                  width: '100%', boxSizing: 'border-box', font: 'inherit', fontSize: '12px', lineHeight: '1.6',
                  padding: '4px 0', border: 'none', outline: 'none',
                  background: 'transparent', color: 'inherit',
                },
              }),
            ),
            h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', padding: '4px 10px 6px' } },
              h(Btn, {
                variant: 'primary',
                disabled: busy,
                onClick: () => {
                  const body = addDraft.trim()
                  if (body === '') { setStatus(t('noDraft')); return }
                  pendingNote.current = addNote.trim()
                  pendingAssign.current = addContainerId
                  setAdding(false)
                  setAddDraft('')
                  setAddNote('')
                  setAddTarget('')
                  void act(`/prompt add ${escapeBody(body)}`)
                },
              }, t('save')),
              h(Btn, { variant: 'ghost', disabled: busy, onClick: () => { setAdding(false); setAddDraft(''); setAddNote(''); setAddTarget('') } }, t('cancelAdd')),
            ),
          )
        : h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
            h(Btn, {
              variant: 'ghost',
              disabled: busy,
              onClick: () => { setAddDraft(''); setAddNote(''); setAddTarget(''); setAdding(true) },
              style: { flex: '1 1 auto', borderStyle: 'dashed', textAlign: 'center', padding: '6px 12px' },
            }, `+ ${t('addSection')}`),
            h(Btn, {
              variant: 'ghost',
              disabled: busy,
              onClick: addGroup,
              style: { flex: '1 1 auto', borderStyle: 'dashed', textAlign: 'center', padding: '6px 12px' },
            }, `+ ${t('newGroup')}`)),
      h('div', { style: { fontSize: '11px', opacity: 0.6 } }, t('tip')),
      status === '' ? null : h('div', { style: { fontSize: '12px', opacity: 0.85, whiteSpace: 'pre-wrap' } }, status),
      ),
      saveOpen ? h(Dialog, { title: t('savePresetTitle') },
        h('div', { style: { fontSize: '12px', opacity: 0.75, lineHeight: 1.6, marginBottom: '8px' } }, t('savePresetHint')),
        h('input', {
          value: saveName,
          autoFocus: true,
          placeholder: t('presetNamePlaceholder'),
          onChange: event => setSaveName(event.target.value),
          onKeyDown: (event) => { if (event.key === 'Enter') void saveAsPreset() },
          style: {
            width: '100%', boxSizing: 'border-box', font: 'inherit', fontSize: '12px', padding: '6px 8px',
            borderRadius: '6px', border: '1px solid var(--dsw-border, rgba(127,127,127,.35))',
            background: 'transparent', color: 'inherit', marginBottom: '12px', outline: 'none',
          },
        }),
        h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '8px' } },
          h(Btn, { variant: 'ghost', disabled: busy, onClick: () => { setSaveOpen(false); setSaveName('') } }, t('cancel')),
          h(Btn, { variant: 'primary', disabled: busy, onClick: () => { void saveAsPreset() } }, t('savePresetConfirm')),
        ),
      ) : null,
      presetsOpen ? h(Dialog, { title: t('presetsTitle') },
        presetRows.length === 0
          ? h('div', { style: { fontSize: '12px', opacity: 0.7, marginBottom: '12px' } }, presetError === '' ? t('presetsEmpty') : presetError)
          : h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '260px', overflowY: 'auto', marginBottom: '12px' } },
              ...presetRows.map(preset => h('div', {
                key: preset.name,
                style: {
                  display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 8px',
                  border: '1px solid var(--dsw-border, rgba(127,127,127,.25))', borderRadius: '6px',
                },
              },
                h('div', { style: { flex: '1 1 auto', minWidth: 0 } },
                  h('div', { style: { fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, preset.name),
                  h('div', { style: mono }, [
                    `${t('chars')(preset.chars)}${preset.when === '' ? '' : ` · ${preset.when}`}`,
                    preset.markers.length === 0 ? '' : ` · ${preset.markers.join('、')}`,
                  ].join('')),
                ),
                h(Btn, { variant: 'ghost', disabled: busy, onClick: () => applyPreset(preset.name) }, t('applyPreset')),
                /* The untouched prompt is a reserved preset and cannot be removed. */
                preset.name === ORIGINAL_PRESET
                  ? null
                  : h(Btn, { variant: 'danger', disabled: busy, onClick: () => dropPreset(preset.name) }, t('deletePreset')),
              )),
            ),
        h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '8px' } },
          h(Btn, { variant: 'ghost', disabled: busy, onClick: () => setPresetsOpen(false) }, t('closeDialog')),
        ),
      ) : null,
      defaultAsk === null ? null : h(Dialog, { title: t('defaultAskTitle'), layer: 70 },
        h('div', { style: { fontSize: '12px', opacity: 0.8, lineHeight: 1.6, marginBottom: '14px', whiteSpace: 'pre-wrap' } }, t(defaultAsk.reason === 'applied' ? 'defaultAskMessageApplied' : 'defaultAskMessage')(defaultAsk.name)),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
          h(Btn, { variant: 'primary', disabled: busy, onClick: () => { void setAsDefault('workspace') }, style: { width: '100%' } }, t('setWorkspaceDefault')),
          h(Btn, { variant: 'ghost', disabled: busy, onClick: () => { void setAsDefault('global') }, style: { width: '100%' } }, t('setGlobalDefault')),
          h(Btn, { variant: 'ghost', disabled: busy, onClick: () => { void setAsDefault('skip') }, style: { width: '100%' } }, t('noDefault')),
        ),
      ),
      /* Rendered last so it paints above whichever dialog opened it. */
      confirm === null ? null : h(Dialog, { title: confirm.title, layer: 80 },
        h('div', { style: { fontSize: '12px', opacity: 0.8, lineHeight: 1.6, marginBottom: '14px', whiteSpace: 'pre-wrap' } }, confirm.message),
        h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '8px' } },
          h(Btn, { variant: 'ghost', disabled: busy, onClick: () => setConfirm(null) }, t('cancel')),
          h(Btn, {
            variant: 'danger',
            disabled: busy,
            onClick: () => {
              const pending = confirm
              setConfirm(null)
              void pending.onConfirm()
            },
          }, t('confirmYes')),
        ),
      ),
      )
    }

    /** The tab chip's label. */
    function Title() {
      return h('span', null, t('title'))
    }

    let t = () => ''
    function translate(ctx) {
      t = ctx.locale.bind(NS)
    }

    return {
      inject: ['slots', 'locale', 'sidebarRightTabs', 'remote', 'remote.commands'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'prompt-studio: dictionaries')
        translate(ctx)

        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: ID,
          kind: KIND,
          guide: [{ id: 'prompt-studio', order: 60, title: () => t('title'), description: () => t('guide') }],
          title: () => t('title'),
        }), 'prompt-studio: tab type')

        ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: ID,
          locale: NS,
          inject: (sessionId) => ({
            sessionId,
            t: (key) => t(key),
            run: async (line) => {
              const result = await ctx.remote.commands.execute(sessionId, line, [])
              if (!result.ok) return { ok: false, text: `${result.error.message} (${result.error.code})` }
              if (result.value === undefined) return { ok: false, text: `unknown command: ${line}` }
              const outcome = result.value.result
              return { ok: outcome.kind === 'success', text: typeof outcome.text === 'string' ? outcome.text : '' }
            },
          }),
        }, Panel))

        ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab.title',
          key: ID,
        }, Title))
      },
    }
  },
})
