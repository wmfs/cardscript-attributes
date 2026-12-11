'use strict'

// Records every attribute each cardscript-to-quasar builder reads, by running it on proxied definitions.

const fs = require('fs')
const path = require('path')

const CHILD_LISTS = ['items', 'body', 'columns', 'tabs', 'steps', 'card', 'actions']
// cardscript-to-quasar fills in ${imagePath} itself, so this is a plain string, not a template literal
const IMAGE_SOURCE_TEMPLATE = 'url(${imagePath})' // eslint-disable-line no-template-curly-in-string
const SKIP = new Set(['then', 'toJSON', 'constructor', 'length', 'inspect', 'valueOf', 'toString'])
// MediaSource is a row in Media.sources[] (probed there), not an element: its builder is an empty placeholder
const NOT_ELEMENTS = /^(End|index|Action-template|Text-field|Map-base|MediaSource$)/
const PLUGINS = Symbol.for('wmfs.cardscript.plugins')
const pluginElement = type => globalThis[PLUGINS] && globalThis[PLUGINS].elements.get(type)

// Helpers cardscript-to-quasar passes to plugin builders (lib/plugins.js, from sc-34960)
function pluginHelpers (builderDir) {
  try { return require(path.join(builderDir, '..', 'plugins')).helpers } catch (e) { return null }
}

/**
 * @param {object} options
 * @param {string} options.builderDir cardscript-to-quasar lib/builders folder
 * @param {object|Array} options.examples card(s) or element definitions to run the builders on
 * @returns {{ reads: Object<string, string[]>, failures: Object<string, string> }}
 */
module.exports = function probe ({ builderDir, examples }) {
  const reads = {} // type -> Set(path)

  function wrap (obj, type, prefix) {
    return new Proxy(obj, {
      get (t, k) {
        if (typeof k === 'symbol' || SKIP.has(k)) return t[k]
        if (Array.isArray(t) && /^\d+$/.test(k)) {
          const v = t[k]
          return v && typeof v === 'object' ? wrap(v, type, prefix + '[]') : v
        }
        if (Array.isArray(t)) return typeof t[k] === 'function' ? t[k].bind(new Proxy(t, this)) : t[k]
        const p = prefix ? `${prefix}.${k}` : k
        reads[type].add(p)
        const v = t[k]
        // Record reads inside nested objects (templates, markers, columns...), but not inside child
        // element lists, which are probed as their own elements. Column and action lists are an
        // exception except on a ColumnSet, because builders read their items' attributes directly.
        const isObject = v && typeof v === 'object'
        const isChildList = CHILD_LISTS.includes(k)
        const readsItems = ['columns', 'actions'].includes(k) && type !== 'ColumnSet'
        if (isObject && (!isChildList || readsItems)) return wrap(v, type, p)
        return v
      },
      ownKeys (t) { return Reflect.ownKeys(t) },
      has (t, k) {
        if (typeof k === 'string') reads[type].add(prefix ? `${prefix}.${k}` : k)
        return k in t
      }
    })
  }

  const copy = def => JSON.parse(JSON.stringify(def))
  const instances = []
  ;(function walk (n) {
    if (Array.isArray(n)) return n.forEach(walk)
    if (!n || typeof n !== 'object') return
    if (typeof n.type === 'string') instances.push(n)
    Object.values(n).forEach(walk)
  })(examples)

  const failures = {}
  for (const def of instances) {
    const type = def.type
    reads[type] = reads[type] || new Set()
    if (type.startsWith('Action.')) {
      const file = path.join(builderDir, 'Action-template.js')
      for (const style of ['buttons', 'list', 'dropdown']) {
        try {
          require(file)(wrap(copy(def), type, ''), { ActionSet: style !== 'buttons', ActionStyle: style }, {})
        } catch (e) { failures[type] = e.message.slice(0, 120) }
      }
      continue
    }
    const file = path.join(builderDir, `${type}.js`)
    const plugin = !fs.existsSync(file) && pluginElement(type)
    if (plugin) {
      try {
        plugin.builder(wrap(copy(def), type, ''), { imageSourceTemplate: IMAGE_SOURCE_TEMPLATE }, pluginHelpers(builderDir))
      } catch (e) { failures[type] = e.message.slice(0, 120) }
      continue
    }
    if (!fs.existsSync(file)) continue
    try {
      require(file)(wrap(copy(def), type, ''), { imageSourceTemplate: IMAGE_SOURCE_TEMPLATE })
    } catch (e) { failures[type] = e.message.slice(0, 120) }
  }

  // Builders the examples don't use: probe with a bare definition.
  for (const f of fs.readdirSync(builderDir).sort()) {
    const type = f.replace(/\.js$/, '')
    if (reads[type] || NOT_ELEMENTS.test(type)) continue
    reads[type] = new Set()
    try {
      require(path.join(builderDir, f))(wrap({ type, id: 'x' }, type, ''), {})
    } catch (e) { failures[type] = e.message.slice(0, 120) }
  }

  // Registered plugin elements the examples don't use
  for (const element of globalThis[PLUGINS] ? globalThis[PLUGINS].elements.values() : []) {
    if (reads[element.type]) continue
    reads[element.type] = new Set()
    try {
      element.builder(wrap({ type: element.type, id: 'x' }, element.type, ''), {}, pluginHelpers(builderDir))
    } catch (e) { failures[element.type] = e.message.slice(0, 120) }
  }

  const out = {}
  for (const [t, s] of Object.entries(reads)) out[t] = [...s].filter(k => k !== 'type').sort()
  return { reads: out, failures }
}
