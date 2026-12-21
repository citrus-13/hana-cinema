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
sha=$(git rev-parse HEAD)
# A workflow token does not queue a Pages build simply by pushing to main.
gh api --method POST "repos/$GITHUB_REPOSITORY/pages/builds" --silent
for n in {1..28};do
  sleep 7
  read -r deployed status < <(gh api "repos/$GITHUB_REPOSITORY/pages/builds/latest" --jq '[.commit,.status]|join(" ")')
  if [ "$deployed" != "$sha" ];then continue;fi
  if [ "$status" = errored ];then exit 1;fi
  if [ "$status" = built ];then
    if curl --proto '=https' --max-time 15 --silent --fail --max-filesize 25000000 "https://citrus-13.github.io/hana-cinema/catalog.json?release=$sha" | cmp -s catalog.json - &&
       curl --proto '=https' --max-time 20 --silent --fail --max-filesize 25000000 "https://citrus-13.github.io/hana-cinema/?release=$sha" | cmp -s index.html - ;then
      echo "Verified live catalog for $sha" >> "$GITHUB_STEP_SUMMARY"
      exit 0
    fi
  fi
done
echo 'Pages publication could not be verified' >&2
exit 1
