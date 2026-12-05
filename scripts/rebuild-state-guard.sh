#!/usr/bin/env bash
# Reproduce the previously verified local state guard; never deploy or load a wallet.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
version="$(cargo-build-sbf --version)"
printf '%s\n' "$version"
first_line="${version%%$'\n'*}"
if ! [[ "$first_line" =~ (^|[[:space:]])2\.3\.0($|[[:space:]]) ]]; then
  echo "Expected cargo-build-sbf 2.3.0; refusing to build with a different wrapper" >&2
  exit 1
fi
build_dir="$(mktemp -d "$HOME/qg-rebuild.XXXXXX")"
printf 'Source commit: %s\nFresh archive: %s\n' "$(git rev-parse HEAD)" "$build_dir"
git archive HEAD programs/state-guard | tar -x -C "$build_dir"
project="$build_dir/programs/state-guard"
lock_hash=1df9ad83532c70081c186b666b340e02a21136c021af06b56d21bcdafc49b2d1
elf_hash=70fda69201b04353fc312badc72da885581a19df01f6aba3d01bf00c0ff78702
printf '%s  %s\n' "$lock_hash" "$project/Cargo.lock" | sha256sum --check -
cargo build-sbf --tools-version v1.57 --manifest-path "$project/Cargo.toml" -- --locked
printf '%s  %s\n' "$lock_hash" "$project/Cargo.lock" | sha256sum --check -
printf '%s  %s\n' "$elf_hash" "$project/target/deploy/ghost_state_guard.so" | sha256sum --check -
echo "Verified expected state-guard ELF checksum; build artifacts retained privately at $build_dir"
