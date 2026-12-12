#!/usr/bin/env bash
set -eu
export PATH="$HOME/go/bin:$HOME/.local/bin:$HOME/sdk/go/bin:/usr/local/bin:/usr/bin:/bin"
export GNOROOT="${GNOROOT:-$HOME/gno-src}"
unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
export NO_PROXY=127.0.0.1
umask 077
exec node server/stack.mjs "$@"
