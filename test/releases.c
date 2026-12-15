// Feed the original FM handlers controlled channel state. This isolates the
// envelope interpreter without fabricating a song or changing driver bytes.
#include <stdio.h>
#include <stdlib.h>
#include <assert.h>
#define TRACE_BANK(a) ((void)0)
#include "../audio/player.c"

static unsigned char *ch;
static void run(int pc, int stop) {
    pins = z80_prefetch(&cpu, pc);
    for (int n = 0; n < 1000; n++) {
        tick();
        if ((pins & (Z80_M1 | Z80_RD)) == (Z80_M1 | Z80_RD) && Z80_GET_ADDR(pins) == stop)
            return;
    }
    fprintf(stderr, "Timeout at %04X\n", cpu.pc);
    exit(1);
}
static unsigned ptr(int off) { return ch[off] | (ch[off + 1] << 8); }
static void probe(int start, int end, int ticks, unsigned expected) {
    ch[0x12] = start;
    ch[0x13] = start >> 8;
    ch[0x15] = 1;
    ch[0x14] = 127;
    unsigned hash = 2166136261u;
    for (int t = 1; t <= ticks; t++) {
        run(0x05ca, 0x0604);
        for (int j = 0x12; j <= 0x15; j++)
            hash = (hash ^ ch[j]) * 16777619u;
        if (t == 1 || t == 2 || t == 256 || t == 257 || t == 258 || t == ticks)
            printf("%04X tick %d  next %04X  attenuation %d  count %d\n", start, t, ptr(0x12),
                   ch[0x14], ch[0x15]);
    }
    printf("hash %08X\n", hash);
    assert(ptr(0x12) == end && hash == expected);
}
int main(int argc, char **argv) {
    if (argc != 2)
        return 2;
    FILE *f = fopen(argv[1], "rb");
    if (!f || fread(rom, 1, sizeof rom, f) != sizeof rom)
        return 2;
    fclose(f);
    z80_init(&cpu);
    bank = 29;
    for (int i = 0; i < 0x121d; i++)
        ram[i] = rom[0x12b9c + i];
    // Execute each indirect command dispatch through JP (HL). Stop when
    // the handler is fetched, before it can modify channel or device state.
    for (int psg = 0; psg < 2; psg++) {
        for (int op = 0xd8; op <= 0xff; op++) {
            int slot = (psg ? 0xa78 : 0xac8) + 2 * (op - 0xd8);
            cpu.a = op;
            run(psg ? 0x826 : 0x465, ram[slot] | (ram[slot + 1] << 8));
        }
    }
    puts("80 FM and PSG dispatch slots verified");
    cpu.ix = 0x1231;
    ch = ram + cpu.ix;
    int refs[] = {0xbb21, 0xbc87, 0xc28c, 0xc476};
    for (int i = 0; i < 4; i++) {
        cpu.iy = cpu.ix;
        cpu.a = 0;
        run(0x0240, 0x0246);
        cpu.de = refs[i] + 1;
        run(0x0ea6, 0x045f);
        assert(ptr(0x16) == (i < 2 ? 0xbb14 : 0xc812));
        // Every possible length. At zero the driver fetches a new command
        // instead of comparing the remaining time against the threshold.
        for (int n = 0; n < 256; n++) {
            ch[4] = n;
            run(0x051b, 0x0531);
            assert(ch[10] == 0 && ch[11] == 0);
            ch[0x12] = ch[0x13] = 0;
            for (int remaining = (n ? n : 256) - 1; remaining; remaining--) {
                ch[4] = remaining;
                run(0x0474, 0x048c);
                assert(ptr(0x12) == 0);
            }
        }
        // Positive control. Set the comparison counter directly to one.
        ch[10] = 1;
        ch[4] = 1;
        run(0x0474, 0x048c);
        assert(ptr(0x12) == ptr(0x16));
    }
    probe(0xbb14, 0xbfc3, 28170 + 256, 0xfc584f7d);
    probe(0xc812, 0x0333, 16293 + 1, 0x21e78dc3);
    return 0;
}
