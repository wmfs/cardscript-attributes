#!/usr/bin/env node
'use strict'

/*
 * CI check: fails (exit 1) when cardscript-schema and the cardscript-to-quasar builders disagree.
 * Read-only.
 *   --mode full|schema|builders  which problems fail (default: full). See lib/check.js.
 *   --schema <file>              schema.json to check (default: installed @wmfs/cardscript-schema)
 *   --builders <dir>             cardscript-to-quasar lib/builders folder (default: installed package)
 *   --report-only                print the problems but exit 0 (errors still exit 1)
 *   --against latest             take whichever of --schema and --builders isn't given from its latest npm
 *                                release, not the version this package pins (default: installed)
 *   --plugin <module>            register a cardscript plugin first and check only its elements (repeatable)
 *
 * In cardscript-schema:      npx -p @wmfs/cardscript-attributes@1 cardscript-check --mode schema --schema lib/schema.json --against latest
 * In cardscript-to-quasar:   npx -p @wmfs/cardscript-attributes@1 cardscript-check --mode builders --builders lib/builders --against latest
 * In cardscript-attributes:  npm run check -- --report-only (the pinned versions; reported, not a gate)
 * In a plugin package:       npx -p @wmfs/cardscript-attributes@1 cardscript-check --mode schema --plugin ./lib/plugin
 */

const fs = require('fs')
const path = require('path')
const check = require('../lib/check')

const args = process.argv.slice(2)
const opt = name => { const i = args.indexOf(name); return i > -1 ? args[i + 1] : undefined }

const all = name => args.flatMap((a, i) => a === name && args[i + 1] ? [args[i + 1]] : [])

// Plugins: a path (./lib/plugin) or an installed module name
const plugins = all('--plugin').map(p => require(p.startsWith('.') || path.isAbsolute(p) ? path.resolve(p) : p))
if (plugins.length) {
  const { registerPlugin } = require('@wmfs/cardscript-schema')
  if (!registerPlugin) throw new Error('The installed @wmfs/cardscript-schema does not support plugins yet')
  plugins.forEach(registerPlugin)
}
const pluginTypes = new Set(plugins.flatMap(p => Object.keys(p.elements)))

let schema = opt('--schema') && JSON.parse(fs.readFileSync(path.resolve(opt('--schema')), 'utf8'))
let builderDir = opt('--builders') && path.resolve(opt('--builders'))

const against = opt('--against') || 'installed'
if (!['installed', 'latest'].includes(against)) throw new Error(`Unknown --against '${against}': use installed or latest`)
if (against === 'latest') {
  const { latestSchema, latestBuilders } = require('../lib/latest')
  if (!schema) {
    const latest = latestSchema()
    schema = latest.schema
    console.log(`Checking against @wmfs/cardscript-schema ${latest.version} (latest).`)
  }
  if (!builderDir) {
    const latest = latestBuilders()
    builderDir = latest.builderDir
    console.log(`Checking against @wmfs/cardscript-to-quasar ${latest.version} (latest).`)
  }
}
const result = check({ schema, builderDir, mode: opt('--mode') })
const mode = result.mode
const problems = plugins.length ? result.problems.filter(p => pluginTypes.has(p.component)) : result.problems

if (!problems.length) {
  console.log(`Cardscript schema and builders match (${mode} check${plugins.length ? `, plugin elements: ${[...pluginTypes].join(', ')}` : ''}).`)
  process.exit(0)
}

for (const [kind, meaning] of Object.entries(check.PROBLEMS)) {
  const these = problems.filter(p => p.kind === kind)
  if (!these.length) continue
  console.log(`\n${meaning} (${these.length}):`)
  for (const p of these) console.log(`  ${p.component}${p.attribute ? `.${p.attribute}` : ''}${p.detail ? `: ${p.detail}` : ''}`)
}
console.log(`\n${problems.length} problem(s) (${mode} check).`)
console.log('Fix the schema or the builder. To bring the schema in line: node scripts/sync-schema.js in cardscript-attributes.')
process.exit(args.includes('--report-only') ? 0 : 1)
