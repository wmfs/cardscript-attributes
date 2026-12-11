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

## Keep the schema and builders in step

```bash
npm run check                 # exit 1 if the pinned schema and builders disagree (CI adds --report-only)
npm run sync-schema           # dry run: what the schema needs; add --apply to write it, --remove to also remove unused attributes
scripts/nightly.sh            # dry run of the nightly job; CI runs it with --apply
```

- The check fails on: attributes builders read that the schema lacks, schema attributes no builder reads, and attributes with no description, no allowed values (when the builder only accepts some) or a default that differs from the builder's
- cardscript-schema runs it with `--mode schema` and cardscript-to-quasar with `--mode builders`, both with `--against latest`, so each is checked against the other's latest release (not the version pinned here) and neither blocks the other:
  - New attribute: release the schema first, then the builder change
  - Removed attribute: release the builder first, then the schema change (or let the nightly schema PR remove it)
  - Both repos pin this package's major version (`@wmfs/cardscript-attributes@1`), so a new major release can't turn their PRs red
- Nightly (CircleCI schedule named `nightly` on master):
  - Regenerates this reference from the latest releases, commits and releases it, even if the schema and builders don't fully match yet (the reference shows each attribute's status)
  - Opens or updates one PR on cardscript-schema (branch `nightly/schema-sync`) when the schema needs attributes added, and closes it once master has them all; it never writes to cardscript-schema master
  - Once someone else pushes to that PR (e.g. to replace "TODO description"), the job stops updating it so their commits aren't overwritten: merge or close it and the next run raises a fresh one
  - Never removes attributes: ones no builder reads are listed under "Check before merging", because a new attribute goes into the schema before its builder change. Remove leftovers by hand with `npm run sync-schema -- --remove`
  - Pushes the regenerated reference straight to this repo's master, so the `github-app` token must be allowed to bypass branch protection here

## License

[MIT](https://github.com/wmfs/cardscript-attributes/blob/master/LICENSE)
