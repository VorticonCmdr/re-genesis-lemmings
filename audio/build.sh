#!/bin/sh
set -eu
cd "$(dirname "$0")"
zig cc -target wasm32-freestanding -O3 -g0 -Wl,--strip-all -nostdlib -Iinclude -fno-builtin -Wl,--no-entry -Wl,--export=render -Wl,--export=play -Wl,--export=cartridge -o ../src/player.wasm player.c ym3438.c
