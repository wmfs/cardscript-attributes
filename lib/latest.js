'use strict'

// The latest npm release of cardscript-schema or cardscript-to-quasar, installed into a temporary folder.
// The per-repo CI checks use it (sc-34750): each repo is checked against the other side as released now,
// not the older copy this package pins, so a schema or builder change never waits on a cardscript-attributes release.

const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')

function install (name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cardscript-latest-'))
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true })) // the check runs once, then exits
  execFileSync('npm', ['install', '--prefix', dir, '--no-save', '--no-audit', '--no-fund', '--omit=dev', '--loglevel=error', `@wmfs/${name}@latest`], { stdio: ['ignore', 'ignore', 'inherit'] })
  const pkgDir = path.join(dir, 'node_modules', '@wmfs', name)
  const { version } = require(path.join(pkgDir, 'package.json'))
  return { pkgDir, version }
}

// lib/builders folder of the latest @wmfs/cardscript-to-quasar
function latestBuilders () {
  const { pkgDir, version } = install('cardscript-to-quasar')
  return { builderDir: path.join(pkgDir, 'lib', 'builders'), version }
}

// Schema of the latest @wmfs/cardscript-schema
function latestSchema () {
  const { pkgDir, version } = install('cardscript-schema')
  return { schema: require(pkgDir).schema, version }
}

module.exports = { latestBuilders, latestSchema }
