#!/usr/bin/env bash
# Nightly cardscript sync (sc-34750). Run by the CircleCI "nightly" schedule with --apply.
#
# 1. Attribute reference: regenerate it from the latest released cardscript-schema and cardscript-to-quasar.
#    If it changed, commit to master, which releases it. It always follows the releases, even when the schema
#    and builders don't fully match yet: the reference shows each attribute's status, and waiting for a match
#    could block it for good (sc-34750 review). Any mismatch is printed and step 2 raises the schema PR for it.
# 2. Schema: run sync-schema.js on cardscript-schema master. If anything differs, open or update one PR
#    (branch nightly/schema-sync). If nothing differs, close that PR if it is still open.
#    Never writes to cardscript-schema master.
#
# Dry run by default: prints what it would do, commits nothing, opens no PR and installs nothing.
#   --apply   install the latest releases, commit, push and open/update the PR (needs GH_TOKEN or GITHUB_TOKEN)
set -euo pipefail

APPLY=false
[[ "${1:-}" == "--apply" ]] && APPLY=true

OWNER=wmfs
SCHEMA_REPO=cardscript-schema
BRANCH=nightly/schema-sync
TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"
GIT_NAME="${NIGHTLY_GIT_NAME:-Cardscript nightly}"
GIT_EMAIL="${NIGHTLY_GIT_EMAIL:-cardscript-nightly@users.noreply.github.com}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

if $APPLY && [[ -z "$TOKEN" ]]; then
  echo "GH_TOKEN or GITHUB_TOKEN is needed with --apply" >&2
  exit 1
fi
remote () { echo "https://x-access-token:${TOKEN}@github.com/${OWNER}/$1.git"; }
commit () { git -c user.name="$GIT_NAME" -c user.email="$GIT_EMAIL" commit -q "$@"; }

cd "$ROOT"

echo "== 1. Attribute reference"
if $APPLY; then
  npm install --save-exact --no-audit --no-fund --loglevel=error @wmfs/cardscript-schema@latest @wmfs/cardscript-to-quasar@latest
else
  for p in cardscript-schema cardscript-to-quasar; do
    echo "@wmfs/$p: pinned $(node -p "require('./package.json').dependencies['@wmfs/$p']"), latest $(npm view "@wmfs/$p" version 2>/dev/null || echo '?')"
  done
  echo "Dry run: using the installed versions."
fi

node scripts/build.js --apply > /dev/null
if ! node scripts/check.js > "$WORK/check.txt"; then
  cat "$WORK/check.txt"
  echo "The released schema and builders don't fully match: step 2 raises the schema PR. The reference still follows the releases."
fi
if git diff --quiet -- package.json lib docs; then
  echo "Attribute reference is up to date."
elif $APPLY; then
  git --no-pager diff --stat -- package.json lib docs
  git add package.json lib/component-attributes.json docs/component-reference.md
  commit -m "build(deps): update cardscript-schema and cardscript-to-quasar, regenerate attribute reference"
  git push -q "$(remote cardscript-attributes)" HEAD:master
  echo "Committed to master: it releases from there."
else
  git --no-pager diff --stat -- package.json lib docs
  echo "Dry run: not committed."
  git checkout -q -- package.json lib docs
fi

echo
echo "== 2. Schema"
git clone -q --depth 1 "https://github.com/${OWNER}/${SCHEMA_REPO}.git" "$WORK/schema"
node scripts/sync-schema.js --schema "$WORK/schema/lib/schema.json" --apply --report "$WORK/report.md" > /dev/null
cd "$WORK/schema"

API="https://api.github.com/repos/${OWNER}/${SCHEMA_REPO}/pulls"
AUTH=(-H "Authorization: Bearer ${TOKEN}" -H "Accept: application/vnd.github+json")
open_pr () { curl -fsS "${AUTH[@]}" "${API}?head=${OWNER}:${BRANCH}&state=open" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const p=JSON.parse(s);console.log(p.length?p[0].number:"")})'; }

if git diff --quiet; then
  echo "cardscript-schema matches the builders: no PR needed."
  if $APPLY; then
    STALE=$(open_pr)
    if [[ -n "$STALE" ]]; then
      curl -fsS -X POST "${AUTH[@]}" "https://api.github.com/repos/${OWNER}/${SCHEMA_REPO}/issues/${STALE}/comments" -d '{"body":"Closed by the nightly job: cardscript-schema master now matches the builders."}' > /dev/null
      curl -fsS -X PATCH "${AUTH[@]}" "${API}/${STALE}" -d '{"state":"closed"}' > /dev/null
      echo "Closed stale PR #${STALE}."
    fi
  fi
  exit 0
fi
cat "$WORK/report.md"
if ! $APPLY; then
  echo "Dry run: no PR opened."
  exit 0
fi

git checkout -q -b "$BRANCH"
commit -am "feat: sync schema with the cardscript-to-quasar builders"
git push -q --force "$(remote "$SCHEMA_REPO")" "$BRANCH"

EXISTING=$(open_pr)
pr_json () { REPORT="$WORK/report.md" node -e 'const pr = { title: "feat: sync schema with the cardscript-to-quasar builders", body: require("fs").readFileSync(process.env.REPORT, "utf8") }; if (process.argv[1]) Object.assign(pr, { head: process.argv[1], base: "master" }); console.log(JSON.stringify(pr))' "$@"; }
if [[ -n "$EXISTING" ]]; then
  curl -fsS -X PATCH "${AUTH[@]}" "${API}/${EXISTING}" -d "$(pr_json)" > /dev/null
  echo "Updated PR #${EXISTING}."
else
  NUMBER=$(curl -fsS -X POST "${AUTH[@]}" "$API" -d "$(pr_json "$BRANCH")" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).number))')
  echo "Opened PR #${NUMBER}."
fi
