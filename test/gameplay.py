"""Instrument a disposable build of Genesis Plus GX. Never modify the source checkout or ROM."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

REV = "51348f65738b0c75f4b8b4488fbc67645e3769af"
ROM = Path("game/Lemmings (NA).md").resolve()


def patch(base, path, replacements):
    file = base / path
    source = file.read_text()
    for old, new, n in replacements:
        assert source.count(old) == n, (path, old)
        source = source.replace(old, new)
    file.write_text(source)


def build(source, root):
    assert subprocess.check_output(["git", "-C", source, "rev-parse", "HEAD"], text=True).strip() == REV
    shutil.copytree(source, root, ignore=shutil.ignore_patterns(".git", "*.o", "*.a", "*.dylib"))
    # Instrument both the main opcode fetch and the instruction executed during IRQ latency.
    fetch = "REG_IR = m68ki_read_imm_16();"
    patch(root, "core/m68k/m68kcpu.c", [(fetch, "observe_pc(REG_PC); " + fetch, 2)])
    hooks = []
    for bits in (8, 16, 32):
        head = f"INLINE uint m68ki_read_{bits}(uint address)\n{{"
        hooks.append((head, head + f"\n  observe_read(0, address, {bits//8});", 1))
        relative = f"#define m68ki_read_pcrel_{bits}(A) "
        hooks.append((relative + f"m68k_read_pcrelative_{bits}(A)",
                      relative + f"(observe_read(0, (A), {bits//8}), m68k_read_pcrelative_{bits}(A))", 1))
    patch(root, "core/m68k/m68kcpu.h", hooks)
    bank = "if (zbank_memory_map[address >> 16].read)"
    patch(root, "core/memz80.c", [(bank, "observe_read(1, address, 1);\n      " + bank, 1)])
    dma = "if (m68k.memory_map[source>>16].read16)"
    patch(root, "core/vdp_ctrl.c", [(dma, "observe_read(2, source, 2);\n    " + dma, 1)])
    for path in ["core/m68k/m68kcpu.h", "core/memz80.c", "core/vdp_ctrl.c"]:
        file = root / path
        file.write_text("extern void observe_pc(unsigned);\n"
                        "extern void observe_read(unsigned, unsigned, unsigned);\n" + file.read_text())
    # Archive all frontend support objects too, so no installed libretro frontend is needed.
    subprocess.run(["make", "-s", "-j6", "-f", "Makefile.libretro", "GIT_VERSION=" + REV[:7],
                    "LD=ar", "LINKOUT=rcs ", "fpic=", "LDFLAGS=", "SHARED=", "LIBS=",
                    "TARGET=tmptrace.a"], cwd=root, check=True)


def link(root):
    subprocess.run(["cc", "-O3", "-I", root / "libretro/libretro-common/include",
                    "test/gameplay.c", root / "tmptrace.a", "-lz", "-lm", "-o", root / "trace"], check=True)


def runs(root):
    # Test the original ROM from a fresh machine every time. First dismiss
    # the intro, open the rating menu, then move right 0 to 3 times.
    menu = [(t, 0, 8) for t in (90, 150, 210, 270)]
    start = [(t, 0, 8) for t in range(565, 1310, 72)]
    routes = [("demos", 105000, [], [0x1f7c, 0xc692])]
    for i, (name, pcs) in enumerate([
        ("solo", [0x6c0, 0xc692, 0x2dd2]),
        ("split", [0x6a2, 0xc692, 0x342c, 0x3494, 0x4100]),
        ("password", [0xd28e]),
        ("option", [0x872]),
    ]):
        moves = [(300 + step * 58, 0, 128) for step in range(i)]
        actions = [(t, j % (i + 1), [1, 2, 16, 32, 64, 128, 256][j % 7])
                   for j, t in enumerate(range(1400, 4900, 34))] if i < 2 else []
        routes.append((name, 5000 if i < 2 else 2600, menu + moves + start + actions, pcs))
    for name, frames, events, required in routes:
        commands = "".join(f"{t} {port} {mask:x}\n{t+5} {port} 0\n" for t, port, mask in events)
        result = subprocess.run([root / "trace", ROM, str(frames)], input=commands, text=True,
                                capture_output=True)
        if result.returncode:
            raise RuntimeError(result.stderr)
        yield name, result.stdout, required


def verify(results):
    model = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", """
import fs from 'node:fs'
import {archive} from './src/rom.js'
const {audit:{code}} = archive(fs.readFileSync('game/Lemmings (NA).md'))
console.log(JSON.stringify({detached:code.detached, reached:[...code.reached]}))
"""]))
    watched = {0xed8d1, 0xfebdd}
    for r in model["detached"]:
        watched.update(range(r["start"], r["end"]))
    assert len(watched) == 1814
    union = set()
    total_frames = 0
    for name, text, required in results:
        pcs, reads, totals = {}, {}, {}
        words = frames = 0
        for line in text.splitlines():
            kind, addr, count, field = line.split()
            p = int(addr, 16)
            if kind == "C":
                words, frames = p, int(count)
            elif kind == "B":
                totals[p] = int(count)
            elif kind == "P":
                pcs[p] = int(count)
            elif kind == "R":
                reads[p, int(field)] = int(count)
        assert words == pcs[0x1de0] == 524032 and 0x1da2 in pcs and 0x1dac not in pcs
        assert set(required) <= pcs.keys(), (name, set(required) - pcs.keys())
        assert not pcs.keys() - set(model["reached"]), [hex(p) for p in pcs.keys() - set(model["reached"])]
        other = [(hex(p), chip, n) for (p, chip), n in reads.items() if p in watched]
        assert not other, (name, other[:20])
        if name == "demos":
            assert all((p, 0) in reads for p in range(0x1f3c, 0x1f7c))
            assert pcs[0x1f7c] >= 8 and pcs[0x200] > 1
            assert pcs[0x1d88] > 1 and pcs[0x1d92] == 1
            assert all(totals[chip] > 0 for chip in range(3))
        total_frames += frames
        union.update(pcs)
        print(name, frames, "frames,", len(pcs), "instruction sites,", sum(pcs.values()), "executions")
    assert total_frames == 120200 and len(union) == 11626
    print(len(union), "distinct instruction sites, no detached execution or extra watched reads")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp) / "gx"
        build(Path(sys.argv[1]), root)
        link(root)
        verify(runs(root))
