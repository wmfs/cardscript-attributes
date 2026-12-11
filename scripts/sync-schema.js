#!/usr/bin/env node
'use strict'

/*
 * Brings cardscript-schema in line with what the cardscript-to-quasar builders read.
 *
 * Dry run by default: prints what would change, as markdown (used as the nightly PR body).
 *   --apply            write the schema
 *   --schema <file>    schema.json to update (default: installed @wmfs/cardscript-schema)
 *   --builders <dir>   cardscript-to-quasar lib/builders folder (default: installed package)
 *   --report <file>    also write the markdown report to this file
 *   --remove           also remove attributes no builder reads (the nightly job doesn't: see below)
 *
 * - Adds attributes builders read but the schema lacks ("not in schema"), with the reference's
 *   type, allowed values, default and description ("TODO description" when there isn't one)
 * - Adds a definition for element types that have a builder but no schema definition
 * - Lists attributes no builder reads ("does nothing") and ones commented out in the builders. Only removes them
 *   with --remove: a new attribute is added to the schema before a builder reads it, so it looks unused until the
 *   builder change is released, and removing it automatically would undo that (sc-34750 review)
 * - Shared attributes (attribute.*) are added as a $ref, never copied
 */

const fs = require('fs')
const path = require('path')
const { generate } = require('../lib')

const TODO = 'TODO description'
// Shared attributes that mean the same on a nested row (a fact, column, badge or marker) as on an element
const NESTED_SHARED = ['showWhen', 'disableWhen', 'tooltip', 'validation', 'icon']

const args = process.argv.slice(2)
const flag = name => args.includes(name)
const opt = name => { const i = args.indexOf(name); return i > -1 ? args[i + 1] : undefined }

const schemaFile = opt('--schema') ? path.resolve(opt('--schema')) : require.resolve('@wmfs/cardscript-schema/lib/schema.json')
const builderDir = opt('--builders') && path.resolve(opt('--builders'))

const schema = JSON.parse(fs.readFileSync(schemaFile, 'utf8'))
const D = schema.definitions
const { attributes } = generate({ builderDir, schema, examples: [] })

const added = []
const removed = []
const unused = []
const newTypes = []
const todo = []

const typeOf = t => !t ? undefined : t.includes(' or ') ? t.split(' or ') : t
const refName = p => p && p.$ref && p.$ref.split('/').pop()

function propertySchema (row, shared) {
  if (shared) return { $ref: `#/definitions/attribute.${row.name}` }
  if (row.name === 'spacing') return { $ref: '#/definitions/SpacingStyle' }
  const p = {}
  const type = typeOf(row.type)
  if (type) p.type = type
  if (row.values.length && type === 'string') p.enum = row.values
  if (row.default !== null && row.default !== undefined && row.default !== '') p.default = row.default
  p.description = row.description || TODO
  return p
}

// The schema object that holds properties for a path like `facts[].title` or `templates.badge[].color`
function holderFor (def, segments, create = true) {
  let holder = def
  for (const seg of segments) {
    const isArray = seg.endsWith('[]')
    const key = seg.replace(/\[\]$/, '')
    holder.properties = holder.properties || {}
    let p = holder.properties[key]
    if (!p && !create) return null
    if (!p) p = holder.properties[key] = { type: isArray ? 'array' : 'object', description: TODO }
    if (refName(p) && D[refName(p)] && !refName(p).startsWith('attribute.')) p = D[refName(p)]
    if (isArray) {
      if (p.type && p.type !== 'array' && !(Array.isArray(p.type) && p.type.includes('array'))) {
        p.type = [...new Set([...(Array.isArray(p.type) ? p.type : [p.type]), 'array'])]
      }
      p.items = p.items || { type: 'object' }
      if (refName(p.items) && D[refName(p.items)]) p = D[refName(p.items)]
      else p = p.items
    }
    holder = p
  }
  return holder
}

function elementDefinition (t, c) {
  return {
    additionalProperties: true,
    type: 'object',
    description: c.description || TODO,
    properties: { type: { type: 'string', description: `Must be \`"${t}"\`.`, enum: [t] } },
    required: ['type']
  }
}

for (const [t, c] of Object.entries(attributes.components)) {
  if (c.plugin) continue // a plugin element's schema lives in the plugin package
  for (const row of c.attributes) {
    const segments = row.name.split('.')
    const leaf = segments.pop()

    if (row.status === 'undocumented') {
      if (!D[t]) {
        D[t] = elementDefinition(t, c)
        newTypes.push(t)
        const list = t.startsWith('Action.') ? D.Action.anyOf : D.CardElements.allOf[0].items[0].anyOf
        if (!list.some(r => refName(r) === t)) list.push({ $ref: `#/definitions/${t}` })
      }
      const holder = holderFor(D[t], segments)
      holder.properties = holder.properties || {}
      if (holder.properties[leaf]) continue // e.g. a parent created above
      const shared = (!segments.length || NESTED_SHARED.includes(leaf)) && !!D[`attribute.${leaf}`]
      holder.properties[leaf] = propertySchema({ ...row, name: leaf }, shared)
      added.push(`${t}.${row.name}`)
      if (!shared && !row.description) todo.push(`${t}.${row.name}`)
    }

    const doesNothing = row.status === 'schemaOnly' || row.status === 'notImplemented'
    if (doesNothing && D[t]) {
      const holder = segments.length ? holderFor(D[t], segments, false) : D[t]
      if (holder && holder.properties && leaf in holder.properties) {
        if (flag('--remove')) {
          delete holder.properties[leaf]
          if (Array.isArray(holder.required)) holder.required = holder.required.filter(k => k !== leaf)
          removed.push(`${t}.${row.name}`)
        } else {
          unused.push(`${t}.${row.name}`)
        }
      }
    }
  }
}

const list = items => items.length ? items.map(i => `- \`${i}\``).join('\n') : '- None'
const report = [
  '## Cardscript schema sync',
  '',
  'Generated by `cardscript-attributes/scripts/sync-schema.js` from what the cardscript-to-quasar builders read.',
  'Check each change: the probe shows what builders read, not what should be supported (internal props, typos, leftovers), and allowed values are partly inferred.',
  '',
  `### New element types (${newTypes.length})`, list(newTypes), '',
  `### Added (${added.length})`, list(added), '',
  `### Need a description (${todo.length})`, list(todo), '',
  ...(flag('--remove') ? [`### Removed: no builder reads them (${removed.length})`, list(removed), ''] : []),
  `### Check before merging: in the schema, but no builder reads them (${unused.length})`,
  'Not changed here. Remove any that are leftovers (`node scripts/sync-schema.js --remove` in cardscript-attributes). Keep any that are new and waiting for their builder change.',
  list(unused), ''
].join('\n')

console.log(report)
if (opt('--report')) fs.writeFileSync(path.resolve(opt('--report')), report)

const changed = added.length + removed.length > 0
if (flag('--apply') && changed) {
  fs.writeFileSync(schemaFile, JSON.stringify(schema, null, 2) + '\n')
  console.log(`Updated: ${schemaFile}`)
} else if (changed) {
  console.log('Dry run: nothing written. Add --apply to update the schema.')
} else {
  console.log('Schema already matches the builders.')
}
