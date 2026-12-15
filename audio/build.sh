#!/bin/sh
set -eu
cd "$(dirname "$0")"
zig cc -target wasm32-freestanding -O3 -nostdlib -Iinclude -fno-builtin -Wl,--no-entry -Wl,--export=render -Wl,--export=play -Wl,--export=cartridge -o ../src/player.wasm player.c ym3438.c
