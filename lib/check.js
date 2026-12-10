'use strict'

// Finds where cardscript-schema and the cardscript-to-quasar builders disagree.

const { generate } = require('./index')
const { codeDefaults } = require('./attributes')

const TODO = 'TODO description'

// What each kind of problem means, and which checks it fails
const PROBLEMS = {
  notInSchema: 'A builder reads it, but the schema does not have it',
  doesNothing: 'In the schema, but no builder reads it',
  noDescription: 'No description',
  noValues: 'The builder only accepts certain values, but the schema has no allowed values (enum)',
  wrongDefault: "The schema's default is not the builder's default"
}

// full: everything (cardscript-attributes and the nightly job)
// schema: a cardscript-schema change must not drop anything builders read, and must be complete. New attributes
//   no builder reads yet are fine: the builder change follows once the schema is released.
// builders: a cardscript-to-quasar change must not read anything the released schema lacks. Attributes it stops
//   reading are fine: the nightly schema PR removes them.
const MODES = {
  full: Object.keys(PROBLEMS),
  schema: ['notInSchema', 'noDescription', 'noValues', 'wrongDefault'],
  builders: ['notInSchema']
}

/**
 * @param {object} [options] as generate(): builderDir, schema
 * @param {string} [options.mode] full (default), schema or builders
 * @returns {{ problems: Array<{ kind: string, component: string, attribute: string|null, detail?: string }>, mode: string }} attribute is null for the element itself
 */
module.exports = function check (options = {}) {
  const mode = options.mode || 'full'
  if (!MODES[mode]) throw new Error(`Unknown mode '${mode}': use ${Object.keys(MODES).join(', ')}`)
  const { attributes, builderDir, schema } = generate(options)
  const D = schema.definitions
  const problems = []
  const add = (kind, component, attribute, detail) => {
    if (MODES[mode].includes(kind)) problems.push({ kind, component, attribute, ...(detail ? { detail } : {}) })
  }

  for (const [t, c] of Object.entries(attributes.components)) {
    if (c.inSchema && (!c.description || c.description === TODO)) add('noDescription', t, null)
    const defaults = codeDefaults(builderDir, t)
    for (const row of c.attributes) {
      if (row.status === 'undocumented') add('notInSchema', t, row.name)
      if (row.status === 'schemaOnly') add('doesNothing', t, row.name)
      if (row.status !== 'works') continue

      const p = schemaProp(D, t, row.name)
      if (!p) continue
      if (!row.description || row.description === TODO) add('noDescription', t, row.name)
      const constrained = p.enum || p.$ref || (p.anyOf || p.oneOf)
      if (row.values.length && !constrained && typeOf(p) === 'string') add('noValues', t, row.name, `builder accepts ${row.values.join(', ')}`)
      if (row.name in defaults && p.default !== undefined && p.default !== defaults[row.name]) {
        add('wrongDefault', t, row.name, `schema ${JSON.stringify(p.default)}, builder ${JSON.stringify(defaults[row.name])}`)
      }
    }
  }
  return { problems, mode }
}

module.exports.PROBLEMS = PROBLEMS
module.exports.MODES = MODES

const typeOf = p => Array.isArray(p.type) ? p.type.join(' or ') : p.type

// The schema property (unresolved, so a $ref shows as one) for an attribute path like `facts[].title`
function schemaProp (D, t, name) {
  const deref = p => {
    while (p && p.$ref && !p.$ref.includes('/attribute.')) p = D[p.$ref.split('/').pop()]
    return p
  }
  const props = d => {
    const out = {}
    for (const a of (d && d.allOf) || []) if (a.$ref) Object.assign(out, props(D[a.$ref.split('/').pop()]))
    return Object.assign(out, (d && d.properties) || {})
  }
  let holder = D[t]
  const segments = name.split('.')
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]
    const raw = props(holder)[seg.replace(/\[\]$/, '')]
    if (i === segments.length - 1) return raw && raw.$ref && raw.$ref.includes('/attribute.') ? { ...raw, ...D[raw.$ref.split('/').pop()] } : deref(raw)
    holder = deref(raw)
    if (holder && seg.endsWith('[]')) holder = deref(holder.items)
    if (!holder) return undefined
  }
}
