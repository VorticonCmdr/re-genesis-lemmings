# Lemmings Asset Explorer

**[Open the viewer on GitHub Pages](https://vorticoncmdr.github.io/re-genesis-lemmings/)**

Choose **Open ROM** or drop your own North American Sega Genesis cartridge image onto the page. The file stays in your browser. The repository and hosted viewer contain no cartridge image.

The viewer uses npm and Vite. It reads the original ROM into memory and decodes each collection in the browser. The WebAssembly binary contains emulator code only. There are no extracted images, maps or recordings.

## Run locally

Use Node.js 22.12 or newer. For automatic loading and cartridge tests, keep your own image in `game/Lemmings (NA).md`. Without it the app opens the file picker screen.

```sh
npm ci
npm run dev -- --port 5193
```

Open the Network URL printed by Vite. Anyone with access to that server can retrieve the original cartridge. Use a trusted LAN. When a ROM is present, `npm run build` includes it in `dist/assets`. Keep that local build private.

## GitHub Pages

Run `npm run build:pages` to build the public viewer. This build bypasses local cartridge discovery, checks the output and includes license notices. The [deployment workflow](.github/workflows/pages.yml) publishes only `dist/pages/` on pushes to `main`.

## License

The original viewer code and documentation use the [MIT License](LICENSE). Third-party software retains its own licenses, including the Z80 and Nuked OPN2 code in the audio player, Inter and IBM Plex Mono fonts and Lucide icons. See the [deployed notices](https://vorticoncmdr.github.io/re-genesis-lemmings/licenses.txt) and audio source links below. The MIT license excludes the game and its assets.

## Supported cartridge

The current decoder targets GM T-15063 -00, CRC32 F015C2AD, SHA-1 83aebf600069cf053282e813d3ab4910f586706e. Raw, 16-bit byte-swapped and SMD-interleaved images are supported with or without a 512-byte header. An .smc extension is accepted if the contents decode to this Genesis cartridge. SNES cartridges and other revisions have different layouts.

## Explore

- Search by name, collection, rating, track code or hex address. Press / or Cmd/Ctrl K to search. Starred items are stored locally per browser origin.
- Select a card and use left and right arrows to compare items. Esc closes the inspector. Use the zoom value to return to fit. The grid marks 8 × 8 cells. The download button saves the displayed frame as a transparent PNG at native resolution.
- Open Map contents on a level to follow an object or terrain piece back to its source. Use the track button to start its assigned music. The 202 records reference 158 map layouts, including five special pictures and two test levels. Test records have no ordinary soundtrack assignment.
- Sound entries show the bank and code used by the game. The two music banks contain 25 tracks plus five alias codes. The effects browser includes 23 PCM entries and 254 FM/PSG codes across both banks. Repeated sounds and related pitch variants are retained. The player runs the driver continuously for music and stops after sustained silence for effects.
- Demo inputs show the recorded button bytes in two streams for each of eight demonstrations. These show sample indexes. Select a ROM address to see raw data.
- The ROM browser accepts up to six hexadecimal digits. A tile view at the same offset interprets the bytes as packed Genesis 4-bit pixels in the selected palette.

## Findings and ROM audit

Go to [Findings](https://vorticoncmdr.github.io/re-genesis-lemmings/#findings) for 134 entries with research notes. Open **ROM audit** to view the byte ranges, inspect their contents or download an inventory as JSON. The browser builds the inventory from the selected cartridge. Offsets in the UI are hexadecimal with inclusive last addresses. The JSON uses decimal offsets with exclusive ends.

| Finding | Evidence |
| --- | --- |
| 35 definitions without placements | All 202 stage records lead to 158 layouts, which occupy the entire range from $0166A8 through $028CFF. No layout selects 26 terrain pieces or nine object definitions. Some share art with placed objects. The two test records are included in this check. |
| Crystal traps | Wire trap 07 has 25 frames. Electric trap 09 has eight. For the latter, the final pair of tile numbers exceeds its 18-tile stride. The preview substitutes 16 and 17 for 22 and 23. Two marker definitions also use a reconstructed shape taken from the other themes. Use the Mapping link to inspect each original definition. |
| Duplicated graphics | The seven frames at $09FD12 match the beginning of the flag at $0A0092. The 32 bytes at $034484 match the two-player tile at $006A64. The second Intro 01 mapping reproduces the same 12 frames. |
| Menu and HUD | Two 7 × 5 menu insets, password arrows, two walker entries beyond the ordinary 15-frame cycles, mirrored walker, cursor states, split-screen divider and the full panel tile bank. The two-player bar uses its own final 32 tiles. |
| Text layouts | 68 static layouts including messages, clear commands, credits, both password keyboards and the sound test. The sound test redraws its digits as you change the selectors. Other runtime substitutions are blank. The sound test uses the routine at $001552 and text at $001680. The bank and code selectors below the preview audition the primary sound tables, including the five music aliases. Access to this screen during gameplay is unconfirmed. |
| Music outside level assignments | Bank 1 tracks 22 and 25 have direct intro and credits requests. Track 23 has no level assignment and its other uses remain uncertain. |

### Audio search

[Instruments](https://vorticoncmdr.github.io/re-genesis-lemmings/#instruments) exposes 209 FM records. Choose **Distinct FM** to audition the 47 byte-distinct patches. Each record contains 28 operator values, a feedback and algorithm byte, and a final signed byte interpreted as transposition. The decoder checks register bit masks and track boundaries. The nine candidates without direct references have no $E0 plus address match across any identical copy. This search cannot exclude indirect playback.

Both sequencer banks have the same 41-entry secondary table. It contains 38 audible cues and three immediate stops. A separate scan counts 370 complete channel headers, skipping internal suffixes. Nine sit outside the primary and secondary tables. Three are mirrored between banks, giving six distinct unlisted commands. The programs at $0E04AD, $0E04B3 and $0E063C produce audio. The other three point to an immediate end command.

The audio worker redirects one pointer in its private emulator memory to play individual cues. For an isolated voice it builds a reference note from the first secondary cue with a common pitch, attenuation and length. It reloads the untouched cartridge before each audition. These notes are listening aids. They do not represent extra songs. PCM entries also show the sample payload and waveform.

### Program audit

The original 61,112-byte program region splits into 57,610 bytes of 68000 instructions and 3,502 bytes in 103 embedded records or tables. The latter include the 38-byte Z80 bootstrap. The [instruction decoder](src/m68k.js) follows vectors, branches, calls and known indirect dispatch tables. All 16,205 instruction boundaries and base mnemonics were checked against Capstone for the supplied image. The [stack analysis](src/paths.js) follows 15,671 instructions from the vectors, allowing all table selectors and conditional outcomes. This measures possible control flow. Some selectors cannot occur during ordinary play.

- **Indirect jumps** include 251 entries at 30 sites. Seven writes install interrupt handlers through $FFF9DA and $FFF9D6. The execution probes compare the destinations against the original instructions using controlled selector and register values.
- **Returns** include four manually stacked addresses at $0029FC, $003458, $010016 and $010614, two discarded returns and five interrupt exits. A return from $0040FE to $003494 connects 121 instructions for split-screen video transfers and controller input. The CPU probes cover those addresses in 42 simulated horizontal interrupts.
- **Outside the vector graph** lists the remaining 534 instructions in 24 ranges. Forced entry and controlled inputs exercise those ranges. The probes model hardware responses, simulate the callees of four external sound-test calls and directly enter a branch after a scroll clamp. The sound test uses known audio tables. The isolated request at $008B44 selects existing effect 5.
- **Expansion port** uses a fifth menu pointer beyond the normal choices 0–3. The receiver at $0013B8 accepts a $4D marker, a length and a level. The test sends an existing 804-byte stage as external input, then verifies that $005232 selects its descriptor at RAM $FF9200 and $00C692 selects its layout at $FF9230. This path supplies no additional on-cartridge map.

Open [ROM browser](https://vorticoncmdr.github.io/re-genesis-lemmings/#rom) and choose **Disassembly** for the reset entry. Select a target address to follow a reference. **ROM audit** offers a text listing with raw bytes and decoded operands for all 89,439 bytes in the two regions. The inventory includes ranges, asset IDs, program issues, channel event addresses, motion records and curve steps. The test suite verifies that each requested byte occurs exactly once in the listing.

| Location | Recovered content |
| --- | --- |
| $00249C, $0024B0, $002D92 | State lookup, eleven HUD labels, blank row and border art |
| $007838, $007E30 | Signed horizontal offsets for drowning and climbing over an edge |
| $008E5A–$009063 | Explosion, basher, miner, digger and brick masks plus 104 floater pose and motion pairs |
| $00EAEC | 42 balloon steps. The preview places one frame at the start of each step. The inspector lists the original duration and signed velocities |
| $00FA5E, $00FACE | Seven title backgrounds paired with their sprite layouts. Look for **Title zoom** and **Title overlay** |
| $010302–$01093D | Intro movement and timing tables interleaved with code. Six scripted previews show the pose order, including switches between strips. Delays and velocities are listed separately |

### Sound programs

The [sequencer decoder](src/sequence.js) follows all 370 channel headers and tracks channel mode, explicit or fixed note durations, two independent repeat counters and the single saved return address. The 28,327 bytes comprise 26,252 bytes of commands and notes at 15,572 offsets, six extra end markers, and 2,069 bytes of envelope records. The 180 volume and 36 pitch records give 38 patterns after normalizing loop pointers. The separate default mute in the Z80 program brings the viewer to 217 records and 39 distinct patterns. [Envelopes](https://vorticoncmdr.github.io/re-genesis-lemmings/#envelopes) displays the steps with a common reference tone for audition. Volume steps show attenuation and pitch steps show signed offsets. A relative volume change depends on the initial attenuation. Nine records start muted.

The sound driver contains two indirect jumps at Z80 $0473 and $0834. The native dispatch test runs all 80 FM and PSG command slots from $D8 through $FF. The decoder resolves 562 paths at 165 return commands. During primary playback, the native test recorded every predicted source and destination pair and no extra pairs. Seven commands have both a saved destination and a fallthrough path, depending on whether a call is pending. **ROM audit** links to all seven. Select a return in the disassembly to follow its possible destinations.

**Skipped music** in Findings has four channel reconstructions. Use the layers button on a row to compare the original mix, reconstructed mix and solo. These are editorial playback paths. Only private emulator memory changes. The solos for 11 and 18 also shorten the lead-in. The other 25 music entries retain their original playback.

| Track | Channel | Skipped range | Reconstruction |
| --- | --- | --- | --- |
| 09 | FM 2 | $0E2873 | Redirect the loop operand at $0E2871 to $0E286D so the return can execute |
| 11 | FM 4 | $0E3170–$0E31D4 | Redirect $0E316E to $0E316A to reach a 101-byte part |
| 12 | FM 1 | $0E3514–$0E3516 | Set $0E3513 to $ED so the following jump joins the melody |
| 18 | PSG 13 | $0EA4CC–$0EA4D4 | Redirect $0EA4CA to $0EA4C6 to reach two calls and a repeat |

The original driver read none of these 114 bytes in the stock traces. The four redirected mixes read every one. Across all 25 tracks and 254 sequenced effects the native sweep observed 15,154 distinct event starts. Every event start predicted for the primary channel paths was read. The sweep used 1,200 blocks of 4,096 samples per track, extended to 3,100 blocks for 13 and 15 to reach their final branches. Each effect ran for 38 blocks. Observed reads include 18 secondary entries, 35 distinct FM patches and 23 distinct curves. Findings flags 20 audible secondary entries without matching cue commands, nine distinct FM patches and three patterns without direct matches, plus three patches and ten patterns with references but no observed start read across any copy. Two more records are listed separately under **Release endings**. These are bounded observations of primary playback. Solo previews and the alternate mixes are excluded.

The $51 cue operands at $0EB003 and $0EB26F index past the 41-entry directory. The Z80 subtracts one from 81, doubles that index and reads $0E81C0 in the voice table. The word $0E11 points into the driver itself. A separate bus trace confirmed that read on both tracks. It does not identify a valid additional cue.

### Release endings

In [Envelopes](https://vorticoncmdr.github.io/re-genesis-lemmings/#envelopes), select **Release endings** and open the inspector. The timeline models an uninterrupted release. The audition plays just the opening on a reference note.

FM channels 3 and 4 assign release addresses with $FD at $0EBB21, $0EBC87, $0EC28C and $0EC476. Neither pair ever issues $FC to set a release time. The driver initializes the threshold to zero. At countdown zero it fetches the next command before the release comparison at Z80 $0474. The native test checks all 256 length bytes for each assignment and verifies that a nonzero threshold triggers the release. The stock sweep observed both pairs of assignments and no reads of either envelope.

When forced to continue, the FM reader at Z80 $05CA consumes $28 $85 $FF as attenuation 40 for one tick followed by 45 for 255 ticks. Here $FF supplies the count. It branches only at the start of an operation. The next two bytes are separate steps, and the second consumes a duration from an adjacent record.

| Track | ROM | Tick 257 | Tick 258 | Forced continuation |
| --- | --- | --- | --- | --- |
| 24 | $0EBB14 | $15 sets 21 | $BB adds 59. The next channel supplies $FA for 250 ticks | At tick 28,171 the jump at $0EBFC3 goes to $0EBFC1. A zero increment repeats every 256 ticks at attenuation 1 |
| 25 | $0EC812 | $13 sets 19 | $C8 adds 72. The next voice supplies $00 for 256 ticks | At tick 1,292 the jump at $0EC887 enters Z80 RAM $00FF. At tick 16,294 the jump at RAM $0333 repeats the mute at $0332 |

The four-byte **Default mute** at ROM $012ECE is $7F $FF $32 $03. FM and PSG initialization use this silent loop. The [browser model](src/release.js) and [original driver probe](test/releases.c) agree on the per-tick state digests. FNV-1a over the next pointer in little-endian order, attenuation and counter gives FC584F7D over 28,426 ticks and 21E78DC3 over 16,294 ticks. The forced reads cross into existing data. The authors’ intended endings remain unknown.

### Cold boot and gameplay

The ROM audit separates a data read from execution. On a cold boot, the game reads **both zero bytes and all 1,812 bytes of the 534 disconnected instructions** as checksum data. The startup call at $00044E tests a flag at RAM $FFFE0A. With the flag clear, $001DC6 obtains the inclusive ROM end from $0001A4. The loop at $001DE0 sums 524,032 big-endian words from $000200 through $0FFFFF. At $001D9C it compares the low 16 bits with $1DE4 in the header at $00018E. The loop ran once across nine visits to the reset entry in the demo trace. The flag remained set after the first check.

In isolated CPU runs, changing either zero individually to $01 in emulator memory raised the result to $1DE5 and set RAM $FFF9D0 to $FF. The unmodified run cleared the result flag. These tests establish that both bytes affect the check. They make no assumption about a downstream effect on play.

| Bank | Last record | Last byte used | Following bytes |
| --- | --- | --- | --- |
| 0 | Effect 127 | $0E4663 | FF fill from $0E4664 |
| 1 | Effect 127 | $0ED8D0 | Zero at $0ED8D1, FF fill from $0ED8D2 |
| 2 | Sample 14 | $0F7C79 | FF fill from $0F7C7A |
| 3 | Sample 23 | $0FEBDC | Zero at $0FEBDD, FF fill from $0FEBDE |

Bank 1 ends with $F2 $A5 $D0 at $0ED8CE. Both channel interpreters implement $F2 as an unconditional jump. This channel resumes at $0ED0A5. The final PCM record in bank 3 gives its start at $0FCE0D and length at $0FCE0A. The little-endian count $1DD0 covers exactly 7,632 bytes. The Z80 loop reads a sample at $00EA and decrements the count at $00F1, exiting at zero. The [boundary test](test/boundaries.c) saw both jump operands and the destination, and verified every byte of all 23 PCM payloads was read exactly once without reading beyond them. Both zeros fall outside those records. The four bank ends support alignment to even addresses. The original build process is unknown.

**Conditional proof of non-execution.** The second traversal in [paths.js](src/paths.js) reads control transfer opcodes directly. It begins with all 63 vector entries after the initial stack pointer, follows both outcomes of every conditional branch, includes all known dispatch entries, and assumes every call can return to its continuation. It also includes all four manually pushed return addresses. This overestimate still gives exactly the same 15,671 instruction addresses as the stack analysis. Of the 24 excluded ranges, 13 follow an RTS, eight follow an unconditional jump or branch, and three follow embedded data. No modeled edge from the reachable set leads into any of them, including their interiors. This rules out normal entry given the decoded boundaries, valid table indices, identified interrupt assignments and intact return addresses. The two traversals share those assumptions. There is no proof that every possible input and timing preserves them.

**From reset.** Five [Genesis Plus GX probes](test/gameplay.py) used the original ROM with no forced program counters or RAM edits. They recorded 11,626 distinct 68000 instruction addresses across 120,200 frames. The no-input run visited all eight demo pointer pairs. Four joypad runs reached solo gameplay, split-screen gameplay, the password screen and the fourth menu option. The split-screen run reached $003494 and $004100. No run executed any of the 534 instructions. Apart from the startup sum, no watched byte appeared in 68000 data reads, Z80 bank reads or cartridge-to-video DMA. The counters track emulator operations. They do not measure speculative bus prefetch or cover every level, button sequence or hardware state.

### Scope

The audit partitions all 1,048,576 bytes. Indexed spans include complete data structures, tables and demo slots. The 43 compressed tile streams stop at their physical boundaries, including 156 font tiles, 130 ribbon tiles and 150 balloon tiles. Fill ranges are checked byte by byte for $FF. The two single-byte bank tails are listed separately from the verified fill.

The listing provides structural coverage of the requested regions. Some routine and table names are inferred. Static control flow and finite playback traces cannot establish every runtime behavior, developer intent or whether a record could ever appear during play.

## Format notes

Offsets below refer to the normalized, big-endian image. See [the decoder](src/rom.js) for the corresponding routines.

| Source | Interpretation |
| --- | --- |
| 0x051C4, 0x051DC | Rating order, stage and track table pointers |
| 0x14000, 0x16220 | 48-byte level records with stats, skill counts, starting scroll, layout index and title |
| 0x166A8, 0x267AC | Terrain placements, steel rectangles and object lists |
| 0x29D7A onward | Composite object parts and animation descriptors |
| 0x40000, 0x82120 onward | Terrain dimensions and three column-ordered bitplanes. Flags control erasure, vertical flip and drawing behind existing pixels |
| 0x40644, 0x467D4, 0x78422 | Team sprite strips and masks |
| 0x4C964 | Traced-edge special map streams |
| 0x0FACE | Seven title sequence pointers and tile counts |
| 0x01F3C, 0x01F5C | Demo input pointer tables |
| 0x12B9C, 0xE0000 onward | Z80 program and four 32 KiB sound banks with little-endian pointers |

Names for untitled assets, grouping, object layering, frame timing, palette intensity and some tile arrangements are interpretations. The viewer presents still maps, independent layers and animation strips. It does not simulate game logic, the complete console video pipeline or the analog output stage. The ROM browser exposes every original byte for further study.

## Check or rebuild

`npm test` exercises normalization, the level and object tables, every exposed image frame and representative audio. `ALL_AUDIO=1 npm test` also checks the initial signal of 764 playable entries, the five music aliases and 15 expected silent entries. These tests check data structure and signal presence. They do not compare output to hardware capture.

To reproduce the more time-consuming native driver traces, run these from the project directory with a C compiler and Node.js. These compare the original and redirected mixes, exercise the Z80 dispatch and release handlers, then check primary playback against the decoder. Temporary files contain read flags and address pairs only. The cartridge is opened read-only.

```sh
cc -O3 -fno-builtin test/trace.c audio/ym3438.c -o /tmp/lemmings-trace
/tmp/lemmings-trace "game/Lemmings (NA).md"
cc -O3 -fno-builtin test/releases.c audio/ym3438.c -o /tmp/lemmings-releases
/tmp/lemmings-releases "game/Lemmings (NA).md"
cc -O3 -fno-builtin test/boundaries.c audio/ym3438.c -o /tmp/lemmings-boundaries
/tmp/lemmings-boundaries "game/Lemmings (NA).md"
cc -O3 -fno-builtin test/sweep.c audio/ym3438.c -o /tmp/lemmings-sweep
/tmp/lemmings-sweep "game/Lemmings (NA).md" 2>/tmp/lemmings-edges | node audio/verify-sweep.mjs "game/Lemmings (NA).md" /tmp/lemmings-edges
```

The independent [68000 probes](test/paths.py) use Python and machine68k 0.5.3. These are optional test dependencies.

```sh
python3 -m venv /tmp/lemmings-cpu
/tmp/lemmings-cpu/bin/python -m pip install machine68k==0.5.3
/tmp/lemmings-cpu/bin/python test/paths.py
```

For the optional from-reset test, use a clean checkout of [Genesis Plus GX](https://github.com/libretro/Genesis-Plus-GX/tree/51348f65738b0c75f4b8b4488fbc67645e3769af). The harness builds a temporary instrumented copy with Python, Make, a C compiler and zlib. Tested on macOS with Apple silicon. The emulator and its build products stay outside the viewer.

```sh
git clone https://github.com/libretro/Genesis-Plus-GX.git /tmp/lemmings-gx
git -C /tmp/lemmings-gx checkout --detach 51348f65738b0c75f4b8b4488fbc67645e3769af
python3 test/gameplay.py /tmp/lemmings-gx
```

The audio worker runs [the cartridge sound bus](audio/player.c) with the original Z80 program, a local PSG implementation and two vendored emulator components. The checked-in `src/player.wasm` can be rebuilt with Zig 0.14.1 using `sh audio/build.sh`.

- [chips Z80](https://github.com/floooh/chips) by Andre Weissflog, zlib license in [z80.h](audio/z80.h).
- [Nuked OPN2](https://github.com/nukeykt/Nuked-OPN2) by Alexey Khokholov, LGPL 2.1 or later. [Source](audio/ym3438.c), [header](audio/ym3438.h) and [license](audio/LICENSE) are included.

The decorative skyline is drawn by [scene.js](src/scene.js) using the ROM's decoded walking and floating frames. The logo is decoded from the title tilemap. Interface icons are Lucide. Inter and IBM Plex Mono are served locally by Fontsource.
