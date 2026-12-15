"""Independent 68000 execution probes for GM T-15063 -00.

Run from the project root with machine68k installed. Single-step every
dispatch slot, each interrupt vector assignment and the nested split-screen
continuation. Bus responses and device inputs are synthetic.
"""
from pathlib import Path
import subprocess
import json
from machine68k import Machine, CPUType, Register as R

rom = Path("game/Lemmings (NA).md").read_bytes()
expected = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", """
import fs from 'node:fs'
import {archive} from './src/rom.js'
const {audit:{code}}=archive(fs.readFileSync('game/Lemmings (NA).md'))
console.log(JSON.stringify([...code.indirect]))
"""]))
machine = Machine(CPUType.M68000, 16384)
mem, cpu = machine.mem, machine.cpu
mem.w_block(0, rom)
cpu.w_sr(0x2700)
cpu.w_sp(0xffff00)


def step():
    cpu.execute(1)
    return cpu.r_pc()


def jump(pc, count):
    cpu.w_pc(pc)
    for _ in range(count):
        step()
    return cpu.r_pc()


def dispatch():
    writers = {0x1730: [0x43e, 0x209a, 0x21b4, 0xf95c, 0xfa30],
               0x29de: [0x20a6, 0x10e20]}
    total = 0
    for pc, choices in expected:
        if pc in writers:
            targets = set()
            for start in writers[pc]:
                # Run LEA, optional NOP, MOVE, then indirect load and JMP.
                jump(start, 3 if mem.r16(start+4)==0x4e71 else 2)
                targets.add(jump(pc-6, 2))
            assert targets == set(choices), (hex(pc), targets)
        else:
            for index, dest in enumerate(choices):
                width = 4 if pc == 0x68c else 2
                reg = (mem.r16(pc-2) >> 12) & 7
                cpu.w_reg(reg, index*width)
                actual = jump(pc-4, 2)
                assert actual == dest, (hex(pc), index, hex(dest), hex(actual))
        total += len(choices)
    print(len(expected), "dispatch sites,", total, "slots and handler targets")


def split(index, flags, buttons):
    # Begin on the horizontal interrupt vector with its exception frame.
    mem.clear_block(0xff0000,65536,0)
    cpu.w_sr(0x2400)
    cpu.w_sp(0xfff000)
    mem.w16(cpu.r_sp(),0x2300)
    mem.w32(cpu.r_sp()+2,0x200)
    mem.w32(0xfff9d6,0x29e0)
    mem.w8(0xfff548,1)
    mem.w16(0xfff9de,4)
    mem.w8(0xfff54d,index)
    for player in [0xfff468,0xfff49a]:mem.w8(player+0x2b,15)
    mem.w8(0xfff9d4,flags)
    cpu.w_pc(mem.r32(28*4))
    trace=[]
    for n in range(50000):
        pc=cpu.r_pc()
        trace.append(pc)
        if pc==0x200: break
        # Model bus grant, completed VDP transfers and controller reads.
        mem.w16(0xa11100,0)
        mem.w16(0xc00004,0)
        mem.w8(0xa10003,buttons)
        mem.w8(0xa10005,buttons)
        if pc==0x3584: mem.w8(0xfff9d5,0)
        step()
    seq=[0x29fc,0x342c,0x3458,0x3494,0x3580,0x4100,0x3584,0x2a1c,0x2a1e,0x200]
    assert [pc for pc in trace if pc in seq]==seq, (index,hex(flags),[hex(p) for p in trace[-15:]])
    assert cpu.r_sp()==0xfff006
    return set(trace)


def isolated():
    # Synthetic entry tests reveal the behavior of code with no vector path.
    # Run only the fragments under study. Stub the destinations of sound-test calls for
    # screen setup, interrupt sync and text rendering, which the viewer decodes.
    covered=set()
    stubs = {0x1552:0x6ed4, 0x155c:0x71e2, 0x1560:0x1850, 0x157c:0x1712}
    def probe(start, end=0x200, d0=0, d1=0, d2=0, buttons=0, z=0, x=0, busy=0):
        mem.clear_block(0xff0000,65536,0)
        cpu.w_sr(0x2700|z)
        cpu.w_sp(0xfff000)
        mem.w32(cpu.r_sp(),0x200)
        for reg in range(16):
            if reg<15: cpu.w_reg(reg,0)
        for reg,val in [(R.A0,0xff3000),(R.A1,0xa11100),(R.A3,0xff4200),(R.A5,0xff1000),
                        (R.D0,d0),(R.D1,d1),(R.D2,d2)]:
            cpu.w_reg(reg,val&0xffffffff)
        mem.w16(0xff4202,x)
        if start==0x6e5c:mem.w16(0xff2ffe,0x4001)
        mem.w16(0xff3004,x)
        mem.w8(0xfff47b,buttons)
        mem.w8(0xfff9f2,busy)
        mem.w8(0xa01fe4,buttons&1)
        cpu.w_pc(start)
        for n in range(5000):
            p=cpu.r_pc()
            if p==end and n: return
            covered.add(p)
            if p in stubs:
                assert step() == stubs[p]
                assert mem.r32(cpu.r_sp()) == p+4
                cpu.w_pc(mem.r32(cpu.r_sp()))
                cpu.w_sp(cpu.r_sp()+4)
                continue
            if p in (0x1392,0x139a):mem.w8(0xa10007,0xd)
            if p==0x13a0:mem.w8(0xa10007,4)
            mem.w16(0xa11100,0)
            mem.w16(0xc00004,0)
            step()
        raise AssertionError((hex(start),hex(cpu.r_pc())))
    for pc in range(0x306,0x406,4):
        probe(pc,pc)
    probe(0x137a)
    assert mem.r8(0xff101b)==255
    for buttons in [0, 0x10, 0x20, 0xff]:
        probe(0x1552, 0x200 if buttons & 128 else 0x15d0, buttons=buttons)
        assert mem.r8(0xfff558) == (255 if buttons & 0x30 else 0)
        assert mem.r8(0xfff560) == (255 if buttons & 0x20 else 0)
    for pc in [0x1c8a,0x1cb0,0x1d2e,0x1d38,0x1d42,0x1d4c,0x1d60,0x1d6a,0x2b58,0x6b52,0x6bd8,0x6c22,0x7492,0x8b44,0x10962]:
        probe(pc)
    assert 0x8b44 in covered
    for dx,x in [(4,270),(-3,1),(4,1),(-1,15)]:probe(0x4590,d0=dx,x=x)
    for x in [201,214,231]:probe(0x492c,d1=x)
    # A second subtraction cannot follow the clamp to 272. Test it directly.
    probe(0x4996,0x499a)
    probe(0x6d0a,d1=1)
    probe(0x6d8c,d1=1)
    probe(0x6e08,d1=42,d2=4)
    probe(0x6e5c,d1=2,d2=1)
    probe(0x6eac,d1=2,d2=1)
    probe(0xde50,0xe084,z=4)
    probe(0xde50,0xdce4,z=0)
    for y in [10,200]:probe(0x1055e,0x1020a,x=y)
    for pc in [0x124b0,0x124f6,0x1253c,0x12582]:
        for button in [0,1]:
            probe(pc,buttons=button)
    return covered


def transfer():
    # Exercise the receiver using stage 1 from this cartridge as a fixture.
    # Its 48-byte descriptor and variable-length layout travel together.
    p=0x166a8+2
    for _ in range(3):
        p+=2+4*int.from_bytes(rom[p:p+2],"big")
    level=rom[0x14000:0x14030]+rom[0x166a8:p]
    packet=b'M'+len(level).to_bytes(2,'big')+level
    pos=0
    cpu.w_pc(0x13b8)
    for i in range(len(packet)*30):
        pc=cpu.r_pc()
        if pc==0x6c0:break
        if pc in (0x13d4,0x13fa,0x1422,0x13da,0x1400,0x1428):
            mem.w8(0xa10007,packet[pos]&15)
        if pc in (0x13e0,0x1406,0x142e):
            mem.w8(0xa10007,packet[pos]>>4)
            pos+=1
        step()
    assert pos==len(packet) and cpu.r_pc()==0x6c0
    assert mem.r_block(0xff9200,len(level))==level
    assert mem.r8(0xfff9e8)==255
    assert jump(0x5232,3)==0x5242 and cpu.r_reg(R.A6)==0xff9200
    assert jump(0xc692,3)==0xc6a2 and cpu.r_reg(R.A3)==0xff9230
    print("Expansion input verified",len(level),"bytes, stage and layout selected from RAM")

def checksum():
    # Invoke the original check through its caller, including the comparison
    # and result flag. Only the emulator's private memory changes.
    for p in (None, 0xed8d1, 0xfebdd):
        if p is not None:
            assert mem.r8(p) == 0
            mem.w8(p, 1)
        mem.w8(0xfffe0a, 0)
        cpu.w_sp(0xfff000)
        cpu.w_pc(0x44e)
        for _ in range(1100000):
            if cpu.r_pc() == 0x1d9c:
                break
            step()
        else:
            raise AssertionError("Checksum did not return")
        total = cpu.r_reg(R.D0) & 0xffff
        assert total == (0x1de4 if p is None else 0x1de5)
        for _ in range(180):
            if step() == 0x452:
                break
        assert cpu.r_pc() == 0x452
        assert mem.r8(0xfff9d0) == (0 if p is None else 255)
        if p is not None:
            mem.w8(p, 0)
    print("Original checksum 1DE4, both individual byte changes give 1DE5 and set the failure flag")


try:
    checksum()
    dispatch()
    covered=set()
    for buttons in [0,0xff,0xfe]:
        for index in range(6):
            covered.update(split(index,0,buttons))
            covered.update(split(index,1<<index,buttons))
        for flags in [64,128]:
            covered.update(split(0,flags,buttons))
    print("Split-screen instructions",len(covered))
    outside=isolated()
    transfer()
    old=json.loads(subprocess.check_output(["node","--input-type=module","-e","""
import fs from 'node:fs'
import {archive} from './src/rom.js'
const {lines,reached}=archive(fs.readFileSync('game/Lemmings (NA).md')).audit.code
console.log(JSON.stringify([...lines.keys()].filter(p=>!reached.has(p)||p>=0x3494&&p<0x3584||p>=0x4100&&p<0x420c)))
"""]))
    split_paths = {p for p in old if 0x3494 <= p < 0x3584 or 0x4100 <= p < 0x420c}
    detached = set(old) - split_paths
    assert len(split_paths) == 121 and split_paths <= covered
    assert len(detached) == 534 and detached <= outside
    print(len(split_paths), "reconnected,", len(detached), "isolated addresses checked")
finally:
    machine.cleanup()
