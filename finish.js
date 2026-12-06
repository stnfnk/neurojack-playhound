// Pure finish-card math. The panel wires this to playhound and the radio.

// Heart samples stay for ten minutes so a play at the edge of the five-minute
// playhead window still has the baseline before it. The radio keeps ten minutes.
export const KEEP_SECONDS = 600
export const RECENT_SECONDS = 300
export const CARD_CAP = 100

export function trimArchive(cards, bin, cap) {
  const limit = Number.isFinite(Number(cap)) ? Number(cap) : CARD_CAP
  const nextCards = (cards || []).filter(item => item)
  const nextBin = (bin || []).filter(entry => entry && entry.card)
  while (nextCards.length + nextBin.length > limit) {
    if (nextBin.length) {
      let oldest = 0
      for (let i = 1; i < nextBin.length; i++) {
        if (archiveAge(nextBin[i], true) < archiveAge(nextBin[oldest], true)) oldest = i
      }
      nextBin.splice(oldest, 1)
    } else {
      let oldest = 0
      for (let i = 1; i < nextCards.length; i++) {
        if (archiveAge(nextCards[i], false) < archiveAge(nextCards[oldest], false)) oldest = i
      }
      nextCards.splice(oldest, 1)
    }
  }
  return { cards: nextCards, bin: nextBin }
}

export function currentNames(card) {
  if (!card || typeof card !== "object") return card
  if (card.defaultComment == null && card.scoreLine != null) card.defaultComment = card.scoreLine
  if (card.defaultComment == null && card.phrase != null) card.defaultComment = card.phrase
  if (card.scoreLine != null) delete card.scoreLine
  if (card.phrase != null) delete card.phrase
  if (card.customComment == null && card.comment != null && card.comment !== "") card.customComment = card.comment
  if (card.comment != null) delete card.comment
  if (card.customComment === "" || card.customComment === card.defaultComment) card.customComment = null
  if (card.bandPeaks == null && card.levels != null) card.bandPeaks = card.levels
  if (card.levels != null) delete card.levels
  const shot = card.snapshot
  if (shot && typeof shot === "object") {
    if (shot.keypress == null && shot.live != null) shot.keypress = shot.live
    if (shot.live != null) delete shot.live
  }
  return card
}

export function repairFilled(card) {
  if (!card) return false
  if (card.bandPeaks || card.levels || card.bands || card.clench != null) return true
  return card.heart != null || card.movement != null || card.focus != null || card.relax != null || card.contact != null
}

function archiveAge(item, trashed) {
  const card = trashed ? item && item.card : item
  const stamp = trashed ? Number(item && item.trashedAt) : Number(card && card.savedAt)
  if (Number.isFinite(stamp)) return stamp
  const saved = Number(card && card.savedAt)
  return Number.isFinite(saved) ? saved : 0
}
export const WINDOW_SECONDS = 20
export const LIVE_LOOKBACK = WINDOW_SECONDS / 2
export const MIN_PLAY_SPAN = 0.5
export const SEEK_SLACK = 0.45
export const HEART_FULL_RISE = 20
export const GYRO_FULL_STD = 80
export const BAND_FULL = 0.12
export const BURST_GAP = 0.08
export const CONTACT_ON = 0.5

const BANDS = ["Delta", "Theta", "Alpha", "Beta", "Gamma"]

export function emptyLog() {
  return { passes: [], open: null }
}

export function median(values) {
  const nums = []
  for (const value of values || []) {
    const number = Number(value)
    if (Number.isFinite(number)) nums.push(number)
  }
  if (!nums.length) return null
  nums.sort((a, b) => a - b)
  const mid = Math.floor(nums.length / 2)
  if (nums.length % 2) return nums[mid]
  return (nums[mid - 1] + nums[mid]) / 2
}

export function phraseFor(score) {
  if (score == null) return null
  if (score >= 10) return "Oh my fucking god!"
  if (score >= 9) return "That was really great."
  if (score >= 7) return "That felt good."
  if (score >= 5) return "I feel better now."
  if (score >= 3) return "Like pizza."
  return "What the fuck?"
}

export function noteHeart(samples, unix, bpm, source) {
  if (!Number.isFinite(unix) || !Number.isFinite(bpm)) return samples || []
  const next = (samples || []).concat([{ unix, bpm, source: source == null ? "" : String(source) }])
  const cut = unix - KEEP_SECONDS
  let start = 0
  while (start < next.length && next[start].unix < cut) start++
  return start ? next.slice(start) : next
}

export function heartForSource(samples, source) {
  const name = source == null ? "" : String(source)
  const next = []
  for (const sample of samples || []) {
    if (!sample || String(sample.source || "") !== name) continue
    next.push(sample)
  }
  return next
}

export function notePlayback(log, sample) {
  const now = Number(sample && sample.unix)
  const passes = fresh(log && log.passes, now)
  let open = log && log.open && passes.indexOf(log.open) >= 0 ? log.open : null
  if (!sample || !sample.playing || !Number.isFinite(sample.media) || !Number.isFinite(now)) {
    return { passes, open: null }
  }
  if (!open || !sameFile(open, sample)) {
    open = begin(sample)
    passes.push(open)
    return { passes, open }
  }
  const last = open.samples[open.samples.length - 1]
  const wall = now - last.unix
  if (!(wall > 0)) return { passes, open }
  const rate = Number(sample.rate)
  const speed = Number.isFinite(rate) && rate > 0 ? rate : 1
  const expected = wall * speed
  const actual = sample.media - last.media
  if (Math.abs(actual - expected) > SEEK_SLACK) {
    open = begin(sample)
    passes.push(open)
    return { passes, open }
  }
  open.samples.push({ media: sample.media, unix: now })
  if (sample.id) open.id = sample.id
  if (sample.title) open.title = sample.title
  if (sample.path) open.path = sample.path
  if (sample.fileTitle) open.fileTitle = sample.fileTitle
  return { passes, open }
}

// The marked frame is the live playhead, a little ahead of the last sample.
// Fold that frame into the current pass when it still belongs to the same play.
export function noteMark(log, videoTime, unix) {
  const passes = fresh(log && log.passes, unix)
  let open = log && log.open && passes.indexOf(log.open) >= 0 ? log.open : null
  const pass = open || newest(passes)
  if (!pass || !Number.isFinite(videoTime) || !Number.isFinite(unix)) return { passes, open }
  const last = pass.samples[pass.samples.length - 1]
  if (!last || !Number.isFinite(last.media) || !Number.isFinite(last.unix) || unix < last.unix) {
    return { passes, open }
  }
  const wall = unix - last.unix
  const ahead = videoTime - last.media
  const expected = wall * pace(pass)
  const onFrame = ahead >= -SEEK_SLACK && ahead <= 1
  const onPace = Math.abs(ahead - expected) <= SEEK_SLACK
  if (!onFrame && !onPace) return { passes, open }
  if (Math.abs(videoTime - last.media) > 1e-3) pass.samples.push({ media: videoTime, unix })
  return { passes, open: pass }
}

// A mark with no scrub is still inside the newest play. An earlier loop or a
// scrub leaves the chosen play behind that newest pass.
export function markedLive(passes, pickedUnix) {
  if (!Number.isFinite(pickedUnix)) return false
  let latestEnd = -Infinity
  let ownerEnd = -Infinity
  let found = false
  for (const pass of passes || []) {
    const samples = pass && pass.samples
    if (!samples || !samples.length) continue
    let lo = Infinity
    let hi = -Infinity
    for (const sample of samples) {
      if (!Number.isFinite(sample.unix)) continue
      if (sample.unix < lo) lo = sample.unix
      if (sample.unix > hi) hi = sample.unix
    }
    if (!(hi >= lo)) continue
    if (hi > latestEnd) latestEnd = hi
    if (pickedUnix >= lo - 1e-3 && pickedUnix <= hi + 1e-3) {
      found = true
      if (hi > ownerEnd) ownerEnd = hi
    }
  }
  return found && ownerEnd >= latestEnd - 1e-3
}

export function pickPlay(passes, videoTime, file, now) {
  if (!Number.isFinite(videoTime)) return null
  let best = null
  for (const pass of passes || []) {
    if (!sameFile(pass, file) || !isPlay(pass, videoTime)) continue
    const unix = unixAt(pass, videoTime)
    if (!Number.isFinite(unix)) continue
    if (Number.isFinite(now) && now - unix > RECENT_SECONDS) continue
    if (!best || unix < best.unix) best = { pass, unix }
  }
  if (!best) return null
  return {
    unix: best.unix,
    id: best.pass.id || null,
    title: best.pass.title || best.pass.fileTitle || "",
    path: best.pass.path || null,
  }
}

export function scoreWindow({ at, heart, event, baseline, lookback }) {
  const result = {
    score: null,
    defaultComment: null,
    heart: null,
    rise: null,
    movement: null,
    clench: null,
    bands: null,
    bandPeaks: null,
    focus: null,
    relax: null,
    contact: null,
    contactOn: null,
  }
  if (!Number.isFinite(at)) return result
  const half = WINDOW_SECONDS / 2
  const shift = Number(lookback)
  const center = Number.isFinite(shift) && shift > 0 ? at - shift : at
  const windowLo = center - half
  const windowHi = center + half
  const baseLo = center - WINDOW_SECONDS - half
  const baseHi = center - half
  const baseAt = center - WINDOW_SECONDS
  const heartNow = peakHeart(heart, windowLo, windowHi)
  const heartBase = nearestHeart(heart, baseAt, baseLo, baseHi)
  if (heartNow != null) result.heart = roundTo(heartNow, 1)
  if (heartNow != null && heartBase != null) result.rise = roundTo(heartNow - heartBase, 1)

  const eventBands = replyOf(event, "bands")
  const baseBands = replyOf(baseline, "bands")
  const eventIdx = indexes(eventBands && eventBands.t, windowLo, windowHi, false)
  const deltas = {}
  let anyDelta = false
  for (const name of BANDS) {
    const peak = peakColumn(eventBands, name, eventIdx)
    const base = nearestColumn(baseBands, name, baseAt, baseLo, baseHi)
    if (peak == null || base == null) continue
    deltas[name] = roundTo(peak - base, 3)
    anyDelta = true
  }
  if (anyDelta) result.bands = deltas
  const bandPeaks = {}
  let anyPeak = false
  for (const name of BANDS) {
    const peak = peakColumn(eventBands, name, eventIdx)
    if (peak == null) continue
    bandPeaks[name] = roundTo(Math.max(0, Math.min(1, peak)), 3)
    anyPeak = true
  }
  if (anyPeak) result.bandPeaks = bandPeaks

  const focusAt = peakSeries(replyOf(event, "focus"), "focus", windowLo, windowHi)
  if (focusAt != null) result.focus = roundTo(Math.max(0, Math.min(1, focusAt)), 2)
  const relaxAt = peakSeries(replyOf(event, "relax"), "relax", windowLo, windowHi)
  if (relaxAt != null) result.relax = roundTo(Math.max(0, Math.min(1, relaxAt)), 2)

  const high = highSeries(eventBands, eventIdx)
  if (high) result.clench = burst(high)

  const moveReply = replyOf(event, "movement")
  const moveIdx = indexes(moveReply && moveReply.t, windowLo, windowHi, false)
  const moveValues = presentValues(moveReply && moveReply.movement, moveIdx)
  if (moveValues.length) {
    const hard = peakNumber(moveValues)
    result.movement = hard == null ? 0 : roundTo(Math.max(0, Math.min(1, hard)), 2)
    result.moveShape = motionShape(moveValues, 1)
  } else {
    const gyro = replyOf(event, "gyro")
    const gyroIdx = indexes(gyro && gyro.t, windowLo, windowHi, false)
    const motion = magnitudes(gyro, gyroIdx)
    if (motion.length) {
      const hard = peakNumber(motion)
      result.movement = hard == null ? 0 : roundTo(Math.max(0, Math.min(1, hard / GYRO_FULL_STD)), 2)
      result.moveShape = motionShape(motion, GYRO_FULL_STD)
    }
  }

  const contactReply = replyOf(event, "contact")
  const contactAt = lowSeries(contactReply, "contact", windowLo, windowHi)
  if (contactAt != null) {
    result.contact = roundTo(contactAt, 2)
    result.contactOn = contactAt >= CONTACT_ON
  }

  const measured = heartNow != null || anyDelta || result.clench != null || result.movement != null || result.focus != null || result.relax != null
  if (!measured) return result
  return blendScore(result)
}

// Ordinary signal, including a flat synthetic board, sits at 4.
// A small wander around the midline moves that between 3 and 5.
// Focus, relaxation, and movement can each carry the score to 10 on their own.
// A low reading only pulls the score when nothing else rose, and only down to 3.
const ORDINARY_SCORE = 4
const FULL_LIFT = 6

export function blendScore(result) {
  const focusLift = levelLift(result.focus)
  const relaxLift = levelLift(result.relax)
  const moveLift = movementLift(result.movement)
  const pulseLift = result.rise != null && result.rise > 0 ? Math.min(FULL_LIFT, result.rise / HEART_FULL_RISE * FULL_LIFT) : 0
  const highLift = bandLift(result.bands)
  const clenchLift = result.clench ? 3 : 0
  const pieces = []
  if (focusLift != null && focusLift > 0) pieces.push({ key: "focus", lift: focusLift })
  if (relaxLift != null && relaxLift > 0) pieces.push({ key: "relax", lift: relaxLift })
  if (moveLift > 0) pieces.push({ key: "movement", lift: moveLift })
  if (pulseLift > 0) pieces.push({ key: "pulse", lift: pulseLift })
  if (highLift > 0) pieces.push({ key: "bands", lift: highLift })
  if (clenchLift > 0) pieces.push({ key: "clench", lift: clenchLift })
  let offset = 0
  if (pieces.length) {
    for (const piece of pieces) offset += piece.lift
  } else {
    const dips = []
    if (focusLift != null && focusLift < 0) dips.push(focusLift)
    if (relaxLift != null && relaxLift < 0) dips.push(relaxLift)
    if (dips.length) {
      let sum = 0
      for (const dip of dips) sum += dip
      offset = sum / dips.length
    }
  }
  let raw = ORDINARY_SCORE + offset
  if (raw > 10) raw = 10
  if (raw < 3) raw = 3
  result.score = Math.round(raw)
  result.defaultComment = phraseFor(result.score)
  result.reasons = reasonLines(pieces, result)
  return result
}

function levelLift(level) {
  if (level == null || level === "") return null
  const number = Number(level)
  if (!Number.isFinite(number)) return null
  if (number >= 0.5) return (number - 0.5) / 0.5 * FULL_LIFT
  const dip = (0.5 - number) / 0.1
  return -Math.min(1, dip)
}

function movementLift(movement) {
  const number = Number(movement)
  if (!Number.isFinite(number) || number < 0.2) return 0
  return Math.min(FULL_LIFT, (number - 0.2) / 0.8 * FULL_LIFT)
}

// One short spike is a jerk. Repeated spikes, or motion through much of the window, is rhythmic.
function motionShape(values, scale) {
  const divisor = scale || 1
  let runs = 0
  let hot = 0
  let open = false
  let count = 0
  for (const value of values || []) {
    const number = Number(value)
    if (!Number.isFinite(number)) continue
    count++
    if (number / divisor >= 0.2) {
      hot++
      if (!open) {
        runs++
        open = true
      }
    } else {
      open = false
    }
  }
  if (!count || hot === 0) return null
  if (runs >= 2 || hot * 4 >= count) return "rhythmic"
  return "sudden"
}

function bandLift(bands) {
  if (!bands) return 0
  const rises = []
  if (bands.Beta != null) rises.push(Math.max(0, Number(bands.Beta) || 0))
  if (bands.Gamma != null) rises.push(Math.max(0, Number(bands.Gamma) || 0))
  if (!rises.length) return 0
  let sum = 0
  for (const rise of rises) sum += rise
  const mean = sum / rises.length
  if (mean <= 0) return 0
  return Math.min(4, mean / BAND_FULL * 4)
}

function reasonLines(pieces, result) {
  const lines = []
  if (result.score > ORDINARY_SCORE) {
    const ranked = pieces.filter(piece => piece.lift >= 0.5).sort((a, b) => b.lift - a.lift)
    for (const piece of ranked) {
      if (lines.length >= 2) break
      const text = reasonText(piece, result)
      if (text) lines.push({ text, tone: "up" })
    }
  }
  if (result.score < ORDINARY_SCORE && lines.length < 2) {
    const dips = []
    if (result.focus != null && result.focus < 0.5) dips.push({ key: "focus", lift: Math.abs(levelLift(result.focus)) })
    if (result.relax != null && result.relax < 0.5) dips.push({ key: "relax", lift: Math.abs(levelLift(result.relax)) })
    dips.sort((a, b) => b.lift - a.lift)
    for (const dip of dips) {
      if (lines.length >= 2) break
      lines.push({ text: dip.key === "focus" ? "Low focus" : "Low relaxation", tone: "down" })
    }
  }
  return lines
}

function reasonText(piece, result) {
  if (piece.key === "focus") return result.focus >= 0.75 ? "Strong focus" : "Steady focus"
  if (piece.key === "relax") return result.relax >= 0.75 ? "Strong relaxation" : "Steady relaxation"
  if (piece.key === "movement") return result.moveShape === "rhythmic" ? "Rhythmic movement" : "Sudden movement"
  if (piece.key === "pulse") return "Pulse up " + Math.round(result.rise)
  if (piece.key === "clench") return "Clench"
  if (piece.key === "bands") return "High beta/gamma"
  return ""
}

function fresh(passes, now) {
  if (!Number.isFinite(now)) return (passes || []).slice()
  const cut = now - RECENT_SECONDS
  const kept = []
  for (const pass of passes || []) {
    const samples = pass.samples
    if (!samples || !samples.length) continue
    const last = samples[samples.length - 1]
    if (!last || !(last.unix >= cut)) continue
    let start = 0
    while (start + 1 < samples.length && samples[start + 1].unix < cut) start++
    if (start > 0) samples.splice(0, start)
    kept.push(pass)
  }
  return kept
}

function newest(passes) {
  let best = null
  let bestUnix = -Infinity
  for (const pass of passes || []) {
    const samples = pass.samples
    if (!samples || !samples.length) continue
    const unix = samples[samples.length - 1].unix
    if (unix >= bestUnix) {
      best = pass
      bestUnix = unix
    }
  }
  return best
}

function pace(pass) {
  const samples = pass.samples || []
  if (samples.length < 2) return 1
  const a = samples[samples.length - 2]
  const b = samples[samples.length - 1]
  const wall = b.unix - a.unix
  if (!(wall > 0) || !Number.isFinite(a.media) || !Number.isFinite(b.media)) return 1
  const speed = (b.media - a.media) / wall
  return speed > 0 ? speed : 1
}

function begin(sample) {
  return {
    id: sample.id || null,
    title: sample.title || "",
    path: sample.path || null,
    fileTitle: sample.fileTitle || "",
    samples: [{ media: sample.media, unix: sample.unix }],
  }
}

function sameFile(pass, file) {
  if (!file) return true
  if (file.id && pass.id) return pass.id === file.id
  if (file.fileTitle && pass.fileTitle) return pass.fileTitle === file.fileTitle
  return !file.id && !file.fileTitle
}

function isPlay(pass, videoTime) {
  return span(pass) >= MIN_PLAY_SPAN && crosses(pass, videoTime)
}

function span(pass) {
  let lo = Infinity
  let hi = -Infinity
  for (const sample of pass.samples || []) {
    if (!Number.isFinite(sample.media)) continue
    if (sample.media < lo) lo = sample.media
    if (sample.media > hi) hi = sample.media
  }
  if (hi < lo) return 0
  return hi - lo
}

function crosses(pass, videoTime) {
  const samples = pass.samples || []
  for (let i = 1; i < samples.length; i++) {
    const left = samples[i - 1].media
    const right = samples[i].media
    if (!Number.isFinite(left) || !Number.isFinite(right) || left === right) continue
    const lo = Math.min(left, right)
    const hi = Math.max(left, right)
    if (lo <= videoTime && videoTime <= hi) return true
  }
  return false
}

function unixAt(pass, videoTime) {
  const samples = pass.samples || []
  for (let i = 1; i < samples.length; i++) {
    const left = samples[i - 1]
    const right = samples[i]
    if (!Number.isFinite(left.media) || !Number.isFinite(right.media) || left.media === right.media) continue
    const lo = Math.min(left.media, right.media)
    const hi = Math.max(left.media, right.media)
    if (lo <= videoTime && videoTime <= hi) {
      const share = (videoTime - left.media) / (right.media - left.media)
      return left.unix + (right.unix - left.unix) * share
    }
  }
  return null
}

function replyOf(side, key) {
  if (!side || !side[key]) return null
  return side[key]
}

function indexes(times, lo, hi, endOpen) {
  const out = []
  if (!times) return out
  for (let i = 0; i < times.length; i++) {
    const time = Number(times[i])
    if (!Number.isFinite(time)) continue
    if (time >= lo && (endOpen ? time < hi : time <= hi)) out.push(i)
  }
  return out
}

function peakSeries(reply, key, lo, hi) {
  return rangeSeries(reply, key, lo, hi, true)
}

function lowSeries(reply, key, lo, hi) {
  return rangeSeries(reply, key, lo, hi, false)
}

function rangeSeries(reply, key, lo, hi, high) {
  if (!reply || !reply.t || !reply[key]) return null
  let best = null
  const count = Math.min(reply.t.length, reply[key].length)
  for (let i = 0; i < count; i++) {
    const time = Number(reply.t[i])
    const value = Number(reply[key][i])
    if (!Number.isFinite(time) || !Number.isFinite(value)) continue
    if (time < lo || time > hi) continue
    if (best == null || (high ? value > best : value < best)) best = value
  }
  return best
}

function peakHeart(samples, lo, hi) {
  let peak = null
  for (const sample of samples || []) {
    if (!sample || !Number.isFinite(sample.unix) || !Number.isFinite(sample.bpm)) continue
    if (sample.unix < lo || sample.unix > hi) continue
    if (peak == null || sample.bpm > peak) peak = sample.bpm
  }
  return peak
}

function nearestHeart(samples, at, lo, hi) {
  let best = null
  let bestDist = Infinity
  for (const sample of samples || []) {
    if (!sample || !Number.isFinite(sample.unix) || !Number.isFinite(sample.bpm)) continue
    if (sample.unix < lo || sample.unix > hi) continue
    const dist = Math.abs(sample.unix - at)
    if (dist < bestDist) {
      bestDist = dist
      best = sample.bpm
    }
  }
  return best
}

function nearestColumn(reply, name, at, lo, hi) {
  const times = reply && reply.t
  const bands = reply && Array.isArray(reply.bands) ? reply.bands : []
  const band = bands.find(item => item && item.name === name)
  if (!times || !band || !Array.isArray(band.power)) return null
  let best = null
  let bestDist = Infinity
  const count = Math.min(times.length, band.power.length)
  for (let i = 0; i < count; i++) {
    const time = Number(times[i])
    const value = Number(band.power[i])
    if (!Number.isFinite(time) || !Number.isFinite(value)) continue
    if (time < lo || time > hi) continue
    const dist = Math.abs(time - at)
    if (dist < bestDist) {
      bestDist = dist
      best = value
    }
  }
  return best
}

function peakColumn(reply, name, idx) {
  return peakNumber(column(reply, name, idx))
}

function peakNumber(values) {
  let peak = null
  for (const value of values || []) {
    const number = Number(value)
    if (!Number.isFinite(number)) continue
    if (peak == null || number > peak) peak = number
  }
  return peak
}

function column(reply, name, idx) {
  const bands = reply && Array.isArray(reply.bands) ? reply.bands : []
  const band = bands.find(item => item && item.name === name)
  if (!band || !Array.isArray(band.power)) return []
  return columnValues(band.power, idx)
}

function presentValues(values, idx) {
  if (!values) return []
  const out = []
  for (const i of idx) {
    if (values[i] == null || values[i] === "") continue
    const number = Number(values[i])
    if (Number.isFinite(number)) out.push(number)
  }
  return out
}

function columnValues(values, idx) {
  if (!values) return []
  const out = []
  for (const i of idx) {
    const number = Number(values[i])
    if (Number.isFinite(number)) out.push(number)
  }
  return out
}

function highSeries(reply, idx) {
  const gamma = column(reply, "Gamma", idx)
  const beta = column(reply, "Beta", idx)
  if (!gamma.length && !beta.length) return null
  if (gamma.length && beta.length && gamma.length === beta.length) {
    return gamma.map((value, i) => value + beta[i])
  }
  return gamma.length ? gamma : beta
}

function burst(values) {
  if (!values || values.length < 4) return false
  const mid = median(values)
  if (mid == null) return false
  let hot = 0
  for (const value of values) {
    if (value >= mid + BURST_GAP) hot++
  }
  return hot > 0 && hot * 2 <= values.length
}

function magnitudes(reply, idx) {
  const channels = reply && Array.isArray(reply.gyro) ? reply.gyro : []
  if (!channels.length || !idx.length) return []
  const out = []
  for (const i of idx) {
    let sum = 0
    let any = false
    for (const channel of channels) {
      const std = channel && channel.std
      const value = std ? Number(std[i]) : NaN
      if (!Number.isFinite(value)) continue
      sum += value * value
      any = true
    }
    if (any) out.push(Math.sqrt(sum))
  }
  return out
}

function roundTo(number, places) {
  const scale = 10 ** places
  return Math.round(number * scale) / scale
}
