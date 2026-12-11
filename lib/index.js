'use strict'

const path = require('path')
const probe = require('./probe')
const inventory = require('./inventory')
const attributes = require('./attributes')
const renderDocs = require('./docs')

function defaultBuilderDir () {
  return path.join(path.dirname(require.resolve('@wmfs/cardscript-to-quasar')), 'builders')
}

// The installed schema, with registered plugin elements when the schema supports plugins (sc-34960)
function defaultSchema () {
  const { schema, getSchema } = require('@wmfs/cardscript-schema')
  return getSchema ? getSchema() : schema
}

/**
 * Generate the attribute reference from the cardscript-to-quasar builders and cardscript-schema.
 *
 * @param {object} [options]
 * @param {string} [options.builderDir] cardscript-to-quasar lib/builders folder (default: installed package)
 * @param {object} [options.schema] cardscript JSON schema (default: installed @wmfs/cardscript-schema)
 * @param {Array} [options.examples] extra cards or elements to run the builders on (added to the bundled examples)
 * @param {boolean} [options.replaceExamples] run the builders on `examples` only, without the bundled examples
 * @param {object} [options.usage] card whose attributes are marked `inGallery`, e.g. the component gallery
 * @returns {{ attributes: object, failures: object, builderDir: string, schema: object }}
 */
function generate (options = {}) {
  const builderDir = options.builderDir || defaultBuilderDir()
  const schema = options.schema || defaultSchema()
  const extra = options.examples || []
  const examples = options.replaceExamples ? extra : [require('./data/examples.json'), ...extra]
  const { reads, failures } = probe({ builderDir, examples })
  const inv = inventory({ schema, reads, builderDir, usage: options.usage })
  return { attributes: attributes(inv, { builderDir }), failures, builderDir, schema }
}

module.exports = {
  generate,
  check: (...args) => require('./check')(...args),
  // Registers a cardscript plugin so generate() and check() include its elements (sc-34960)
  registerPlugin: plugin => require('@wmfs/cardscript-schema').registerPlugin(plugin),
  renderDocs,
  decisionText: renderDocs.decisionText,
  usedAttributes: inventory.usedAttributes,
  GROUPS: attributes.GROUPS,
  OTHER: attributes.OTHER,
  // The published reference, generated from the builders and schema this package depends on
  get attributes () { return require('./component-attributes.json') }
}
