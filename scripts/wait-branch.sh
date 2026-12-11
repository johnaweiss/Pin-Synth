#!/usr/bin/env bash
# Waits until a remote branch moves, checking every 40 seconds. Prints "Inform user 'Still awaiting cloud results...'"
# after each check that finds no new commit; prints the new commit and exits when the branch moves.
# Usage: scripts/wait-branch.sh <branch> [known-commit]   (known-commit defaults to the branch's current remote commit)
branch=$1
ref="refs/heads/$branch"
known=${2:-$(git ls-remote origin "$ref" | cut -f1)}
next=$((SECONDS+40))
while :; do
  sleep $((next>SECONDS ? next-SECONDS : 0)); next=$((next+40))
  now=$(git ls-remote origin "$ref" | cut -f1) || continue
  if [ -n "$now" ] && [ "$now" != "$known" ]; then echo "$branch moved: $known -> $now"; exit 0; fi
  echo "Inform user 'Still awaiting cloud results...'"
done
