#!/usr/bin/env bash
# Push only the validated JSON and embedded lightweight catalog from the current revision. Never rebase over a newer site.
set -euo pipefail
test "$GITHUB_REPOSITORY" = citrus-13/hana-cinema
test "$GITHUB_REF" = refs/heads/main
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
node .github/rana/lite.mjs
git add -- index.html catalog.json items/[0-9a-f].json
if git diff --cached --quiet; then exit 0; fi
if git diff --cached --name-only | grep -qvE '^(index\.html|catalog\.json|items/[a-f0-9]\.json)$';then
  echo 'Unexpected staged file. Skipping publication.' >&2
  exit 1
fi
git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' commit -m "Refresh verified Rana catalog $(date -u +%F-%H%M)"
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin HEAD:refs/heads/main
# Pages build records can be out of order. Require the exact public bytes
# of this revision, with main checked again before the draft is saved.
node .github/rana/verify-publication.mjs
echo "Verified 18 live files for $(git rev-parse HEAD)" >> "$GITHUB_STEP_SUMMARY"
