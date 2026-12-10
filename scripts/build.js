#!/usr/bin/env node
'use strict'

/*
 * Regenerates lib/component-attributes.json and docs/component-reference.md.
 *
 * Dry run by default: prints a summary and which files would change.
 *   --apply                 write the files
 *   --check                 exit 1 if the files are out of date (for CI)
 *   --builders <dir>        cardscript-to-quasar lib/builders folder (default: installed package)
 *   --schema <file>         cardscript-schema schema.json (default: installed package)
 *   --examples <card.json>  replace lib/data/examples.json with this card (with --apply), e.g. the component gallery
 */

const fs = require('fs')
const path = require('path')
const { generate, renderDocs, OTHER } = require('../lib')

const args = process.argv.slice(2)
const flag = name => args.includes(name)
const opt = name => { const i = args.indexOf(name); return i > -1 ? args[i + 1] : undefined }

const ROOT = path.join(__dirname, '..')
const ATTRS = path.join(ROOT, 'lib/component-attributes.json')
const DOCS = path.join(ROOT, 'docs/component-reference.md')
const EXAMPLES = path.join(ROOT, 'lib/data/examples.json')

const examplesFile = opt('--examples')
const examples = examplesFile ? JSON.parse(fs.readFileSync(path.resolve(examplesFile), 'utf8')) : null
const builderDir = opt('--builders') && path.resolve(opt('--builders'))
const schema = opt('--schema') && JSON.parse(fs.readFileSync(path.resolve(opt('--schema')), 'utf8'))

// --examples replaces the bundled examples, so generate from that card alone: the result then matches what the
// staleness test generates from the new examples.json after --apply
const { attributes, failures } = generate({ builderDir, schema, examples: examples ? [examples] : [], replaceExamples: !!examples })
const files = [
  [ATTRS, JSON.stringify(attributes, null, 1) + '\n'],
  [DOCS, renderDocs(attributes) + '\n']
]
if (examples) files.push([EXAMPLES, JSON.stringify(examples, null, 1) + '\n'])

// Summary
const C = attributes.components
const counts = {}
for (const c of Object.values(C)) for (const r of c.attributes) counts[r.status] = (counts[r.status] || 0) + 1
console.log(`${Object.keys(C).length} components:`, counts)
console.log('Adaptive Cards only (missing):', Object.entries(C).filter(([, c]) => c.origin.startsWith('Adaptive Cards only')).map(([t]) => t).join(', '))
const other = Object.entries(C).filter(([, c]) => c.group === OTHER).map(([t]) => t)
if (other.length) console.log(`Not in a group (add to GROUPS in lib/attributes.js): ${other.join(', ')}`)
if (Object.keys(failures).length) console.log('Builders that threw while probing (expected for some):', Object.keys(failures).join(', '))

const changed = files.filter(([file, text]) => !fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text)
for (const [file] of changed) console.log(`${flag('--apply') ? 'Updated' : 'Out of date'}: ${path.relative(ROOT, file)}`)
if (!changed.length) console.log('Up to date.')

if (flag('--apply')) {
  for (const [file, text] of changed) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text)
  }
} else if (changed.length) {
  if (flag('--check')) process.exit(1)
  console.log('Dry run: nothing written. Add --apply to update the files.')
}
