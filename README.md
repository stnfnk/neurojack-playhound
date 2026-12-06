# NeuroJack playhound Plugin

Control playhound's intensity level with your mind. This plugin connects [playhound](https://github.com/whatmekota/playhound) with the [NeuroJack Radio](https://github.com/stnfnk/neurojack-radio) app to read live brainwaves, motion, and heart rate. Use your real-time Focus or Relaxation level to drive playhound's intensity knob.

This plugin does not detect an orgasm, and it does not fire an edge. This is a personal biofeedback toy, not a medical device.

## Requirements

- The playhound **desktop** app, 2.3.4 or newer (browser version cannot connect)
- [NeuroJack Radio](https://github.com/stnfnk/neurojack-radio)
- A Muse headband

## Install

In playhound, open **Settings → Plugins → Discover → Add from GitHub**, add this repository, and click **Install**. Switch it on. Set it up under **Settings → Plugins → NeuroJack**. Access its panel from the Plugins drawer on the right. To install by hand, download the latest release and drop it on the Plugins page.

It asks for six permissions:

- **Connect to apps and devices on your network**: NeuroJack Radio on this computer.
- **Read your heart rate, and supply it from another app or device**: headband pulse sensing is less reliable, so another heart source is preferred when playhound has one. NeuroJack provides a heart rate to playhound only when it is the last available source.
- **See what is playing, where, the picture, and your edges and intensity**: the marked frame, the card's picture, and the intensity knob.
- **Play, pause, seek and change the speed of videos**: open the video from a Finish Card and seek to about four seconds before the mark.
- **Read your library**: tell a file that is still in the library from one that is missing.
- **Call edges, change the intensity and know when you finish**: set the intensity, and store a Finish Card when you mark *I came*. This plugin does not fire an edge.

## Use

NeuroJack Radio must be running. Put on your headband and ensure good placement and skin contact, power it on, and connect to it in the Radio app. Readings start during warmup and baseline calculation. The panel shows the five brainwave band bars, heart rate, Focus, Relaxation, and Movement. Headband pulse sensing is less reliable, so another heart source is preferred when playhound has one. NeuroJack provides a heart rate to playhound only when it is the last available source.

When playhound already has a heart rate from a strap or another plugin, that source is the one shown. The heart graph follows the same readings as playhound's Device panel. A mark uses only that source's samples. NeuroJack does not write the other rate back to the radio.

The radio button shows NeuroJack Radio. The next click hides it to the tray. Pop out opens a smaller copy of the live meters. Drag its title bar to move it. The slider sets how transparent it is.

## Intensity Control

**Enable intensity control** lets Focus or Relaxation control the intensity level within a custom range, from 10% up to playhound's plugin cap. The intensity control switch is duplicated on the plugin panel and on the pop-out. Set the range under **Settings → Plugins → NeuroJack**. **Minimum intensity change per update** sets how far Focus or Relaxation must move before a new intensity is sent. A higher number means less frequent updates. Under **Metric and thresholds**, choose Focus or Relaxation and add gates. Optional gates pause the link until every gate is true. Manual changes to intensity automatically turn NeuroJack control off and leave the knob where it is. An edge pauses NeuroJack control and hands it back when the edge is finished.

While **Settings → Plugins** is open, moving either end of the range moves the other. A greater-than gate at 0 includes that 0, and a less-than gate at the top of its scale includes that top. The two ends of one bar stay a step apart.

## Finish Cards

playhound's *I came* mark stores a Finish Card for that video moment. The card keeps a novelty score calculated from recorded metrics, as well as a comment field, video thumbnail, timestamp, and the radio data from the time window around the mark. Finish cards are available to other plugins via API. The list and Trash Bin together hold 100 cards. The trash icon moves a card into Trash Bin for 30 days, and Restore puts it back. Empty trash deletes the contents of the bin.

The title link seeks to the timestamp about four seconds before the mark. If the file is gone, the title stays and the link is marked missing.

The card uses 20 seconds of Radio data before the mark to calculate peaks and scores if the mark is made during smooth play. If the video is scrubbed/searched before marking, then the card calculations use data from the earliest smooth play of the marked frame in the last five minutes. Radio data during any scrub used to find the frame, and any later loops, are left out. Playhead memory lasts five minutes. Heart samples and Radio's history last ten minutes.

Focus, relaxation, heart rate, the band peaks, and movement shown on the card are the peaks in that data window, not the sample at the mark. The band score uses the peak minus the level in the 20 seconds before the window. A flat high beta or gamma does not raise the number. One short movement spike counts as sudden while motion that repeats, or runs through much of the window, counts as rhythmic.

An ordinary score starts at 4.

- Focus or relaxation at or above half adds up to 6. At 0.75 or more the reason is "Strong focus" or "Strong relaxation". Between half and that, it is "Steady focus" or "Steady relaxation".
- Movement above 0.2 adds up to 6. The reason is "Sudden movement" or "Rhythmic movement".
- A pulse rise adds up to 6 across 20 bpm. The reason is "Pulse up N". A drop does not lower the score.
- A clench adds 3. The reason is "Clench".
- A real rise in beta or gamma adds up to 4. The reason is "High beta/gamma".
- These lifts add together and stop at 10. The line under the number shows at most two reasons. When nothing rose, focus or relaxation below half can lower the number as far as 3. The reasons then are "Low focus" and "Low relaxation". Stillness, a heart drop, contact, and a flat high band do not lower it. Missing data is left out.
- Scores of 1 and 2 can only be assigned after the fact through the API setScore.

## Achievements

24 Achievements are available to earn in Stats.

## Storage

The list and Trash Bin together hold 100 cards. The list is newest first. A new mark past that limit deletes the oldest card in the bin. When the bin is empty, it deletes the oldest card in the list. A playhound backup does not include these cards. Removing the plugin deletes them.

playhound's own *I came* list is a separate record. Undo, Clear stats, and restoring a backup leave these cards as they are.

## Privacy

NeuroJack talks only to Radio on this computer. Finish Cards, heart samples, and the radio frame stay in this plugin's storage. Nothing is uploaded.

## API

Other plugins can retrieve biometric data from finish cards, change a card comment or score, and turn NeuroJack intensity control on or off. A plugin that wants live focus, relaxation, movement, bands, or headband heart rate can read directly from the Radio app itself.

`neurojack` is on `globalThis` in the same playhound window while this plugin is on. It is removed when the plugin stops. Cards in Trash Bin are not in the list. The live frame is not on this object. Live readings are on [NeuroJack Radio](https://github.com/stnfnk/neurojack-radio) at `tcp://127.0.0.1:8766`.

`cards()` returns the list, newest first. Each entry is `{ id, title, libraryId, path, videoTime, unix, savedAt, score, defaultComment, customComment }`. Thumbnails and snapshots are left out. `defaultComment` is the automatic line for that score. `customComment` is a line someone wrote. It is empty until then, and the card shows `defaultComment` in its place.

`latest()` is the newest card. `card(id)` is one card. Both return the stored record without the thumbnail, or `null`. The record adds `note`, `heart`, `rise`, `movement`, `moveShape`, `clench`, `bands`, `bandPeaks`, `focus`, `relax`, `contact`, `contactOn`, `reasons`, `adjusted`, and `snapshot`. `bandPeaks` is each band's peak in the window. `bands` is that peak minus the baseline.

`snapshot.keypress` is the radio frame at the keypress, including on a scrubbed mark. `snapshot.history` is the window that was scored. `snapshot.heart` is the heart samples used for that window. `snapshot.lookback` is `10` on a live mark and absent when the window is centered on the marked frame. `snapshot.markedAt` is the click time.

`setCustomComment(id, text)` returns a promise. An empty string clears `customComment`, so the card shows `defaultComment` again. Success is `{ ok: true, card }` with the summary above. Failure is `{ ok: false, error }`.

`setScore(id, score)` rounds to a whole number from 1 to 10 and returns the same promise shape. It updates `defaultComment` to the line for the new rating. `customComment` is left as it is. The card is marked adjusted, so a later repair does not replace that score.

`controlIsOn()` is true when Enable intensity control is on. `setControl(on)` turns that switch on or off. `on` is `true` or `false`, so handing the knob back is `setControl(true)`. It does not set a level. It returns `{ ok: true, on }` or `{ ok: false, error }`. A hand on the intensity knob, or another plugin setting that knob, turns this control off until the switch is turned on or until `setControl(true)`.

Two events ask for the same changes. Dispatch them on `window`.

- `neurojack-set-custom-comment` with `detail` `{ id, customComment }`
- `neurojack-set-score` with `detail` `{ id, score }`

This plugin listens for those events. A change made through the methods does not send one.

## Development

Vibe coded with Cursor/Grok Build (2026)

Developed and tested with a Muse S (Gen 1) headband.

## License

MIT
