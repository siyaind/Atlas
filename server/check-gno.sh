#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/go/bin:$HOME/.local/bin:$HOME/sdk/go/bin:/usr/local/bin:/usr/bin:/bin"
export GNOROOT="${GNOROOT:-$HOME/gno-src}"
gno version
gno version | grep -q 'v1.8.1$'
go version -m "$(command -v gnodev)" | sed -n '1,3p'
go version -m "$(command -v gnokey)" | sed -n '1,3p'
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cp -R chain "$work/chain"
cd "$work/chain"
gno fmt -diff -imports=false ./...
echo "Gno format check passed"
gno lint ./...
echo "Gno lint passed"
gno test -v ./...
