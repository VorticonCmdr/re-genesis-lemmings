// Audit reads at the two bank ends using the original Z80 driver.
#include <stdio.h>
#include <assert.h>
#include <string.h>
static unsigned reads[65536 * 2];
#define TRACE_BANK(a)                                                                              \
    do {                                                                                           \
        if ((a) >= 0xe0000)                                                                        \
            ++reads[(a) - 0xe0000];                                                                \
    } while (0)
#include "../audio/player.c"

static unsigned ptr(unsigned p) { return rom[p] + 256 * rom[p + 1]; }
static void audition(int group, int code, int blocks) {
    memset(reads, 0, sizeof reads);
    play(group, code);
    for (int i = 0; i < blocks; i++)
        render(4096);
    assert(!reads[0xd8d1] && !reads[0x1ebdd]);
}
int main(int argc, char **argv) {
    if (argc != 2)
        return 2;
    FILE *f = fopen(argv[1], "rb");
    if (!f || fread(rom, 1, sizeof rom, f) != sizeof rom)
        return 2;
    fclose(f);
    // Effect 127 ends with a jump to $D0A5. Check both operand reads.
    audition(1, 142, 38);
    assert(reads[0xd8ce] && reads[0xd8cf] && reads[0xd8d0] && reads[0xd0a5]);
    for (int g = 2; g <= 3; g++) {
        const unsigned base = 0xe0000 + 32768 * g;
        for (int code = 1; code <= (g == 2 ? 14 : 9); code++) {
            const unsigned h = base + ptr(base + 2 + 2 * code) - 32768;
            const unsigned sample = base + ptr(h + 7) - 32768, n = ptr(h + 12);
            assert(rom[h + 6] == 0xdd && sample == h + 15 && rom[h + 9] == 255);
            audition(g, code, 96);
            for (unsigned p = sample; p < sample + n; p++)
                assert(reads[p - 0xe0000] == 1);
            assert(reads[sample + n - 0xe0000] == 0);
            printf("Bank %d code %d read %u bytes through %06X\n", g, code, n, sample + n - 1);
        }
    }
}
