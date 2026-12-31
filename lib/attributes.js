'use strict'

// Turns the inventory into the published attribute reference: status per attribute, allowed values,
// descriptions and the Adaptive Cards 1.6 baseline, grouped for the gallery and docs.

const fs = require('fs')
const path = require('path')
const DESC = require('./data/descriptions.json')
const AC_ONLY_DESC = require('./data/adaptive-cards-descriptions.json')
const AC_DECISIONS = require('./data/adaptive-cards-decisions.json')

const ACTION_COMMON = ['id', 'title', 'color', 'style', 'showWhen', 'disableWhen']
const ACTION_KEYS = {
  'Action.Submit': ['data', 'ignoreValidation'],
  'Action.Cancel': [],
  'Action.PrintCard': [],
  'Action.PushCard': ['stateMachineName', 'input'],
  'Action.ReplaceCard': ['stateMachineName', 'input'],
  'Action.Execute': ['stateMachineName', 'input', 'ctxPaths', 'resultsPerPage', 'sendLocation', 'validateInputs', 'searchAsYouType', 'debounce', 'showClear', 'clearTitle'],
  'Action.OpenUrl': ['url'],
  'Action.CopyToClipboard': ['text'],
  'Action.NextTab': [],
  'Action.PreviousTab': []
}
// Design tokens, then the Adaptive Cards names kept as aliases (sc-34749)
const COLORS = ['brand', 'ok', 'warn', 'danger', 'info', 'grey', 'live', 'link', 'accent', 'good', 'warning', 'attention', 'light', 'standard', 'dark', 'black']
const MARKER_COLORS = ['accent', 'good', 'warning', 'attention', 'light', 'dark', 'standard', 'black']
const SPACING = ['none', 'small', 'default', 'medium', 'large', 'extraLarge', 'padding']

// Read outside the element's own builder: child lists are walked by cardscript-to-quasar/lib/index.js,
// choices come from cardscript-extract-lists, and some attributes are read by a parent or an End* builder.
const CHILD_KEYS = new Set(['items', 'body', 'columns', 'tabs', 'steps', 'card', 'actions', 'images'])
const ELSEWHERE = {
  'Input.ChoiceSet': ['choices'],
  Tab: ['title', 'id', 'icon', 'badge']
}
// showUnder and keepWhenHidden are read by cardscript-schema/lib/visibility.js: showUnder for every input,
// keepWhenHidden for every input and container
const KEEPS_ANSWERS = ['Container', 'Column', 'ColumnSet', 'Tab', 'TabSet', 'Collapsible']
const elsewhere = t => [
  ...(ELSEWHERE[t] || []),
  ...(t.startsWith('Input.') ? ['showUnder', 'keepWhenHidden'] : []),
  ...(KEEPS_ANSWERS.includes(t) ? ['keepWhenHidden'] : [])
]

// Adaptive Cards 1.6 baseline
const AC_COMMON = ['id', 'spacing', 'separator', 'isVisible', 'height', 'fallback', 'requires', 'lang']
const AC_INPUT = ['label', 'isRequired', 'errorMessage']
const AC_ACTION = ['title', 'iconUrl', 'id', 'style', 'tooltip', 'isEnabled', 'mode', 'fallback', 'requires']
const AC = {
  AdaptiveCard: ['version', 'body', 'actions', 'selectAction', 'fallbackText', 'backgroundImage', 'metadata', 'minHeight', 'rtl', 'speak', 'lang', 'verticalContentAlignment', 'refresh', 'authentication'],
  TextBlock: [...AC_COMMON, 'text', 'color', 'fontType', 'horizontalAlignment', 'isSubtle', 'maxLines', 'size', 'weight', 'wrap', 'style'],
  Image: [...AC_COMMON, 'url', 'altText', 'backgroundColor', 'horizontalAlignment', 'selectAction', 'size', 'style', 'width'],
  Media: [...AC_COMMON, 'sources', 'poster', 'altText', 'captionSources'],
  RichTextBlock: [...AC_COMMON, 'inlines', 'horizontalAlignment'],
  Table: [...AC_COMMON, 'columns', 'rows', 'firstRowAsHeader', 'showGridLines', 'gridStyle', 'horizontalCellContentAlignment', 'verticalCellContentAlignment'],
  Container: [...AC_COMMON, 'items', 'selectAction', 'style', 'verticalContentAlignment', 'bleed', 'backgroundImage', 'minHeight', 'rtl'],
  ColumnSet: [...AC_COMMON, 'columns', 'selectAction', 'style', 'bleed', 'minHeight', 'horizontalAlignment'],
  Column: ['id', 'spacing', 'separator', 'isVisible', 'fallback', 'requires', 'items', 'backgroundImage', 'bleed', 'minHeight', 'rtl', 'selectAction', 'style', 'verticalContentAlignment', 'width'],
  FactSet: [...AC_COMMON, 'facts'],
  ImageSet: [...AC_COMMON, 'images', 'imageSize'],
  ActionSet: [...AC_COMMON, 'actions'],
  'Input.Text': [...AC_COMMON, ...AC_INPUT, 'isMultiline', 'maxLength', 'placeholder', 'regex', 'style', 'inlineAction', 'value'],
  'Input.Number': [...AC_COMMON, ...AC_INPUT, 'max', 'min', 'placeholder', 'value'],
  'Input.Date': [...AC_COMMON, ...AC_INPUT, 'max', 'min', 'placeholder', 'value'],
  'Input.Time': [...AC_COMMON, ...AC_INPUT, 'max', 'min', 'placeholder', 'value'],
  'Input.Toggle': [...AC_COMMON, ...AC_INPUT, 'title', 'value', 'valueOff', 'valueOn', 'wrap'],
  'Input.ChoiceSet': [...AC_COMMON, ...AC_INPUT, 'choices', 'choices.data', 'isMultiSelect', 'style', 'value', 'placeholder', 'wrap'],
  'Action.Submit': [...AC_ACTION, 'data', 'associatedInputs'],
  'Action.Execute': [...AC_ACTION, 'verb', 'data', 'associatedInputs'],
  'Action.OpenUrl': [...AC_ACTION, 'url'],
  'Action.ShowCard': [...AC_ACTION, 'card'],
  'Action.ToggleVisibility': [...AC_ACTION, 'targetElements']
}
const AC_ALIAS = { isVisible: 'showWhen', isRequired: 'validation', errorMessage: 'validation', regex: 'validation', label: 'title', isEnabled: 'disableWhen', fontType: 'preformat' }

const GROUPS = [
  ['Text and content', ['TextBlock', 'RichTextBlock', 'Tag', 'TagGroup', 'Icon', 'Separator', 'Image', 'ImageSet', 'Jumbotron', 'FactSet']],
  ['Layout', ['AdaptiveCard', 'Container', 'ColumnSet', 'Column', 'Collapsible', 'TabSet', 'Tab', 'Stepper', 'Step']],
  ['Lists and tables', ['List', 'Table', 'MarkupTable', 'Timeline', 'TimelineEntry', 'Tree', 'CardList', 'Pagination', 'LinearProgressBar']],
  ['Maps, graphs and media', ['Map', 'Input.Map', 'Graph', 'Media']],
  ['Inputs', ['Input.Text', 'Input.Number', 'Input.Date', 'Input.DateTime', 'Input.Time', 'Input.DateRange', 'Input.Toggle', 'Input.Slider', 'Input.ChoiceSet', 'Input.Signature', 'Input.FileUpload', 'Input.Address', 'Input.Chat']],
  ['Actions', ['ActionSet', 'Action.Submit', 'Action.Cancel', 'Action.PushCard', 'Action.ReplaceCard', 'Action.OpenUrl', 'Action.ShowCard', 'Action.CopyToClipboard', 'Action.Execute', 'Action.PrintCard', 'Action.NextTab', 'Action.PreviousTab', 'Action.RefreshTasks', 'Action.RefreshWatching', 'Action.RefreshRemit', 'Action.ToggleVisibility']]
]
// Catch-all so a new builder or schema element is never dropped: move it into a group above
const OTHER = 'Other'
const STATUS_ORDER = { works: 0, undocumented: 1, schemaOnly: 2, notImplemented: 3, adaptiveCardsOnly: 4 }

const leafOf = name => name.replace(/\]+$/, '').split(/[.[\]]+/).pop()
const depth = name => (name.match(/\./g) || []).length + (name.match(/\[/g) || []).length

// Allowed values found in a builder's code: comparisons, lookup maps and arrays
function codeValues (builderDir, t) {
  const f = path.join(builderDir, (t.startsWith('Action.') ? 'Action-template' : t) + '.js')
  if (!fs.existsSync(f)) return {}
  const src = fs.readFileSync(f, 'utf8')
  const vals = {}
  const add = (k, vs) => { vals[k] = vals[k] || new Set(); vs.forEach(v => vals[k].add(v)) }
  for (const m of src.matchAll(/\b([a-z][A-Za-z]+) === '([^']+)'/g)) {
    if (!TYPEOF.includes(m[2])) add(m[1], [m[2]]) // skip typeof x === 'string' checks
  }
  const lists = {}
  for (const m of src.matchAll(/const ([A-Z_]+) = \{([\s\S]*?)\n\}/g)) {
    lists[m[1]] = [...m[2].matchAll(/^\s*'?([A-Za-z]+)'?\s*:/gm)].map(x => x[1])
  }
  for (const m of src.matchAll(/const ([A-Z_]+) = \[([\s\S]*?)\]/g)) {
    lists[m[1]] = [...m[2].matchAll(/'([^']+)'/g)].map(x => x[1])
  }
  for (const [n, keys] of Object.entries(lists)) {
    const refs = [...src.matchAll(new RegExp(n + '\\[([a-zA-Z]+)\\]', 'g')), ...src.matchAll(new RegExp(n + '\\.includes\\(([a-zA-Z]+)\\)', 'g'))]
    for (const r of refs) add(r[1], keys)
  }
  return Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, [...v].sort()]))
}

const TYPEOF = ['string', 'number', 'boolean', 'object', 'undefined', 'function', 'bigint', 'symbol']

// Defaults set where a builder destructures its definition, e.g. `size = 'auto'` or `wrap = true`
function codeDefaults (builderDir, t) {
  const f = path.join(builderDir, (t.startsWith('Action.') ? 'Action-template' : t) + '.js')
  if (!fs.existsSync(f)) return {}
  const src = fs.readFileSync(f, 'utf8')
  const out = {}
  for (const block of src.matchAll(/const \{([^}]*)\} = definition/g)) {
    for (const m of block[1].matchAll(/^\s*([a-zA-Z]+) = ('([^']*)'|true|false|-?\d+(?:\.\d+)?)\s*,?\s*(?:\/\/.*)?$/gm)) {
      out[m[1]] = m[3] !== undefined ? m[3] : JSON.parse(m[2])
    }
  }
  return out
}

// What Cardscript does with an Adaptive Cards attribute it doesn't have (sc-34752).
// On a missing element: if the element won't be added, its attributes follow it; if it will, each attribute
// keeps its own decision (fallback is still not supported), and the rest come with the element.
function acDecision (t, name, elementDecision) {
  const own = AC_DECISIONS.attributes[`${t}.${name}`]
  const generic = AC_DECISIONS.attributes[name]
  const followElement = elementDecision && { ...elementDecision, reason: `Part of ${t}. ${elementDecision.reason}` }
  const d = own || (elementDecision && elementDecision.decision !== 'add' ? followElement : (generic || followElement))
  if (!d) return undefined
  const { decision, by, story, reason } = d
  return { decision, ...(by ? { by } : {}), ...(story ? { story } : {}), reason }
}

const blankRow = name => ({ name, type: '', values: [], default: null, description: '', inSchema: false, builderReads: true, notImplemented: false })

/**
 * @param {object} inv from inventory()
 * @param {object} options
 * @param {string} options.builderDir cardscript-to-quasar lib/builders folder
 * @returns {{ adaptiveCardsVersion: string, groups: string[], components: object }}
 */
module.exports = function attributes (inv, { builderDir }) {
  const withUsage = Object.values(inv).some(c => c.attributes.some(a => 'inGallery' in a))

  // Every action is built by Action-template.js, so its attributes come from this list
  for (const [t, keys] of Object.entries(ACTION_KEYS)) {
    const allowed = new Set([...ACTION_COMMON, ...keys])
    const e = inv[t] = inv[t] || { description: '', inSchema: false, hasBuilder: true, attributes: [] }
    e.hasBuilder = true
    const have = new Set(e.attributes.map(a => a.name))
    e.attributes = e.attributes.filter(a => allowed.has(a.name) || a.inSchema)
    for (const a of e.attributes) a.builderReads = allowed.has(a.name)
    for (const k of [...allowed].filter(k => !have.has(k)).sort()) {
      e.attributes.push(withUsage ? { ...blankRow(k), inGallery: false } : blankRow(k))
    }
  }

  // Same description as the schema's shared validation definition, when there is one
  const schemaValidation = Object.values(inv).flatMap(c => c.attributes).find(a => a.name === 'validation' && a.inSchema)
  const sharedValidation = (schemaValidation && schemaValidation.description) || DESC.validation.d

  // Element types not in a group: plugin elements get their own group, anything else goes in Other
  const listed = new Set(GROUPS.flatMap(([, ts]) => ts))
  const unlisted = Object.keys(inv).filter(t => !listed.has(t)).sort()
  const pluginTypes = unlisted.filter(t => inv[t].plugin)
  const others = unlisted.filter(t => !inv[t].plugin)
  const groups = [...GROUPS]
  if (pluginTypes.length) groups.push(['Plugins', pluginTypes])
  if (others.length) groups.push([OTHER, others])
  const out = { adaptiveCardsVersion: '1.6', groups: groups.map(([g]) => g), components: {} }
  // Every decision, including attributes Cardscript covers under another name (isVisible -> showWhen)
  const { _about, ...decisions } = AC_DECISIONS
  out.adaptiveCardsDecisions = decisions
  for (const [g, ts] of groups) {
    for (const t of ts) {
      const e = inv[t] || { description: '', inSchema: false, hasBuilder: false, attributes: [] }
      // Nothing to document, e.g. a plugin element whose plugin isn't registered
      if (!e.inSchema && !e.hasBuilder && !(t in AC)) continue
      const cv = codeValues(builderDir, t)
      const cd = codeDefaults(builderDir, t)
      const rows = []
      for (const a of e.attributes) {
        if (CHILD_KEYS.has(a.name) || elsewhere(t).includes(a.name)) a.builderReads = true
        if (/\.\d+$|\[\d+\]/.test(a.name)) continue
        const n = a.name
        const leaf = leafOf(n)
        let vals = [...(a.values || [])]
        const found = (cv[n] && cv[n].length ? cv[n] : cv[leaf]) || []
        for (const v of found) if (!vals.includes(v)) vals.push(v)
        // Map markers take their own colours, not the token list
        if (['color', 'colour', 'headerColor'].includes(leaf)) vals = [...vals.filter(v => v === 'default'), ...(n.startsWith('markers') ? MARKER_COLORS : COLORS)]
        if (leaf === 'spacing') vals = SPACING
        vals = vals.filter(v => v)
        if (t.startsWith('Input.') && ['value', 'validation'].includes(n)) a.builderReads = true
        let status
        if (a.notImplemented) status = 'notImplemented'
        else if (a.builderReads && a.inSchema) status = 'works'
        else if (a.builderReads) status = 'undocumented'
        else status = 'schemaOnly'
        const d = DESC[n] || DESC[leaf] || {}
        const def = a.default !== null && a.default !== undefined ? a.default : (n in cd ? cd[n] : null)
        const row = { name: n, values: vals, default: def, type: a.type || (Array.isArray(d.t) ? d.t.join(' or ') : d.t) || '', description: a.description || d.d || '', status }
        if (withUsage) row.inGallery = a.inGallery
        row.adaptiveCards = (AC[t] || []).includes(n)
        rows.push(row)
      }
      const names = new Set(rows.map(r => r.name))
      const extra = (name, status, description, type, adaptiveCards) => {
        const row = { name, values: [], default: null, type, description, status }
        if (withUsage) row.inGallery = false
        row.adaptiveCards = adaptiveCards
        return row
      }
      if ((t.startsWith('Input.') || t === 'List') && e.hasBuilder && !names.has('validation')) {
        rows.push(extra('validation', 'undocumented', sharedValidation, 'object', false))
        names.add('validation')
      }
      for (const n of AC[t] || []) {
        if (!names.has(n) && !names.has(AC_ALIAS[n])) rows.push(extra(n, 'adaptiveCardsOnly', AC_ONLY_DESC[n] || '', '', true))
      }
      const origin = t in AC && !e.hasBuilder && !e.inSchema ? 'Adaptive Cards only (missing)' : (t in AC ? 'Adaptive Cards' : 'Cardscript')
      const elementDecision = origin.startsWith('Adaptive Cards only') ? AC_DECISIONS.elements[t] : undefined
      for (const r of rows) {
        if (r.status === 'adaptiveCardsOnly') r.decision = acDecision(t, r.name, elementDecision)
      }
      rows.sort((a, b) => depth(a.name) - depth(b.name) || STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0))
      out.components[t] = { group: g, origin, inSchema: e.inSchema, hasBuilder: e.hasBuilder, description: e.description, attributes: rows }
      if (e.plugin) out.components[t].plugin = e.plugin
      if (elementDecision) out.components[t].decision = elementDecision
    }
  }

  // Shared behaviour: spacing/separator/showWhen come from shared helpers, and every action uses Action-template.
  if (withUsage) {
    const sharedAny = new Set()
    const actionAny = new Set()
    for (const [t, c] of Object.entries(out.components)) {
      for (const r of c.attributes) {
        if (!r.inGallery) continue
        if (['spacing', 'separator', 'showWhen'].includes(r.name)) sharedAny.add(r.name)
        if (t.startsWith('Action.')) actionAny.add(r.name)
      }
    }
    for (const [t, c] of Object.entries(out.components)) {
      for (const r of c.attributes) {
        if (['works', 'undocumented'].includes(r.status) && (sharedAny.has(r.name) || (t.startsWith('Action.') && actionAny.has(r.name)))) r.inGallery = true
      }
    }
  }

  return out
}

module.exports.GROUPS = GROUPS
module.exports.OTHER = OTHER
module.exports.codeDefaults = codeDefaults
