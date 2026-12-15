// Headless libretro host. Observations only, inputs via the two joypads.
#include "libretro.h"
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>

static unsigned frame, buttons[2], current, checksum;
static uint32_t hits[0x13000], first[0x13000];
static uint32_t reads[3][0x100000];
static unsigned long long executed, bus[3];

void observe_pc(unsigned pc) {
    pc &= 0xffffff;
    current = pc;
    executed++;
    if (pc >= sizeof hits / sizeof *hits) {
        fprintf(stderr, "Unexpected execution %06x at frame %u\n", pc, frame);
        exit(3);
    }
    if (!hits[pc]++)
        first[pc] = frame;
}

void observe_read(unsigned chip, unsigned addr, unsigned size) {
    addr &= 0xffffff;
    if (addr >= 0x400000)
        return;
    if (chip == 0 && current == 0x1de0 && addr >= 0x200) {
        if (addr != 0x200 + checksum * 2 || size != 2) {
            fprintf(stderr, "Checksum %x, expected %x, width %u\n", addr, 0x200 + checksum * 2,
                    size);
            exit(7);
        }
        checksum++;
        return;
    }
    bus[chip] += size;
    while (size--)
        reads[chip][(addr++) & 0xfffff]++;
}

static bool env(unsigned cmd, void *data) {
    return cmd == RETRO_ENVIRONMENT_SET_PIXEL_FORMAT || cmd == RETRO_ENVIRONMENT_GET_INPUT_BITMASKS;
}
static void video(const void *p, unsigned w, unsigned h, size_t pitch) {}
static size_t sound(const int16_t *p, size_t n) { return n; }
static void audio(int16_t l, int16_t r) {}
static void poll(void) {}
static int16_t input_cb(unsigned port, unsigned device, unsigned index, unsigned id) {
    if (port > 1 || device != RETRO_DEVICE_JOYPAD)
        return 0;
    return id == RETRO_DEVICE_ID_JOYPAD_MASK ? buttons[port] : (buttons[port] >> id) & 1;
}

int main(int argc, char **argv) {
    if (argc != 3)
        return 2;
    struct retro_game_info info = {.path = argv[1]};
    retro_set_environment(env);
    retro_set_input_poll(poll);
    retro_set_input_state(input_cb);
    retro_set_video_refresh(video);
    retro_set_audio_sample(audio);
    retro_set_audio_sample_batch(sound);
    retro_init();
    if (!retro_load_game(&info))
        return 4;
    unsigned next, port, mask;
    int event = scanf("%u %u %x", &next, &port, &mask);
    for (frame = 0; frame < atoi(argv[2]); frame++) {
        while (event == 3 && next == frame) {
            if (port > 1)
                return 5;
            buttons[port] = mask;
            event = scanf("%u %u %x", &next, &port, &mask);
        }
        retro_run();
    }
    if (event == 3)
        return 6;
    printf("C %x %u %u\n", checksum, frame, 0);
    for (unsigned chip = 0; chip < 3; chip++)
        printf("B %x %llu 0\n", chip, bus[chip]);
    retro_unload_game();
    retro_deinit();
    fprintf(stderr, "%u frames, %llu instructions, ROM bytes read %llu + %llu + %llu\n", frame,
            executed, bus[0], bus[1], bus[2]);
    for (unsigned pc = 0; pc < 0x13000; pc++)
        if (hits[pc])
            printf("P %x %u %u\n", pc, hits[pc], first[pc]);
    for (unsigned i = 0; i < 3; i++)
        for (unsigned p = 0; p < 0x100000; p++)
            if (reads[i][p] && (p < 0x13000 || p >= 0xe0000))
                printf("R %x %u %u\n", p, reads[i][p], i);
}
