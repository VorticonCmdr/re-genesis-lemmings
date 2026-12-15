// Reproduce the aggregate ROM reads of every distinct primary sequence.
// The output is a bit per byte stored as 0/1, never cartridge contents.
#include <stdio.h>
#include <stdlib.h>
static unsigned char hits[65536];
#define TRACE_BANK(a)                                                                              \
    do {                                                                                           \
        int addr = (a);                                                                            \
        if (addr >= 0xe0000 && addr < 0xf0000)                                                     \
            hits[addr - 0xe0000] = 1;                                                              \
    } while (0)
static void fetched(int pc);
#define TRACE_FETCH fetched
#include "../audio/player.c"

// Observe entry to both Return handlers and the following event fetch.
// DE advances past the return command before the indirect dispatch.
static int src, edges[2048][2], edgeCount;
static void fetched(int pc) {
    int address = (bank & 31) * 32768 + (cpu.de & 32767);
    if (pc == 0xcf6 || pc == 0xce3)
        src = address - 1;
    if (src && (pc == 0x45f || pc == 0x810)) {
        int from = src;
        src = 0;
        for (int i = 0; i < edgeCount; i++)
            if (edges[i][0] == from && edges[i][1] == address)
                return;
        if (edgeCount >= 2048)
            exit(3);
        edges[edgeCount][0] = from;
        edges[edgeCount++][1] = address;
    }
}

int main(int argc, char **argv) {
    if (argc != 2)
        return 2;
    FILE *f = fopen(argv[1], "rb");
    if (!f || fread(rom, 1, sizeof rom, f) != sizeof rom)
        return 2;
    fclose(f);
    for (int i = 1; i <= 25; ++i) {
        play(rom[0x1276a + i * 2], rom[0x1276b + i * 2]);
        int blocks = (i == 13 || i == 15) ? 3100 : 1200;
        for (int j = 0; j < blocks; ++j)
            render(4096);
    }
    for (int group = 0; group < 2; ++group) {
        for (int code = 16; code <= 142; ++code) {
            play(group, code);
            for (int j = 0; j < 38; ++j)
                render(4096);
        }
    }
    for (int i = 0; i < edgeCount; i++)
        fprintf(stderr, "%06X %06X\n", edges[i][0], edges[i][1]);
    return fwrite(hits, 1, sizeof hits, stdout) == sizeof hits ? 0 : 1;
}
