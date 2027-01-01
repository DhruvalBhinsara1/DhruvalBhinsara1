#!/bin/sh
# Films go to their own branch with a single commit, so this repo never grows.
# The films go up first: the README must never point at pictures that aren't there.
set -eu
remote=$(git remote get-url origin)
auth=$(git config --get http.https://github.com/.extraheader || true)
cd prints
rm -rf .git
git init -q -b prints
[ -z "$auth" ] || git config http.https://github.com/.extraheader "$auth"
git add -A
git -c user.name="$1" -c user.email="$2" commit -q -m "Film the projects"
git push -q --force "$remote" prints
rm -rf .git
cd ..
git add README.md
git diff --cached --quiet && exit 0
git -c user.name="$1" -c user.email="$2" commit -q -m "Update the contact sheet"
git push -q origin HEAD:main
