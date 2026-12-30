#!/usr/bin/env bash
# Usage: stage.sh <empty folder>
# Puts the dedicated mods there as Federation bundles them, one folder per mod id.
# A mod can load only its own files, so each gets a copy of the shared ones it uses.
set -eu
out=${1:?usage: stage.sh <empty folder>}
here=$(cd "$(dirname "$0")" && pwd)
stage() {
  local id=$1 name; shift
  mkdir -p "$out/$id/Scripts"
  cp "$here/$id/Scripts/"*.lua "$out/$id/Scripts/"
  for name in "$@"; do cp "$here/shared/$name.lua" "$out/$id/Scripts/"; done
}
stage rafal.market-feed Context Log World
stage rafal.fleet-repair Context Log World
stage rafal.fleet-resume Context Log
stage rafal.stuck-log Context Log World
