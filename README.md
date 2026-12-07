# cardscript-attributes

> Reference of every Cardscript component attribute: what the cardscript-to-quasar builders actually read, what cardscript-schema documents, and what Adaptive Cards 1.6 has.

## What it does

- Runs every cardscript-to-quasar builder on example definitions and records each attribute it reads
- Merges that with the cardscript-schema definitions, allowed values found in the builders' code, descriptions and the Adaptive Cards 1.6 baseline
- Gives each attribute a status:
  - `works`: read by a builder and in the schema
  - `undocumented`: read by a builder, missing from the schema
  - `schemaOnly`: in the schema, no builder reads it
  - `notImplemented`: commented out in the builder
  - `adaptiveCardsOnly`: in Adaptive Cards 1.6, not in Cardscript

## Use

The published reference (safe to bundle in the frontend, no Node APIs):

```js
import ATTRIBUTES from '@wmfs/cardscript-attributes/lib/component-attributes.json'
```

Generate it yourself (Node only), e.g. to mark what a gallery card shows:

```js
const { generate, renderDocs } = require('@wmfs/cardscript-attributes')
const { attributes } = generate({ examples: [galleryCard], usage: galleryCard })
const markdown = renderDocs(attributes, { notes: { TextBlock: 'Use the type scale.' } })
```

## Rebuild

After changing builders or the schema:

```bash
npm run build            # dry run: summary and which files are out of date
npm run build -- --apply # write lib/component-attributes.json and docs/component-reference.md
npm run build -- --check # exit 1 if out of date
```

`lib/data/examples.json` holds the example card the builders are run on (a snapshot of the cardscript-blueprint component gallery). Refresh it with `npm run build -- --examples <card.json> --apply`.

## License

[MIT](https://github.com/wmfs/cardscript-attributes/blob/master/LICENSE)
