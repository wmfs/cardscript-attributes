#!/usr/bin/env node
'use strict'

/*
 * CI check: fails (exit 1) when cardscript-schema and the cardscript-to-quasar builders disagree.
 * Read-only.
 *   --mode full|schema|builders  which problems fail (default: full). See lib/check.js.
 *   --schema <file>              schema.json to check (default: installed @wmfs/cardscript-schema)
 *   --builders <dir>             cardscript-to-quasar lib/builders folder (default: installed package)
 *
 * In cardscript-schema:      npx cardscript-check --mode schema --schema lib/schema.json
 * In cardscript-to-quasar:   npx cardscript-check --mode builders --builders lib/builders
 * In cardscript-attributes:  npm run check
 */

const fs = require('fs')
const path = require('path')
const check = require('../lib/check')

const args = process.argv.slice(2)
const opt = name => { const i = args.indexOf(name); return i > -1 ? args[i + 1] : undefined }

const schema = opt('--schema') && JSON.parse(fs.readFileSync(path.resolve(opt('--schema')), 'utf8'))
const builderDir = opt('--builders') && path.resolve(opt('--builders'))
const { problems, mode } = check({ schema, builderDir, mode: opt('--mode') })

if (!problems.length) {
  console.log(`Cardscript schema and builders match (${mode} check).`)
  process.exit(0)
}

for (const [kind, meaning] of Object.entries(check.PROBLEMS)) {
  const these = problems.filter(p => p.kind === kind)
  if (!these.length) continue
  console.log(`\n${meaning} (${these.length}):`)
  for (const p of these) console.log(`  ${p.component}.${p.attribute}${p.detail ? `: ${p.detail}` : ''}`)
}
console.log(`\n${problems.length} problem(s) (${mode} check).`)
console.log('Fix the schema or the builder. To bring the schema in line: node scripts/sync-schema.js in cardscript-attributes.')
process.exit(1)
