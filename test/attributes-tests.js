/* eslint-env mocha */

'use strict'

const { expect } = require('chai')
const path = require('path')
const { generate, renderDocs, usedAttributes, attributes: published } = require('../lib')

describe('cardscript-attributes', function () {
  this.timeout(30000)
  let attributes

  before(() => {
    attributes = generate().attributes
  })

  it('groups every component', () => {
    for (const c of Object.values(attributes.components)) expect(attributes.groups).to.include(c.group)
  })

  it('includes every component with a builder or in the schema', () => {
    const builderDir = path.join(path.dirname(require.resolve('@wmfs/cardscript-to-quasar')), 'builders')
    const { reads } = require('../lib/probe')({ builderDir, examples: [require('../lib/data/examples.json')] })
    const inv = require('../lib/inventory')({ schema: require('@wmfs/cardscript-schema').schema, reads, builderDir })
    expect(Object.keys(attributes.components)).to.include.members(Object.keys(inv))
  })

  it('puts components missing from GROUPS in a catch-all group', () => {
    const inv = { NewThing: { description: '', inSchema: false, hasBuilder: true, attributes: [] } }
    const out = require('../lib/attributes')(inv, { builderDir: __dirname })
    expect(out.components.NewThing.group).to.equal('Other')
    expect(out.groups).to.include('Other')
  })

  it('gives every attribute a known status', () => {
    const statuses = ['works', 'undocumented', 'schemaOnly', 'notImplemented', 'adaptiveCardsOnly']
    for (const c of Object.values(attributes.components)) {
      for (const r of c.attributes) expect(statuses).to.include(r.status)
    }
  })

  it('finds attributes the builders read', () => {
    const text = attributes.components.TextBlock.attributes.find(r => r.name === 'text')
    expect(text.status).to.equal('works')
  })

  it('lists Adaptive Cards elements Cardscript is missing', () => {
    expect(attributes.components['Action.Execute'].origin).to.equal('Adaptive Cards only (missing)')
  })

  it('only marks usage when a usage card is given', () => {
    const r = attributes.components.TextBlock.attributes[0]
    expect(r).to.not.have.property('inGallery')
    const card = { type: 'AdaptiveCard', body: [{ type: 'TextBlock', text: 'Hi' }] }
    const withUsage = generate({ usage: card }).attributes
    expect(withUsage.components.TextBlock.attributes.find(a => a.name === 'text').inGallery).to.equal(true)
    expect(usedAttributes(card).TextBlock.has('text')).to.equal(true)
  })

  it('renders docs with a table per component', () => {
    const md = renderDocs(attributes, { notes: { TextBlock: 'Use the type scale.' } })
    expect(md).to.include('### TextBlock')
    expect(md).to.include('**Improve:** Use the type scale.')
  })

  it('has an up-to-date published reference (run: npm run build -- --apply)', () => {
    expect(JSON.parse(JSON.stringify(attributes))).to.eql(published)
  })
})
