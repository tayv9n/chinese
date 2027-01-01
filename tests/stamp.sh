#!/bin/sh
# Run before committing any change to the site's files, so devices notice the new version.
cd "$(dirname "$0")/.." || exit 1
v=$(cat index.html app.js srs.js github.js cards.json grammar.json manifest.webmanifest fonts/*.woff2 icons/*.png | sha256sum | cut -c1-10)
sed -i "s/^const VERSION = .*/const VERSION = \"$v\";/" sw.js && echo "$v"
