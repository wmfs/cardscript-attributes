/* eslint-env mocha */

'use strict'

const { expect } = require('chai')
const path = require('path')
const { generate, renderDocs, usedAttributes, check, attributes: published } = require('../lib')
const { schema } = require('@wmfs/cardscript-schema')
const cloneDeep = o => JSON.parse(JSON.stringify(o))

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
    // Types only in the examples (e.g. Input.Address once it moved to a plugin) are not components here
    const components = Object.keys(inv).filter(t => inv[t].hasBuilder || inv[t].inSchema)
    expect(Object.keys(attributes.components)).to.include.members(components)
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

  describe('Adaptive Cards decisions', () => {
    const decisions = ['add', 'covered', 'notSupported']
    const valid = d => decisions.includes(d.decision) && !!d.reason && (d.decision !== 'add' || !!d.story) && (d.decision !== 'covered' || !!d.by)

    it('gives every Adaptive Cards only attribute a decision', () => {
      const missing = []
      for (const [t, c] of Object.entries(attributes.components)) {
        for (const r of c.attributes) {
          if (r.status === 'adaptiveCardsOnly' && !(r.decision && valid(r.decision))) missing.push(`${t}.${r.name}`)
        }
      }
      expect(missing).to.eql([])
    })

    it('gives every missing element a decision', () => {
      for (const [t, c] of Object.entries(attributes.components)) {
        if (c.origin.startsWith('Adaptive Cards only')) expect(c.decision && valid(c.decision), t).to.equal(true)
      }
    })

    it('records the attributes Cardscript covers under another name', () => {
      const { attributes: A } = attributes.adaptiveCardsDecisions
      for (const k of ['isVisible', 'isEnabled', 'isRequired', 'errorMessage', 'label']) expect(A[k].decision, k).to.equal('covered')
      for (const [k, d] of Object.entries(A)) expect(valid(d), k).to.equal(true)
    })

    it('shows decisions in the docs', () => {
      const md = renderDocs(attributes)
      expect(md).to.include('## Adaptive Cards 1.6 decisions')
      expect(md).to.include('| `fallback` |  |  | Adaptive Cards only: Not supported |')
      expect(md).to.include('**Adaptive Cards decision:** To add ([sc-34759](https://app.shortcut.com/wmfs/story/34759))')
    })
  })

  describe('plugins', () => {
    const { registerPlugin, unregisterPlugin } = require('@wmfs/cardscript-schema')
    const widget = {
      name: 'test-widget-plugin',
      elements: {
        'Test.Widget': {
          schema: {
            type: 'object',
            description: 'A test widget.',
            properties: { type: { type: 'string', enum: ['Test.Widget'] }, size: { type: 'number', description: 'How big.' } },
            required: ['type']
          },
          builder: (definition, options, { ComponentBuilder }) => {
            const b = new ComponentBuilder(definition)
            b.addTag('test-widget').addAttribute('size', definition.size).addAttribute('colour', definition.colour)
            return b.compile()
          }
        }
      }
    }
    before(() => registerPlugin(widget))
    after(() => unregisterPlugin(widget.name))

    it('documents registered plugin elements, with the plugin name', () => {
      const c = generate().attributes.components['Test.Widget']
      expect(c.plugin).to.equal('test-widget-plugin')
      expect(c.attributes.find(r => r.name === 'size').status).to.equal('works')
    })

    it('checks plugin elements against their own schema', () => {
      expect(check().problems).to.deep.include({ kind: 'notInSchema', component: 'Test.Widget', attribute: 'colour' })
    })
  })

  describe('check', () => {
    it('finds attributes builders read that the schema lacks, in every mode', () => {
      const s = cloneDeep(schema)
      delete s.definitions.TextBlock.properties.wrap
      for (const mode of ['full', 'schema', 'builders']) {
        expect(check({ schema: s, mode }).problems, mode).to.deep.include({ kind: 'notInSchema', component: 'TextBlock', attribute: 'wrap' })
      }
    })

    it('finds schema attributes no builder reads, except in schema and builders mode', () => {
      const s = cloneDeep(schema)
      s.definitions.TextBlock.properties.sparkle = { type: 'boolean', description: 'Not real.' }
      expect(check({ schema: s }).problems).to.deep.include({ kind: 'doesNothing', component: 'TextBlock', attribute: 'sparkle' })
      // Only that it isn't reported: the pinned schema and builders can disagree in other ways (the nightly job follows releases)
      for (const mode of ['schema', 'builders']) {
        expect(check({ schema: s, mode }).problems.filter(p => p.kind === 'doesNothing'), mode).to.eql([])
      }
    })

    it('sync-schema keeps attributes no builder reads unless --remove is given', () => {
      const fs = require('fs')
      const os = require('os')
      const { execFileSync } = require('child_process')
      const s = cloneDeep(schema)
      s.definitions.TextBlock.properties.sparkle = { type: 'boolean', description: 'New, builder change to follow.' }
      const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sync-schema-')), 'schema.json')
      const sync = (...extra) => {
        fs.writeFileSync(file, JSON.stringify(s))
        const out = execFileSync('node', [path.join(__dirname, '../scripts/sync-schema.js'), '--schema', file, '--apply', ...extra], { encoding: 'utf8' })
        return { out, props: JSON.parse(fs.readFileSync(file, 'utf8')).definitions.TextBlock.properties }
      }
      const kept = sync()
      expect(kept.props).to.have.property('sparkle')
      expect(kept.out).to.include('`TextBlock.sparkle`')
      expect(sync('--remove').props).not.to.have.property('sparkle')
    })

    it('finds missing descriptions, allowed values and wrong defaults', () => {
      const s = cloneDeep(schema)
      const P = s.definitions.TextBlock.properties
      P.text.description = 'TODO description'
      delete P.weight.enum
      P.wrap.default = false
      const kinds = check({ schema: s, mode: 'schema' }).problems.map(p => `${p.kind} ${p.attribute}`)
      expect(kinds).to.include.members(['noDescription text', 'noValues weight', 'wrongDefault wrap'])
    })

    it('finds elements with no description', () => {
      const s = cloneDeep(schema)
      s.definitions.TextBlock.description = 'TODO description'
      expect(check({ schema: s, mode: 'schema' }).problems).to.deep.include({ kind: 'noDescription', component: 'TextBlock', attribute: null })
    })
  })

  it('has an up-to-date published reference (run: npm run build -- --apply)', () => {
    expect(JSON.parse(JSON.stringify(attributes))).to.eql(published)
  })
})
