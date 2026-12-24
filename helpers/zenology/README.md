# ZENOLOGY helper

ZENOLOGY shows the presets of your Roland Cloud packs, but it exports only user banks. To get a pack into a user bank,
you write each preset by hand: select it, click WRITE, select a slot, click Write. This helper does those clicks for
you, one preset after the other, with your mouse pointer.

Then you export the user bank in ZENOLOGY (EXPORT, For Plug-in) and open the .bin file on the Sound files page of
MIDIMaster.

Status: tested on a practice window of our own only. It has not been used on ZENOLOGY itself yet. The first run is the
check: the helper writes 3 presets, then you look at them.

## What the helper does, and what it does not do

- It moves the pointer, clicks and turns the wheel in ZENOLOGY's window. It looks at pictures of that window to find
  the rows and the buttons.
- It does not open pack files (.exz, .sdz). It does not read ZENOLOGY's memory or files. It does not change ZENOLOGY.
- If ZENOLOGY does not write a preset, the helper stops and asks you. It does not try another way.
- The pictures stay in memory. The helper saves only its calibration, the job (next preset, next slot) and a log with
  preset and slot numbers, in the folder `data`.

## You need

- Windows 10 or later. Nothing is installed.
- ZENOLOGY Pro with your packs. (ZENOLOGY Lite cannot write or export.)

## Start

1. Start ZENOLOGY as usual. Its window must be completely on the screen.
2. In ZENOLOGY, click WRITE, then NEW. This makes a new user bank for the pack.
3. Click BROWSE. Select the pack in the BANK list. The list of presets must be at its top.
4. Double-click `zenology-helper.cmd`.
5. Click Calibrate. Do what the helper's window says. You write the first preset by hand, and the helper notes the places.
6. Click Start. Take your hand off the mouse. The helper writes 3 presets, then it stops.
7. Look at the 3 slots in ZENOLOGY. If they hold the right presets, click "Correct: go on".

In the calibration, "point at" means: hold the mouse still on the place for 2 s. Before a click, rest the pointer on
the place for 1 s.

## While the helper runs

- To stop it: press Esc, or move the mouse.
- Do no other work on the computer. The helper uses the real pointer, and ZENOLOGY must stay in front.
- Do not move ZENOLOGY's window and do not change its size. The helper's window must not cover the lists.
- To go on after a stop: show the list of presets at its top, then click Start. The helper goes on at Next preset and
  Next slot. Change the two numbers if they are not correct.
- If a slot is not free, the helper asks: Replace, Replace all used, Use next slot or Stop.
- When the user bank is full, the helper stops. Export the bank, make a new one (NEW), select it, then click Start.
  Roland's specifications give 2,048 tones or less for a bank.
- Preset numbers are row numbers of the list as ZENOLOGY shows it: 1 is the first row. Do not change the sort order,
  the search or the filters between runs.

## Another pack

1. Make a new user bank in ZENOLOGY, or use free slots of a bank.
2. Select the pack in the BANK list. The list of presets must be at its top.
3. Set Next preset to 1 and Next slot to the first free slot. Click Start.

A new calibration is necessary only if ZENOLOGY's window has another size.

## Export

1. In ZENOLOGY, click WRITE. Select the user bank.
2. Click EXPORT, then For Plug-in. Save the .bin file.
3. In MIDIMaster, open the .bin file on the Sound files page.

## Practice window

`practice.cmd` opens a window of our own with made-up presets, a WRITE button and a manager with slots. Use it to see
how the helper works before you use it on ZENOLOGY: calibrate on the practice window, then click Start. For ZENOLOGY,
calibrate again.

Options, after the name of the file: `presets=200`, `slots=64`, `question=1` (a question before each write), `stay`
(the manager stays open), `keep` (the lists keep their place), `glide`, `preselect=2`, `refuse=7`, `used=5`.

## If something does not work

| What you see | What to do |
| --- | --- |
| The helper does not see your clicks, or "WRITE did not open the Manager" | ZENOLOGY's host runs as administrator. Start the helper as administrator too. |
| "does not fit the calibration" | ZENOLOGY's window has another size than before. Set the old size, or click Calibrate. |
| "The helper cannot see rows there" | Point at the two corners again. Keep the title line and the scroll bar out. |
| "Free slots: not seen" | The helper cannot tell a used slot from a free one on this screen. Use a new bank and tick Replace used slots. |
| "shows other rows than before" | The list shows another bank or another filter. Show the pack again, then click Start. |
| The helper stops after every write | ZENOLOGY shows something after a write that the calibration does not know. Click Calibrate and do that click in the last step. |

Open log shows what the helper wrote: preset and slot numbers.

## What is known, and what the first run must show

Known from Roland's documents (ZENOLOGY Owner's Manual; Roland's specifications of ZENOLOGY Pro):

- WRITE opens the Tone/Drum Kit Manager. It has the user bank list at the left, a Write button, and the slot list.
- A click on the selected bank or on the selected slot starts a rename. The helper does not click a slot that shows as
  selected.
- A click on a selected bank in the browser's BANK list deselects it. The helper does not repeat a click from the
  calibration when its place looks different.
- NEW makes a user bank. EXPORT, For Plug-in saves a ZENOLOGY backup file. A bank takes 2,048 tones or less.

Not known yet. The calibration and the first 3 presets show it; where ZENOLOGY does otherwise, the helper stops or asks:

- What ZENOLOGY shows after a write: a question, the Manager still open, or the list of presets.
- Which slot the Manager shows as selected when it opens.
- Whether the browser keeps the pack and its place in the list after a write.
- What ZENOLOGY shows when it does not write a preset.
- How many rows one notch of the wheel moves, and whether the lists glide.
- How Windows draws ZENOLOGY's window on a screen with scaling above 100 %.

## Files

| File | Content |
| --- | --- |
| `zenology-helper.cmd`, `zenology-helper.ps1` | Start the helper. Windows compiles the files in `src` at each start. |
| `practice.cmd` | Opens the practice window. |
| `src/Core.cs` | Finds rows in a picture, follows a list, writes one preset after the other. |
| `src/Desk.cs` | Pointer, wheel and pictures of the one window, through Windows. |
| `src/Ui.cs` | The helper's window: calibration, job, Start, Stop. |
| `src/StandIn.cs` | The practice window. |
| `test/` | Tests against the practice window. No window opens, and the real pointer is not used. |
| `data/` | Your calibration, job and log. Not in the repository. |

## Tests

    node --test tests/zenology-helper.test.js
    node --test tests/zenology-helper-emu.test.js

The first is the quick set (about 1 minute). The second has the long runs: each habit of the practice window, a stop at
every click, a pack of 300, windows that Windows draws enlarged.
