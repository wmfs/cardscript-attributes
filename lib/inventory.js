'use strict'

// Merges what the builders read with the cardscript-schema definitions, per element type.

const fs = require('fs')
const path = require('path')

const PLUGINS = Symbol.for('wmfs.cardscript.plugins')
const NOT_ELEMENTS = new Set(['CardElement', 'CardElements', 'CardscriptField', 'Actions', 'Action', 'ChoiceInputStyle',
  'HorizontalAlignment', 'ImageSize', 'ImageStyle', 'SeparatorStyle', 'SpacingStyle', 'TextInputStyle', 'DateInputStyle', 'Fact',
  'Input.Choice', 'MediaSource', 'TreeItem'])
const CONTAINERS = ['Container', 'Column', 'ColumnSet', 'TabSet', 'Tab', 'Stepper', 'Step', 'Collapsible', 'CardList', 'AdaptiveCard', 'ActionSet']
const CONTAINER_KEYS = ['items', 'body', 'card', 'tabs', 'steps', 'columns', 'actions']

const depth = name => (name.match(/\./g) || []).length + (name.match(/\[/g) || []).length
const byDepthThenName = (a, b) => depth(a) - depth(b) || (a < b ? -1 : a > b ? 1 : 0)

/**
 * Attribute paths used in a card, per element type. Used to mark what a gallery or example card shows.
 */
function usedAttributes (card) {
  const used = {}
  ;(function walk (n) {
    if (Array.isArray(n)) return n.forEach(walk)
    if (!n || typeof n !== 'object') return
    const t = n.type
    if (typeof t === 'string') {
      const s = used[t] = used[t] || new Set()
      ;(function paths (o, pre) {
        for (const [k, v] of Object.entries(o)) {
          if (pre === '' && CONTAINER_KEYS.includes(k) && CONTAINERS.includes(t)) { s.add(k); continue }
          const p = pre ? `${pre}.${k}` : k
          s.add(p)
          if (v && typeof v === 'object' && !Array.isArray(v) && !('type' in v)) paths(v, p)
          if (Array.isArray(v)) {
            for (const x of v) if (x && typeof x === 'object' && !Array.isArray(x) && !('type' in x)) paths(x, p + '[]')
          }
        }
      })(n, '')
    }
    Object.values(n).forEach(walk)
  })(card)
  return used
}

/**
 * @param {object} options
 * @param {object} options.schema cardscript-schema JSON schema
 * @param {Object<string, string[]>} options.reads from probe()
 * @param {string} options.builderDir cardscript-to-quasar lib/builders folder
 * @param {object} [options.usage] card whose attributes are marked `inGallery`
 */
module.exports = function inventory ({ schema, reads, builderDir, usage }) {
  const D = schema.definitions

  function resolve (p) {
    while (p && typeof p === 'object' && !Array.isArray(p) && '$ref' in p) {
      const rest = Object.fromEntries(Object.entries(p).filter(([k]) => k !== '$ref'))
      p = { ...D[p.$ref.split('/').pop()], ...rest }
    }
    return p
  }

  function schemaProps (name) {
    const d = D[name]
    if (!d) return {}
    const out = {}
    for (const a of d.allOf || []) if (a.$ref) Object.assign(out, schemaProps(a.$ref.split('/').pop()))
    for (const [k, v] of Object.entries(d.properties || {})) out[k] = resolve(v)
    return out
  }

  // Schema property for a nested path a builder reads, like facts[].title or centre.latitude
  function nestedProp (name, path) {
    let p = { properties: schemaProps(name) }
    for (const seg of path.split('.')) {
      const key = seg.replace(/\[\]$/, '')
      p = resolve((p.properties || {})[key])
      if (!p) return undefined
      if (seg.endsWith('[]')) p = resolve(p.items)
      if (!p) return undefined
    }
    return p
  }

  const used = usage ? usedAttributes(usage) : null

  // Commented-out destructured keys = accepted but not implemented
  const commented = {}
  for (const f of fs.readdirSync(builderDir)) {
    const src = fs.readFileSync(path.join(builderDir, f), 'utf8')
    commented[f.slice(0, -3)] = new Set([...src.matchAll(/^\s*\/\/\s*([a-zA-Z]+),?\s*$/gm)].map(m => m[1]))
  }

  const types = [...new Set([...Object.keys(reads), ...Object.keys(D).filter(k => /^[A-Z]/.test(k) && !NOT_ELEMENTS.has(k))])].sort()
  const inv = {}
  for (const t of types) {
    const sp = schemaProps(t)
    const plugin = globalThis[PLUGINS] && globalThis[PLUGINS].elements.get(t)
    const br = new Set(reads[t] || [])
    const keys = [...new Set([...Object.keys(sp), ...br])].filter(k => k !== 'type').sort(byDepthThenName)
    const rows = []
    for (const k of keys) {
      const top = k.split('.')[0].split('[')[0]
      // Shared attributes (cardscript-schema attribute.*) keep one type and description even where a component's own definition lacks them
      const shared = !/[.[]/.test(k) && D[`attribute.${k}`]
      const nested = /[.[]/.test(k) ? nestedProp(t, k) : undefined
      const p = sp[k] || nested || (shared ? resolve({ $ref: `#/definitions/attribute.${k}` }) : {})
      const hasProp = Object.keys(p).length > 0
      const row = {
        name: k,
        type: typeof p.type === 'string' ? p.type : Array.isArray(p.type) ? p.type.join(' or ') : (hasProp ? 'object' : ''),
        values: p.enum || p['enum:'] || [],
        default: p.default === undefined ? null : p.default,
        description: (p.description || '').replace(/`/g, ''),
        inSchema: k in sp || !!nested,
        builderReads: br.has(k) || (br.has(top) && !k.includes('.')),
        notImplemented: (commented[t] || new Set()).has(top)
      }
      if (used) row.inGallery = (used[t] || new Set()).has(k)
      rows.push(row)
    }
    inv[t] = {
      description: (D[t] && D[t].description) || '',
      inSchema: t in D,
      hasBuilder: fs.existsSync(path.join(builderDir, `${t}.js`)) || !!plugin,
      ...(plugin ? { plugin: plugin.plugin } : {}),
      attributes: rows
    }
  }
  return inv
}

module.exports.usedAttributes = usedAttributes
