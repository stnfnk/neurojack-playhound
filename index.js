// NeuroJack panel. The helper owns Bluetooth. This module only subscribes.
const HOST = "127.0.0.1"
const PORT = 8766
const CARD_KEY = "cards"
const BIN_KEY = "trash"
const TRASH_MS = 30 * 24 * 60 * 60 * 1000
const CAME_ICON = '<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M16 24v-2a3.3 3.3 0 0 0 3-3h2a5.267 5.267 0 0 1-5 5"/><path fill="currentColor" d="M16 28a9.01 9.01 0 0 1-9-9a10 10 0 0 1 1.494-4.955l6.659-10.608a1.04 1.04 0 0 1 1.694 0l6.63 10.556A10.06 10.06 0 0 1 25 19a9.01 9.01 0 0 1-9 9m0-22.152l-5.782 9.208A8 8 0 0 0 9 19a7 7 0 0 0 14 0a8.06 8.06 0 0 0-1.248-3.995Z"/></svg>'
const PANEL_ICON = '<svg viewBox="0 0 16 16"><path fill="currentColor" d="M.8 7.5.8 6.2 1.8 4.8 2.8 3.8 4.2 3.2 5.5 2.8 6.8 2.5 8.2 2.2 9.5 2.5 10.8 2.8 12.2 3.5 13.5 4.2 14.5 5.5 14.8 6.8 15.2 8.2 15.2 9.5 14.8 10.8 13.5 11.5 12.5 12.5 11.2 12.8 10.5 13.8 9.5 12.8 8.2 11.8 6.8 10.8 5.5 11.2 4.2 10.8 2.8 10.2 1.5 9.8.8 8.5Z"/></svg>'
const RADIO_ICON = '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="25" r="2" fill="currentColor"/><path fill="currentColor" d="m10.47 19.233 1.414 1.413a5.97 5.97 0 0 1 8.223-.009l1.413-1.413a7.963 7.963 0 0 0-11.05.01Z"/><path fill="currentColor" d="m6.229 14.993 1.414 1.413a11.955 11.955 0 0 1 16.704-.01l1.413-1.413a13.95 13.95 0 0 0-19.531.01"/><path fill="currentColor" d="M30 10.741a19.94 19.94 0 0 0-28 0v.023l1.404 1.404a17.934 17.934 0 0 1 25.181-.01L30 10.743Z"/></svg>'
const POP_ICON = '<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M26 28H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h10v2H6v20h20V16h2v10a2 2 0 0 1-2 2"/><path fill="currentColor" d="M20 2v2h6.586L18 12.586 19.414 14 28 5.414V12h2V2Z"/></svg>'
const FLOAT_KEY = "float"
const FLOAT_W = 280
const FLOAT_SCALE = 0.8
const FLOAT_ALPHA = 0.52
const LINK_KEY = "intensityOn"
export default async function activate(ctx) {
  const finishUrl = ctx.asset("finish.js")
  if (!finishUrl) throw new Error("NeuroJack is missing finish.js")
  const finish = await import(finishUrl)

  const decoder = new TextDecoder()
  let frame = {
    state: "disconnected",
    reason: "Radio is not running",
    contact: 0,
    focus: null,
    relax: null,
    heart_rate: null,
    hr_rise: null,
    settling: false,
  }
  let buffer = ""
  let link = null
  let connecting = false
  let provider = null
  let lastPush = 0
  let intensityTarget = null
  let intensitySent = null
  let intensitySeen = null
  let sentPercent = null
  let intensityPaused = false
  let intensityArmed = false
  let skipRestore = false
  let drivingKnob = false
  let edgeHold = false
  let edgeParked = false
  let edgeSawRebuild = false
  let earned = {}
  const focusHold = { since: 0, reported: -1 }
  const relaxHold = { since: 0, reported: -1 }
  let panicked = false
  let root = null
  const liveRoots = new Set()
  let floatEl = null
  let titlePop = null
  let floatPlace = { x: 72, y: 64, open: false, alpha: FLOAT_ALPHA }
  let stopped = false
  let playLog = finish.emptyLog()
  let heartSamples = []
  let lastHeartAt = 0
  const pulseTrace = []
  let pulseTraceAt = 0
  let pulseSmooth = null
  let watchedTitle
  let library = []
  let libraryFresh = false
  let libraryTask = null
  let cards = []
  let bin = []
  let trashOpen = false
  let lastBinSweep = 0
  let shownId = null
  const repairing = new Set()
  let repairAfter = 0
  let finishRev = 0
  let paintedRev = -1
  let historyOpen = false
  const pending = []
  const missingIds = new Set()

  let rewriteCards = false
  let rewriteBin = false

  try {
    const saved = await ctx.storage.get(CARD_KEY)
    if (Array.isArray(saved)) {
      cards = saved.filter(card => card && typeof card === "object" && !card.sample)
      for (const card of cards) finish.currentNames(card)
      rewriteCards = cards.length !== saved.length
    }
  } catch (error) {
    ctx.log(error)
  }

  try {
    const savedBin = await ctx.storage.get(BIN_KEY)
    if (Array.isArray(savedBin)) {
      bin = savedBin.filter(entry => entry && entry.card && entry.card.id && !entry.card.sample)
      for (const entry of bin) finish.currentNames(entry.card)
      rewriteBin = bin.length !== savedBin.length
    }
  } catch (error) {
    ctx.log(error)
  }
  await sweepBin()
  const trimmed = finish.trimArchive(cards, bin)
  if (trimmed.cards.length !== cards.length) rewriteCards = true
  if (trimmed.bin.length !== bin.length) rewriteBin = true
  cards = trimmed.cards
  bin = trimmed.bin
  try {
    defineAchievements()
    for (const card of cards) noteCard(card)
    for (const entry of bin) noteCard(entry && entry.card)
    noteLive()
  } catch (error) {
    ctx.log(error)
  }
  try {
    if (rewriteBin) await ctx.storage.set(BIN_KEY, bin)
    if (rewriteCards) await ctx.storage.set(CARD_KEY, cards)
  } catch (error) {
    ctx.log(error)
  }

  try {
    provider = ctx.heart.provide("NeuroJack")
  } catch (error) {
    ctx.log("NeuroJack could not provide heart rate", error)
  }
  try {
    ctx.heart.onReading((reading) => {
      const bpm = Number(reading && reading.bpm)
      if (!Number.isFinite(bpm)) return
      const now = Date.now()
      if (now - pulseTraceAt < 1000) return
      const dt = pulseTraceAt ? Math.min(2, (now - pulseTraceAt) / 1000) : 1
      pulseTraceAt = now
      // playhound's Device spark uses the processor's float bpm; the plugin
      // reading is already rounded, so ease the steps the same 4 s way.
      if (pulseSmooth == null) pulseSmooth = bpm
      else pulseSmooth += (bpm - pulseSmooth) * (1 - Math.exp(-dt / 4))
      pulseTrace.push(pulseSmooth)
      if (pulseTrace.length > 120) pulseTrace.shift()
      paint()
    })
  } catch (error) {
    ctx.log(error)
  }

  let savedLink = null
  try {
    savedLink = await ctx.storage.get(LINK_KEY)
  } catch (error) {
    ctx.log(error)
  }

  ctx.ui.settings([
    {
      key: "intensity",
      type: "switch",
      label: "Enable intensity control",
      default: false,
    },
    {
      type: "heading",
      label: "Allowed intensity range",
    },
  ])

  const DRIVER_OPTIONS = [
    { value: "focus", label: "Focus" },
    { value: "relax", label: "Relaxation" },
  ]
  const GATE_OPTIONS = [
    { value: "focus", label: "Focus" },
    { value: "relax", label: "Relaxation" },
    { value: "movement", label: "Movement" },
    { value: "heart", label: "Heart rate" },
    { value: "delta", label: "Delta" },
    { value: "theta", label: "Theta" },
    { value: "alpha", label: "Alpha" },
    { value: "beta", label: "Beta" },
    { value: "gamma", label: "Gamma" },
  ]
  let gates = readGates(ctx.settings.get("gates"))
  let intensityOn = !!ctx.settings.get("intensity")
  ctx.settings.onChange(() => {
    const on = !!ctx.settings.get("intensity")
    const turnedOff = intensityOn && !on
    const turnedOn = !intensityOn && on
    intensityOn = on
    ctx.storage.set(LINK_KEY, on).catch(error => ctx.log(error))
    if (on) skipRestore = false
    if (turnedOff && skipRestore) {
      skipRestore = false
    } else if (turnedOff) {
      intensityArmed = false
      intensityPaused = false
      intensityTarget = null
      intensitySent = null
      intensitySeen = null
      sentPercent = null
      try { ctx.session.intensity.restore() } catch (error) { ctx.log(error) }
    } else if (turnedOn) {
      armIntensity()
    }
    paint()
  })
  if (savedLink === true && !ctx.settings.get("intensity")) {
    try { ctx.settings.set("intensity", true) } catch (error) { ctx.log(error) }
  }

  function liveMarkup(compact) {
    return `
          <header class="nj-head well nj-well">
            <span class="nj-dot" data-state="off"></span>
            <div class="nj-status"></div>
            <button type="button" class="nj-switch" role="switch" aria-checked="false" aria-label="Enable intensity control"></button>
            <button type="button" class="nj-helper" aria-label="Radio">${RADIO_ICON}</button>
            <div class="nj-detail"></div>
          </header>
          <div class="nj-bands well nj-well">
            <div class="nj-col"><div class="nj-vbar"><i data-bar="delta"></i></div><em data-num="delta"></em><span>Delta</span>${compact ? "" : "<small>2–4 Hz</small>"}</div>
            <div class="nj-col"><div class="nj-vbar"><i data-bar="theta"></i></div><em data-num="theta"></em><span>Theta</span>${compact ? "" : "<small>4–8 Hz</small>"}</div>
            <div class="nj-col"><div class="nj-vbar"><i data-bar="alpha"></i></div><em data-num="alpha"></em><span>Alpha</span>${compact ? "" : "<small>8–13 Hz</small>"}</div>
            <div class="nj-col"><div class="nj-vbar"><i data-bar="beta"></i></div><em data-num="beta"></em><span>Beta</span>${compact ? "" : "<small>13–30 Hz</small>"}</div>
            <div class="nj-col"><div class="nj-vbar"><i data-bar="gamma"></i></div><em data-num="gamma"></em><span>Gamma</span>${compact ? "" : "<small>30–45 Hz</small>"}</div>
          </div>
          <div class="nj-hr well nj-well">
            <div class="nj-hr-icon">
              <svg class="nj-hr-glyph" viewBox="0 0 32 32" aria-hidden="true">
                <path class="nj-hr-outline" fill="currentColor" fill-rule="evenodd" d="M22.45 6a5.47 5.47 0 0 1 3.91 1.64a5.7 5.7 0 0 1 0 8L16 26.13L5.64 15.64a5.7 5.7 0 0 1 0-8a5.48 5.48 0 0 1 7.82 0l2.54 2.6l2.53-2.58A5.44 5.44 0 0 1 22.45 6m0-2a7.47 7.47 0 0 0-5.34 2.24L16 7.36l-1.11-1.12a7.49 7.49 0 0 0-10.68 0a7.72 7.72 0 0 0 0 10.82L16 29l11.79-11.94a7.72 7.72 0 0 0 0-10.82A7.5 7.5 0 0 0 22.45 4"/>
                <path class="nj-hr-filled" fill="currentColor" d="M22.5 4c-2 0-3.9.8-5.3 2.2L16 7.4l-1.1-1.1c-2.9-3-7.7-3-10.6-.1l-.1.1c-3 3-3 7.8 0 10.8L16 29l11.8-11.9c3-3 3-7.8 0-10.8C26.4 4.8 24.5 4 22.5 4"/>
              </svg>
            </div>
            <div class="nj-hr-copy">
              <div class="nj-hr-bpm"><span class="nj-hr-num">—</span><span class="nj-hr-unit">bpm</span></div>
              <p class="nj-hr-source"></p>
            </div>
            <canvas class="nj-hr-graph" width="96" height="40" aria-hidden="true"></canvas>
          </div>
          <div class="nj-meters well nj-well">
            <div class="nj-meter"><span class="nj-focus">Focus</span><div class="nj-bar"><i data-bar="focus"></i><b></b></div><em data-num="focus"></em></div>
            <div class="nj-meter"><span class="nj-relax">Relaxation</span><div class="nj-bar"><i data-bar="relax"></i><b></b></div><em data-num="relax"></em></div>
            <div class="nj-meter"><span class="nj-move">Movement</span><div class="nj-bar"><i data-bar="movement"></i></div><em data-num="movement"></em></div>
          </div>
          <div class="nj-extra well nj-well"></div>`
  }

  function bindLive(el) {
    el.querySelector(".nj-helper").addEventListener("click", () => {
      if (link && !link.closed) link.send('{"cmd":"toggle"}\n')
    })
    el.querySelector(".nj-switch").addEventListener("click", () => {
      const next = !ctx.settings.get("intensity")
      if (next) armIntensity()
      ctx.settings.set("intensity", next)
    })
    liveRoots.add(el)
  }

  function mountTitlePop(panelEl) {
    const section = panelEl.closest("section")
    const actions = section && section.querySelector("header > div")
    if (!actions) return null
    const button = document.createElement("button")
    button.type = "button"
    button.className = "nj-title-pop"
    button.setAttribute("aria-label", "Pop out")
    button.setAttribute("aria-pressed", "false")
    button.innerHTML = POP_ICON
    button.addEventListener("click", () => {
      if (floatEl) closeFloat()
      else openFloat()
    })
    actions.insertBefore(button, actions.firstChild)
    return button
  }

  ctx.ui.panel({
    title: "NeuroJack",
    icon: PANEL_ICON,
    mount(el) {
      root = el
      paintedRev = -1
      el.innerHTML = `
        <div class="nj">
          ${liveMarkup()}
          <div class="nj-rule"></div>
          <div class="nj-finish"></div>
          <div class="nj-bin"></div>
        </div>`
      bindLive(el)
      titlePop = mountTitlePop(el)
      paint()
      return () => {
        liveRoots.delete(el)
        root = null
        if (titlePop) {
          titlePop.remove()
          titlePop = null
        }
      }
    },
  })

  ctx.ui.style(`
    .nj { font: 12px/1.35 sans-serif; color: var(--text, inherit); display: flex; flex-direction: column; gap: 8px; padding: 8px 0 8px 8px; flex: 1 1 auto; min-height: 0; height: 100%; overflow: hidden; }
    .nj-well { margin-right: 8px; border: 1px solid color-mix(in srgb, var(--border, rgba(255, 255, 255, .07)) 100%, transparent); border-radius: var(--radius-md, 10px); background: color-mix(in srgb, var(--bg-800, #1a1a21) 70%, transparent); padding: 6px; }
    .nj-head, .nj-bands, .nj-hr, .nj-meters, .nj-extra { flex: none; }
    .nj-extra:empty { display: none; }
    .nj-head { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; align-items: center; column-gap: 8px; row-gap: 0; }
    .nj-dot { width: 8px; height: 8px; border-radius: 50%; background: #8a8a92; justify-self: center; }
    .nj-status { min-width: 0; font-weight: 700; line-height: 1.2; }
    .nj-switch { width: 28px; height: 16px; border: 0; border-radius: 999px; background: var(--bg-600, #3a3a44); position: relative; flex: none; padding: 0; cursor: pointer; }
    .nj-switch::after { content: ""; position: absolute; left: 2px; top: 2px; width: 12px; height: 12px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.28); transition: transform .25s; }
    .nj-switch.is-on { background: var(--accent, #d946ef); }
    .nj-switch.is-on::after { transform: translateX(12px); }
    .nj-dot[data-state="running"] { background: #5dca8a; }
    .nj-dot[data-state="warming"], .nj-dot[data-state="connecting"], .nj-dot[data-state="paused"] { background: #e0a24a; }
    .nj-detail { grid-column: 1 / -1; grid-row: 2; margin: -4px 0 0; opacity: 0.7; font-size: 11px; line-height: 1.15; }
    .nj-switch, .nj-helper { position: relative; z-index: 1; }
    .nj-helper { width: 28px; height: 28px; display: grid; place-items: center; flex: none; border: 1px solid var(--border, #5a5a66); background: color-mix(in srgb, var(--bg-800, #1a1a21) 70%, transparent); color: inherit; border-radius: 8px; padding: 0; cursor: pointer; }
    .nj-helper svg { width: 18px; height: 18px; display: block; }
    .nj-helper:hover { background: color-mix(in srgb, var(--text, #fff) 8%, transparent); }
    .nj-helper.is-needed, .nj-helper.is-needed:hover { color: #fff; border-color: #3b82f6; background: #3b82f6; }
    .nj-helper:disabled { opacity: 0.4; cursor: default; }
    .nj-title-pop { width: 28px; height: 28px; display: grid; place-items: center; flex: none; border: 0; border-radius: 8px; background: transparent; color: inherit; padding: 0; cursor: pointer; }
    .nj-title-pop svg { width: 16px; height: 16px; display: block; }
    .nj-title-pop:hover { background: color-mix(in srgb, var(--text, #fff) 8%, transparent); }
    .nj-title-pop.is-on { color: var(--accent, #d946ef); }
    .nj-rule { flex: none; height: 1px; margin: 0 8px -4px 0; background: color-mix(in srgb, var(--border, rgba(255, 255, 255, .14)) 100%, transparent); }
    .nj-float { position: fixed; z-index: 680; display: flex; flex-direction: column; width: 280px; height: auto; overflow: hidden; transform: scale(${FLOAT_SCALE}); transform-origin: top left; border-radius: var(--radius-lg, 16px); color: var(--text, #fff); background: color-mix(in srgb, var(--bg-900, #101014) calc(var(--nj-alpha, ${FLOAT_ALPHA}) * 100%), transparent); border: 1px solid color-mix(in srgb, var(--border, rgba(255, 255, 255, .14)) 100%, transparent); box-shadow: 0 18px 50px rgba(0, 0, 0, .35); backdrop-filter: blur(12px); }
    .nj-float-bar { flex: none; height: 36px; display: flex; align-items: center; gap: 8px; padding: 0 6px 0 12px; border-bottom: 1px solid color-mix(in srgb, var(--border, rgba(255, 255, 255, .14)) 100%, transparent); cursor: grab; user-select: none; }
    .nj-float-bar:active { cursor: grabbing; }
    .nj-float-mark { width: 14px; height: 14px; color: var(--accent, #d946ef); display: grid; flex: none; }
    .nj-float-mark svg { width: 14px; height: 14px; display: block; }
    .nj-float-title { font-size: 12.5px; font-weight: 600; min-width: 0; }
    .nj-float-clear { margin-left: auto; width: 64px; height: 14px; flex: none; accent-color: var(--accent, #d946ef); cursor: pointer; }
    .nj-float-close { width: 26px; height: 26px; border: 0; border-radius: 6px; background: transparent; color: inherit; cursor: pointer; display: grid; place-items: center; padding: 0; font: 16px/1 sans-serif; }
    .nj-float-close:hover { background: color-mix(in srgb, var(--text, #fff) 8%, transparent); }
    .nj-float .nj { height: auto; flex: none; overflow: visible; padding: 8px; }
    .nj-float .nj-well { margin-right: 0; background: color-mix(in srgb, var(--bg-800, #1a1a21) calc(var(--nj-alpha, ${FLOAT_ALPHA}) * 77%), transparent); }
    .nj-meters { display: flex; flex-direction: column; gap: 3px; }
    .nj-meter { display: grid; grid-template-columns: 84px 1fr 2.4em; gap: 6px; align-items: center; line-height: 1.15; }
    .nj-meter span { opacity: 0.92; }
    .nj-meter em { font-style: normal; text-align: right; font-variant-numeric: tabular-nums; }
    .nj-focus { color: #5dade2; }
    .nj-relax { color: #58d68d; }
    .nj-move { color: #e09a4a; }
    .nj-bar i[data-bar="focus"] { background: #5dade2; }
    .nj-bar i[data-bar="relax"] { background: #58d68d; }
    .nj-bar i[data-bar="movement"] { background: #e09a4a; }
    .nj-bar { position: relative; height: 8px; background: var(--bg-850, #222); border-radius: 4px; overflow: hidden; }
    .nj-bar i { display: block; height: 100%; width: 0; }
    .nj-bar b { position: absolute; left: 50%; top: 0; bottom: 0; width: 1px; background: rgba(255,255,255,0.7); }
    .nj-bands { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; }
    .nj-col { display: flex; flex-direction: column; align-items: center; min-width: 0; }
    .nj-vbar { width: 36px; height: 72px; background: var(--bg-850, #222); border-radius: 4px; overflow: hidden; display: flex; align-items: flex-end; }
    .nj-vbar i { display: block; width: 100%; height: 0; }
    .nj-vbar i[data-bar="delta"] { background: #7f8c8d; }
    .nj-vbar i[data-bar="theta"] { background: #5dade2; }
    .nj-vbar i[data-bar="alpha"] { background: #58d68d; }
    .nj-vbar i[data-bar="beta"] { background: #f4d03f; }
    .nj-vbar i[data-bar="gamma"] { background: #e67e22; }
    .nj-col em, .nj-col span, .nj-col small { font-style: normal; line-height: 1.2; text-align: center; }
    .nj-col em { margin-top: 2px; font-size: 10px; font-variant-numeric: tabular-nums; }
    .nj-col span { font-size: 9px; }
    .nj-col small { font-size: 8px; opacity: 0.65; }
    .nj-col:nth-child(1) span { color: #7f8c8d; }
    .nj-col:nth-child(2) span { color: #5dade2; }
    .nj-col:nth-child(3) span { color: #58d68d; }
    .nj-col:nth-child(4) span { color: #f4d03f; }
    .nj-col:nth-child(5) span { color: #e67e22; }
    .nj-hr { display: flex; gap: 12px; align-items: center; }
    .nj-hr-icon { width: 44px; height: 44px; border-radius: var(--radius-md, 10px); display: grid; place-items: center; flex: none; background: var(--bg-850, #222); color: var(--text-muted, #8a8a92); transition: background-color .3s, color .3s; }
    .nj-hr-icon.is-on { background: color-mix(in srgb, #f43f5e 12%, transparent); color: #f43f5e; }
    .nj-hr-glyph { width: 20px; height: 20px; }
    .nj-hr-filled { display: none; }
    .nj-hr-icon.is-on .nj-hr-outline { display: none; }
    .nj-hr-icon.is-on .nj-hr-filled { display: block; }
    .nj-hr-icon.is-on .nj-hr-glyph { animation: nj-beat 1s ease-out infinite; }
    @keyframes nj-beat { 0%, 100% { transform: scale(1) } 12% { transform: scale(1.18) } 24% { transform: scale(1) } 36% { transform: scale(1.1) } 52% { transform: scale(1) } }
    .nj-hr-copy { flex: 1; min-width: 0; }
    .nj-hr-bpm { display: flex; gap: 4px; align-items: baseline; }
    .nj-hr-num { font-size: 22px; line-height: 1; font-weight: 600; font-variant-numeric: tabular-nums; }
    .nj-hr-unit { font-size: 11.5px; opacity: 0.55; }
    .nj-hr-source { margin: 4px 0 0; font-size: 12px; opacity: 0.55; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .nj-hr-graph { width: 96px; height: 40px; flex: none; display: block; }
    .nj-extra, .nj-when, .nj-marks, .nj-card-note, .nj-missing { opacity: 0.75; }
    .nj-empty, .nj-card-note { margin: 0; }
    .nj-empty { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .nj-empty-words { opacity: 0.75; }
    .nj-came { display: inline-flex; align-items: center; color: #fff; }

    .nj-came svg { width: 14px; height: 14px; display: block; }
    .nj-finish { display: flex; flex-direction: column; gap: 6px; flex: none; min-height: 0; overflow: hidden; }
    .nj-finish.is-open { flex: 1 1 auto; }
    .nj-finish:not(.is-open) .nj-hist-list, .nj-finish:not(.is-open) .nj-empty { display: none; }
    .nj-kicker { display: flex; align-items: center; gap: 6px; box-sizing: border-box; height: 16px; margin: 0 8px 0 0; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; text-align: left; opacity: 0.55; cursor: pointer; flex: none; }
    .nj-kicker::before { content: ""; width: 12px; height: 12px; flex: none; background: currentColor; opacity: 0.7; clip-path: polygon(3px 2px, 9px 6px, 3px 10px); }
    .nj-finish.is-open > .nj-kicker::before, .nj-bin.is-open > .nj-kicker::before { clip-path: polygon(2px 4px, 10px 4px, 6px 10px); }
    .nj-bin { display: flex; flex-direction: column; gap: 6px; flex: none; min-height: 0; }
    .nj-bin:empty { display: none; }
    .nj-bin-empty { margin-right: 8px; border: 0; background: transparent; color: inherit; font: inherit; font-size: 11px; text-align: left; padding: 0; cursor: pointer; opacity: 0.7; }
    .nj-bin-list { display: flex; flex-direction: column; gap: 4px; max-height: 160px; overflow-y: auto; }
    .nj-bin-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; gap: 8px; align-items: center; margin-right: 8px; font-size: 12px; }
    .nj-bin-row span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .nj-bin-row time { opacity: 0.55; font-size: 11px; }
    .nj-bin-row button { border: 0; background: transparent; color: inherit; font: inherit; font-size: 11px; padding: 0; cursor: pointer; }
    .nj-bin-empty:hover, .nj-bin-row button:hover { color: var(--accent, #d946ef); }
    .nj-card { position: relative; border: 1px solid color-mix(in srgb, var(--border, rgba(255, 255, 255, .07)) 100%, transparent); background: var(--bg-850, #1c1c22); border-radius: var(--radius-md, 10px); padding: 6px; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .nj-score-row { display: flex; align-items: center; gap: 6px; margin: 0; }
    .nj-trash { position: static; flex: none; margin-left: auto; width: 18px; height: 18px; border: 0; border-radius: 6px; background: color-mix(in srgb, #000 40%, transparent); color: inherit; display: grid; place-items: center; cursor: pointer; padding: 0; }
    .nj-trash svg { width: 13px; height: 13px; display: block; }
    .nj-card-top { display: flex; gap: 8px; align-items: center; min-width: 0; }
    .nj-card-copy { min-width: 0; flex: 1; }
    .nj-shot-btn { border: 0; padding: 0; background: transparent; cursor: pointer; flex: none; border-radius: 6px; }
    .nj-shot { width: 80px; height: 45px; flex: none; object-fit: cover; border-radius: 6px; display: block; background: #111; }
    .nj-score { flex: 1; min-width: 0; font-size: 13px; font-weight: 700; line-height: 1.2; }
    .nj-score b { font-size: 15px; font-variant-numeric: tabular-nums; }
    .nj-reasons { display: flex; flex-wrap: wrap; align-items: center; min-height: 1.3em; margin: 0; font-size: 10px; line-height: 1.3; font-weight: 600; }
    .nj-reasons .is-flat { opacity: 0.7; font-weight: 500; }
    .nj-reasons .is-up { color: #58d68d; }
    .nj-reasons .is-down { color: #e09a4a; }
    .nj-reasons span + span::before { content: " · "; color: var(--text, inherit); opacity: 0.45; font-weight: 500; }
    .nj-when { margin: 0; font-size: 10px; line-height: 1.3; }
    .nj-pulse, .nj-contact { margin: 0; font-size: 11px; }
    .nj-contact.is-off { color: #e09a4a; }
    .nj-comment { margin: 0; font-size: 10px; line-height: 1.3; opacity: 0.8; white-space: pre-wrap; }
    .nj-comment-roll { margin: 0; font-size: 10px; line-height: 1.3; }
    .nj-comment-roll summary { cursor: pointer; opacity: 0.8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .nj-comment-roll summary.is-open { white-space: pre-wrap; overflow: visible; text-overflow: clip; }
    .nj-comment-roll summary:hover { color: var(--accent, #d946ef); }
    .nj-comment-roll .nj-comment { margin-top: 2px; }
    .nj-title { display: flex; align-items: baseline; width: 100%; border: 0; background: transparent; color: inherit; font: inherit; font-weight: 600; text-align: left; padding: 0; cursor: pointer; line-height: 1.3; }
    .nj-title-text { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .nj-stamp { flex: none; display: flex; align-items: center; gap: 0; margin-left: -10px; padding-left: 14px; background: linear-gradient(90deg, transparent, var(--bg-850, #1c1c22) 12px); }
    .nj-stamp svg { width: 12px; height: 12px; display: block; flex: none; }
    .nj-title:hover { color: var(--accent, #d946ef); }
    .nj-title:disabled { cursor: default; opacity: 0.55; }
    .nj-card-stack { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; }
    .nj-card .nj-meters { gap: 2px; margin: 0; }
    .nj-card .nj-meter { margin: 0; line-height: 1; grid-template-columns: 84px 1fr 2.4em; }
    .nj-card .nj-meter em { line-height: 1; }
    .nj-card-bands { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; margin: 0; padding: 0; }
    .nj-card-bands .nj-col { width: auto; }
    .nj-card-bands .nj-vbar { width: 28px; height: auto; background: transparent; }
    .nj-card-bands i { display: block; width: 100%; }
    .nj-card-bands em, .nj-card-bands span { font-size: 9px; }
    .nj-hist-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; scrollbar-gutter: stable; display: flex; flex-direction: column; gap: 4px; }
    .nj-empty { margin-right: 8px; }
    .nj-hist { display: grid; grid-template-columns: 36px minmax(0, 1fr) auto; gap: 6px; align-items: center; width: 100%; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; padding: 2px; border-radius: 4px; }
    .nj-hist span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .nj-hist time { opacity: 0.65; font-size: 11px; }
    .nj-hist-shot { position: relative; width: 36px; height: 20px; border-radius: 3px; display: block; background: #111; overflow: hidden; }
    .nj-hist-shot img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .nj-hist-shot b { position: absolute; inset: 0; display: grid; place-items: center; font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; color: #fff; text-shadow: 0 1px 2px #000; background: color-mix(in srgb, #000 35%, transparent); }
    .nj-hist.is-open { background: color-mix(in srgb, var(--text, #fff) 8%, transparent); }
    .nj-hist.is-missing span::after { content: " · Missing"; opacity: 0.7; }
    button.nj-hist { cursor: pointer; }
    .nj-set { display: flex; flex-direction: column; gap: 8px; }
    .nj-set-title { margin: 0; padding: 8px 0 0; font-size: 13px; font-weight: 500; line-height: 1.3; }
    .nj-set-readout { display: flex; justify-content: space-between; font-size: 11px; opacity: 0.7; font-variant-numeric: tabular-nums; }
    .nj-set-step { display: grid; grid-template-columns: minmax(0, 1fr) 28px; gap: 4px 8px; align-items: center; }
    .nj-set-step-label { grid-column: 1 / -1; font-size: 12px; }
    .nj-set-range { position: relative; height: 22px; }
    .nj-set-track { position: absolute; left: 0; right: 0; top: 9px; height: 4px; border-radius: 999px; background: var(--bg-600, #3a3a44); }
    .nj-set-fill { position: absolute; top: 0; bottom: 0; border-radius: 999px; background: var(--accent, #d946ef); }
    .nj-set-range input { position: absolute; left: 0; top: 0; width: 100%; height: 22px; margin: 0; background: none; pointer-events: none; appearance: none; -webkit-appearance: none; }
    .nj-set-range input::-webkit-slider-runnable-track { background: transparent; height: 4px; }
    .nj-set-range input::-webkit-slider-thumb { pointer-events: auto; -webkit-appearance: none; appearance: none; width: 14px; height: 14px; margin-top: -5px; border-radius: 50%; background: #fff; border: 2px solid var(--accent, #d946ef); cursor: pointer; }
    .nj-set-thumb { z-index: 1; }
    .nj-set-thumb:hover, .nj-set-thumb:active { z-index: 2; }
    .nj-set-drive { display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap; }
    .nj-set-gate { display: grid; grid-template-columns: 108px 16px 100px minmax(0, 1fr) 58px 22px; gap: 6px; align-items: center; min-width: 0; }
    .nj-set-drive span, .nj-set-is { flex: none; font-size: 12px; }
    .nj-set select { font: inherit; font-size: 12px; color: inherit; background: var(--bg-850, #1c1c22); border: 1px solid var(--border, rgba(255, 255, 255, .18)); border-radius: 6px; padding: 2px 4px; max-width: 9.5em; }
    .nj-set-gate select { width: 100%; max-width: none; min-width: 0; }
    .nj-set-level { width: 100%; min-width: 0; margin: 0; accent-color: var(--accent, #d946ef); }
    .nj-set-num { width: 100%; min-width: 0; overflow: hidden; text-align: right; font-size: 11px; font-variant-numeric: tabular-nums; opacity: 0.8; }
    .nj-set-del, .nj-set-add { flex: none; width: 22px; height: 22px; border-radius: 6px; border: 1px solid var(--border, rgba(255, 255, 255, .18)); background: transparent; color: inherit; cursor: pointer; padding: 0; line-height: 1; }
    .nj-set-addrow { display: flex; align-items: center; gap: 6px; }
    .nj-set-addrow span { font-size: 12px; cursor: pointer; }
    .nj-set-add:disabled { opacity: 0.4; cursor: default; }
    .nj-set-add:disabled + span { opacity: 0.4; cursor: default; }
  `)

  const ignoreKnobUntil = Date.now() + 2000
  ctx.session.intensity.onChange((level) => {
    const now = Number(level)
    if (!Number.isFinite(now)) return
    if (Date.now() < ignoreKnobUntil || edgeHold || intensityPaused || !ctx.settings.get("intensity")) {
      intensitySeen = now
      return
    }
    if (drivingKnob) {
      if (intensityTarget == null || Math.abs(now - intensityTarget) > 0.01) intensitySeen = now
      return
    }
    if (intensityTarget == null) {
      intensitySeen = now
      return
    }
    const seen = intensitySeen
    const dist = Math.abs(now - intensityTarget)
    const prev = seen == null ? dist : Math.abs(seen - intensityTarget)
    intensitySeen = now
    if (dist <= prev + 0.01) return
    releaseKnob()
  })

  ctx.safety.onPanic(() => {
    panicked = true
    intensityArmed = false
    intensityPaused = false
    intensityTarget = null
    intensitySent = null
    intensitySeen = null
    sentPercent = null
    try { ctx.session.intensity.restore() } catch (error) { ctx.log(error) }
  })
  ctx.safety.onResume(() => {
    panicked = false
  })

  let stopEdgeWatch = null
  try {
    stopEdgeWatch = ctx.session.onEdge(() => {
      if (panicked || intensityPaused || !ctx.settings.get("intensity")) return
      edgeHold = true
    })
  } catch (error) { ctx.log(error) }

  ctx.session.onFinish((event) => {
    if (event.videoTime == null || !Number.isFinite(event.videoTime)) return
    if (typeof event.at === "number" && Date.now() - event.at > 5000) return
    scoreFinish(event.videoTime)
  })

  try { ctx.library.onChange(() => { refreshLibrary() }) } catch (error) { ctx.log(error) }

  const timer = setInterval(tick, 500)
  const playTimer = setInterval(samplePlayhead, 250)
  window.addEventListener("neurojack-set-custom-comment", onFinishComment)
    window.addEventListener("neurojack-set-score", onFinishScore)
  publishFinishApi()
  samplePlayhead()
  refreshLibrary()
  connect()
  let configFrame = 0
  let capSlider = null
  const configObserver = new MutationObserver(() => {
    if (stopped || configFrame) return
    configFrame = requestAnimationFrame(() => {
      configFrame = 0
      mountConfig()
    })
  })
  loadFloat()
  mountConfig()
  configObserver.observe(document.body, { childList: true, subtree: true })
  window.addEventListener("pointerup", endConfigDrag)
  window.addEventListener("resize", placeFloat)

  function paint() {
    for (const scope of liveRoots) paintLive(scope)
    if (titlePop) {
      titlePop.classList.toggle("is-on", !!floatEl)
      titlePop.setAttribute("aria-pressed", floatEl ? "true" : "false")
    }
    if (root) paintFinish()
  }

  function paintLive(scope) {
    const linked = link && !link.closed
    const live = liveStatus(linked)
    const status = scope.querySelector(".nj-status")
    const detail = scope.querySelector(".nj-detail")
    const dot = scope.querySelector(".nj-dot")
    const helper = scope.querySelector(".nj-helper")
    if (status) status.textContent = live.title
    if (detail) detail.textContent = live.detail
    if (dot) dot.dataset.state = live.state
    if (helper) {
      helper.disabled = !linked
      const openRadio = !!live.openRadio && linked
      helper.classList.toggle("is-needed", openRadio)
      helper.setAttribute("aria-label", openRadio ? "Open Radio" : "Radio")
    }
    const toggle = scope.querySelector(".nj-switch")
    if (toggle) {
      const on = !!ctx.settings.get("intensity")
      toggle.classList.toggle("is-on", on)
      toggle.setAttribute("aria-checked", on ? "true" : "false")
    }
    bar(scope, "focus", frame.focus)
    bar(scope, "relax", frame.relax)
    bar(scope, "movement", frame.movement)
    setNum(scope, "focus", frame.focus)
    setNum(scope, "relax", frame.relax)
    setNum(scope, "movement", frame.movement)
    paintPulse(scope)
    const extra = scope.querySelector(".nj-extra")
    if (extra) {
      extra.textContent = frame.oxygen != null ? "Oxygen " + Math.round(frame.oxygen) + "%" : ""
      extra.hidden = !extra.textContent
    }
    paintBands(scope)
  }

  function paintBands(scope) {
    const powers = {}
    if (Array.isArray(frame.bands)) {
      for (const band of frame.bands) {
        if (band && band.name) powers[String(band.name).toLowerCase()] = band.power
      }
    }
    for (const name of ["delta", "theta", "alpha", "beta", "gamma"]) {
      bar(scope, name, powers[name])
      setNum(scope, name, powers[name])
    }
  }

  function liveStatus(linked) {
    if (!linked && ctx.net.socketAvailable === false) return { title: "Desktop app", detail: "The browser app cannot reach Radio", state: "off" }
    if (!linked) return { title: "Radio is off", detail: "Start NeuroJack Radio", state: "off" }
    if (frame.state === "connecting" && frame.reason === "reconnecting") {
      return { title: "Reconnecting", detail: "Waiting for the radio", state: "connecting" }
    }
    if (frame.state === "connecting") return { title: "Connecting", detail: "Opening the radio", state: "connecting" }
    if (frame.state === "warming") return { title: "Warming up", detail: contactDetail(), state: "warming" }
    if (frame.paused) return { title: "Signal paused", detail: contactDetail(), state: "paused" }
    if (frame.state === "running") return { title: "Running", detail: contactDetail(), state: "running" }
    if (frame.reason === "helper has no radio open") return { title: "Disconnected", detail: "Open Radio to connect", state: "off", openRadio: true }
    return { title: "Disconnected", detail: frame.reason || "Headband is not connected", state: "off" }
  }

  function contactDetail() {
    const contact = Math.round(Number(frame.contact || 0) * 100)
    const board = frame.board_name ? String(frame.board_name) : ""
    const parts = []
    if (board) parts.push(board)
    parts.push("Contact " + contact + "%")
    let extra = frame.reason ? String(frame.reason) : ""
    if (extra.startsWith("warming up")) extra = extra.slice("warming up".length).replace(/^[\s·]+/, "")
    if (extra && extra !== "contact") parts.push(extra)
    return parts.join(" · ")
  }

  function setControl(on) {
    const next = !!on
    if (next) armIntensity()
    try {
      ctx.settings.set("intensity", next)
    } catch (error) {
      ctx.log(error)
      return { ok: false, error: "Intensity could not be changed." }
    }
    paint()
    return { ok: true, on: !!ctx.settings.get("intensity") }
  }

  function knobPercent() {
    try { return displayedPercent(ctx.session.intensity.get()) } catch (error) { ctx.log(error) }
    return null
  }

  function armIntensity() {
    intensityPaused = false
    if (intensityArmed) return
    intensityArmed = true
    sentPercent = null
    intensityTarget = null
    intensitySent = null
    const parked = knobPercent()
    intensitySeen = parked == null ? null : parked / 100
  }

  function releaseKnob() {
    intensityArmed = false
    intensityPaused = true
    clearEdgeHold()
    intensityTarget = null
    intensitySent = null
    intensitySeen = null
    sentPercent = null
    if (!ctx.settings.get("intensity")) return
    skipRestore = true
    try { ctx.settings.set("intensity", false) } catch (error) { ctx.log(error) }
  }

  function clearEdgeHold() {
    edgeHold = false
    edgeParked = false
    edgeSawRebuild = false
  }

  function parkForEdge() {
    edgeHold = true
    if (edgeParked) return
    edgeParked = true
    let level = null
    try { level = Number(ctx.session.intensity.get()) } catch (error) { ctx.log(error) }
    if (!Number.isFinite(level)) return
    intensityTarget = level
    const parked = displayedPercent(level)
    sentPercent = parked
    drivingKnob = true
    try {
      ctx.session.intensity.set(level)
      intensitySent = intensityTarget
      intensitySeen = level
    } catch (error) {
      ctx.log(error)
    } finally {
      drivingKnob = false
    }
  }

  function watchEdge() {
    if (intensityPaused || !ctx.settings.get("intensity")) {
      clearEdgeHold()
      return
    }
    let state = null
    try { state = ctx.session.edgeState() } catch (error) { return }
    const phase = state && state.phase
    if (phase === "falling" || phase === "holding" || phase === "rebuilding") {
      if (phase === "rebuilding") edgeSawRebuild = true
      parkForEdge()
      return
    }
    if (phase !== "idle" || !edgeHold) return
    const ended = Number(state.holdBack) === 0 && Number(state.remainingSec) === 0
    if (edgeSawRebuild || ended || state.enabled === false) clearEdgeHold()
  }

  function setNum(scope, name, value) {
    const node = scope && scope.querySelector(`[data-num="${name}"]`)
    if (!node) return
    const number = Number(value)
    node.textContent = Number.isFinite(number) ? String(Math.round(Math.max(0, Math.min(1, number)) * 100)) : "—"
  }

  function bar(scope, name, value) {
    const node = scope && scope.querySelector(`[data-bar="${name}"]`)
    if (!node) return
    const size = `${Math.max(0, Math.min(1, Number(value) || 0)) * 100}%`
    if (node.parentElement && node.parentElement.classList.contains("nj-vbar")) node.style.height = size
    else node.style.width = size
  }

  function displayedHeart() {
    const reading = ctx.heart.reading()
    if (reading && reading.source && reading.source !== "NeuroJack" && Number.isFinite(Number(reading.bpm))) {
      return { bpm: reading.bpm, rise: reading.rise, base: null, source: String(reading.source) }
    }
    if (frame.heart_rate == null) return null
    return { bpm: frame.heart_rate, rise: frame.hr_rise, base: frame.hr_base, source: "NeuroJack" }
  }

  function paintPulse(scope) {
    const shown = displayedHeart()
    const reading = ctx.heart.reading()
    const bpm = shown ? Number(shown.bpm) : NaN
    const on = Number.isFinite(bpm)
    const icon = scope.querySelector(".nj-hr-icon")
    const glyph = scope.querySelector(".nj-hr-glyph")
    const num = scope.querySelector(".nj-hr-num")
    const source = scope.querySelector(".nj-hr-source")
    if (icon) icon.classList.toggle("is-on", on)
    if (glyph) glyph.style.animationDuration = on ? (60 / bpm).toFixed(3) + "s" : ""
    if (num) num.textContent = on ? String(Math.round(bpm)) : "—"
    if (source) source.textContent = shown && shown.source ? shown.source : ""
    const series = pulseTrace.slice()
    const baseline = reading && Number.isFinite(Number(reading.baseline))
      ? Number(reading.baseline)
      : shown && Number(shown.base)
    drawPulse(scope.querySelector(".nj-hr-graph"), series, baseline)
  }

  function drawPulse(canvas, samples, baseline) {
    if (!canvas || !canvas.getContext) return
    const width = 96
    const height = 40
    const scale = window.devicePixelRatio || 1
    if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
    }
    const pen = canvas.getContext("2d")
    pen.setTransform(scale, 0, 0, scale, 0, 0)
    pen.clearRect(0, 0, width, height)
    if (samples.length < 2) return
    const base = Number(baseline)
    const known = Number.isFinite(base)
    let lo = Math.min(...samples, known ? base : Infinity)
    let hi = Math.max(...samples, known ? base : -Infinity)
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return
    if (hi - lo < 12) {
      const mid = (hi + lo) / 2
      lo = mid - 6
      hi = mid + 6
    }
    const yOf = value => height - 3 - (value - lo) / (hi - lo) * (height - 6)
    const step = width / 119
    const x0 = width - (samples.length - 1) * step
    pen.beginPath()
    samples.forEach((value, index) => {
      const x = x0 + index * step
      const y = yOf(value)
      if (index === 0) pen.moveTo(x, y)
      else pen.lineTo(x, y)
    })
    pen.strokeStyle = "#f43f5e"
    pen.lineWidth = 1.5
    pen.lineJoin = "round"
    pen.lineCap = "round"
    pen.stroke()
    pen.lineTo(x0 + (samples.length - 1) * step, height)
    pen.lineTo(x0, height)
    pen.closePath()
    pen.fillStyle = "rgba(244, 63, 94, 0.12)"
    pen.fill()
    if (!known) return
    const y = yOf(base)
    pen.beginPath()
    pen.setLineDash([3, 3])
    pen.moveTo(0, y)
    pen.lineTo(width, y)
    pen.strokeStyle = "rgba(244, 63, 94, 0.35)"
    pen.lineWidth = 1
    pen.stroke()
    pen.setLineDash([])
  }

  function signalPercent(value) {
    const number = Number(value)
    if (!Number.isFinite(number)) return null
    return Math.round(Math.max(0, Math.min(1, number)) * 100)
  }

  function syntheticFrame(shot) {
    if (!shot || typeof shot !== "object") return false
    if (Number(shot.board_id) === -1) return true
    return String(shot.board_name || "") === "Synthetic Board"
  }

  function realHeadset(shot) {
    if (!shot || shot.state !== "running" || shot.paused || shot.settling) return false
    if (syntheticFrame(shot)) return false
    return !!shot.board_name
  }

  function signalAt(shot, key, mark) {
    const value = signalPercent(shot && shot[key])
    return value != null && value >= mark
  }

  function earn(id) {
    if (!id || earned[id]) return
    try {
      if (ctx.achievements.unlock(id)) earned[id] = Date.now()
    } catch (error) {
      ctx.log(error)
    }
  }

  function reportHold(id, value, target) {
    if (earned[id]) return
    try { ctx.achievements.progress(id, value) } catch (error) {
      ctx.log(error)
      return
    }
    if (value >= target) earned[id] = Date.now()
  }

  const FOCUS_HOLDS = [
    { id: "focus-hold-30", target: 30 },
    { id: "focus-hold-60", target: 60 },
    { id: "focus-hold-90", target: 90 },
  ]
  const RELAX_HOLDS = [
    { id: "relax-hold-30", target: 30 },
    { id: "relax-hold-60", target: 60 },
    { id: "relax-hold-90", target: 90 },
  ]

  function trackHold(high, state, goals) {
    if (!high) {
      if (!state.since) return
      state.since = 0
      state.reported = -1
      for (const goal of goals) reportHold(goal.id, 0, goal.target)
      return
    }
    const now = Date.now()
    if (!state.since) state.since = now
    const sec = Math.floor((now - state.since) / 1000)
    if (sec === state.reported) return
    state.reported = sec
    for (const goal of goals) reportHold(goal.id, Math.min(sec, goal.target), goal.target)
  }

  function noteScore(score) {
    const number = Math.round(Number(score))
    if (!Number.isFinite(number)) return
    if (number >= 7) earn("score-7")
    if (number >= 8) earn("score-8")
    if (number >= 9) earn("score-9")
    if (number >= 10) earn("score-10")
  }

  function reasonId(text) {
    const line = String(text || "")
    if (line === "Strong focus") return "reason-focus"
    if (line === "Strong relaxation") return "reason-relax"
    if (line === "Rhythmic movement") return "reason-move-rhythmic"
    if (line === "Sudden movement") return "reason-move-sudden"
    if (line.startsWith("Pulse up")) return "reason-pulse"
    if (line === "Clench") return "reason-clench"
    if (line === "Low focus") return "reason-low-focus"
    if (line === "Low relaxation") return "reason-low-relax"
    return ""
  }

  function noteCard(card) {
    if (!card) return
    const shot = card.snapshot && (card.snapshot.keypress || card.snapshot.live)
    const synthetic = syntheticFrame(shot)
    if (!synthetic && finish.repairFilled(card) && !card.note) earn("first-card")
    if (!synthetic && signalAt(card, "focus", 100)) earn("focus-100")
    if (!synthetic && signalAt(card, "relax", 100)) earn("relax-100")
    if (!synthetic && signalAt(card, "focus", 75) && signalAt(card, "relax", 75)) earn("both-at-once")
    noteScore(card.score)
    const reasons = Array.isArray(card.reasons) ? card.reasons : []
    for (const reason of reasons) {
      const text = reason && typeof reason === "object" ? reason.text : reason
      const id = reasonId(text)
      if (id) earn(id)
    }
  }

  function noteLive() {
    if (!realHeadset(frame)) return
    earn("headset-on")
    if (signalAt(frame, "focus", 100)) earn("focus-100")
    if (signalAt(frame, "relax", 100)) earn("relax-100")
  }

  function noteHold() {
    const live = realHeadset(frame)
    trackHold(live && signalAt(frame, "focus", 95), focusHold, FOCUS_HOLDS)
    trackHold(live && signalAt(frame, "relax", 95), relaxHold, RELAX_HOLDS)
  }

  function defineAchievements() {
    ctx.achievements.define([
      { id: "headset-on", title: "Headset on", description: "Connect a real headset and let it finish warming up.", icon: "🎧" },
      { id: "hands-free", title: "Hands free", description: "Let Focus or Relaxation move playhound's intensity.", icon: "🧠" },
      { id: "focus-100", title: "Reach 100 Focus", description: "Reach 100 Focus on a real headset.", icon: "💯", tier: 2 },
      { id: "relax-100", title: "Reach 100 Relaxation", description: "Reach 100 Relaxation on a real headset.", icon: "🌙", tier: 2 },
      { id: "focus-hold-30", title: "Hold focus", description: "Hold Focus at 95 or higher for 30 seconds.", icon: "⏱️", target: 30, tier: 2 },
      { id: "focus-hold-60", title: "Lock it in", description: "Hold Focus at 95 or higher for 60 seconds.", icon: "🔒", target: 60, tier: 3 },
      { id: "focus-hold-90", title: "In the zone", description: "Hold Focus at 95 or higher for 90 seconds.", icon: "🎯", target: 90, tier: 4 },
      { id: "relax-hold-30", title: "Relaxation", description: "Hold Relaxation at 95 or higher for 30 seconds.", icon: "🌊", target: 30, tier: 2 },
      { id: "relax-hold-60", title: "Serenity", description: "Hold Relaxation at 95 or higher for 60 seconds.", icon: "🧘", target: 60, tier: 3 },
      { id: "relax-hold-90", title: "Bliss", description: "Hold Relaxation at 95 or higher for 90 seconds.", icon: "🕊️", target: 90, tier: 4 },
      { id: "both-at-once", title: "Both at once", description: "A finish card peaks at 75 or higher in both Focus and Relaxation.", icon: "⚖️", tier: 2 },
      { id: "first-card", title: "Look at all this data!", description: "Save a finish card that has a recorded signal.", icon: "📍" },
      { id: "score-7", title: "Felt good", description: "A finish card scores 7 or higher.", icon: "✨" },
      { id: "score-8", title: "Even better", description: "A finish card scores 8 or higher.", icon: "🌟", tier: 2 },
      { id: "score-9", title: "Incredible", description: "A finish card scores 9 or higher.", icon: "💫", tier: 3 },
      { id: "score-10", title: "Top mark", description: "A finish card scores 10.", icon: "🏆", tier: 4 },
      { id: "reason-focus", title: "Focus showed", description: "Earned a high score from strong focus.", icon: "🎯" },
      { id: "reason-relax", title: "Relaxation showed", description: "Earned a high score from strong relaxation.", icon: "🌙" },
      { id: "reason-move-rhythmic", title: "Motion in your ocean", description: "Earned a high score from rhythmic movement.", icon: "🔁" },
      { id: "reason-move-sudden", title: "Too intense?", description: "Earned a high score from sudden movement.", icon: "💥" },
      { id: "reason-pulse", title: "Blood pumping", description: "Earned a high score from pulse above baseline.", icon: "❤️" },
      { id: "reason-clench", title: "A clench", description: "Earned a high score from clenching facial muscles.", icon: "✊" },
      { id: "reason-low-focus", title: "Low focus", description: "Earned a low score from low focus.", icon: "📉" },
      { id: "reason-low-relax", title: "Low relaxation", description: "Earned a low score from low relaxation.", icon: "💤" },
    ])
    try { earned = ctx.achievements.unlocked() || {} } catch (error) { earned = {} }
  }

  function tick() {
    if (stopped) return
    sampleHeart()
    const now = Date.now()
    const reading = ctx.heart.reading()
    const someoneElse = reading && reading.source && reading.source !== "NeuroJack"
    if (provider && !someoneElse && !frame.paused && frame.heart_rate != null && now - lastPush > 900) {
      provider.push(Number(frame.heart_rate))
      lastPush = now
    }
    driveIntensity()
    noteHold()
    refreshConfig()
    if (now - lastBinSweep >= 60 * 60 * 1000) sweepBin()
    if (link && !link.closed && now >= repairAfter) {
      const shown = cards.find(item => item && item.id === shownId) || cards[0]
      if (needsRepair(shown)) repairCard(shown)
    }
    paint()
    if (!link || link.closed) connect()
  }

  function gateSpan(signal) {
    return signal === "heart" ? 200 : 100
  }

  function cleanGate(gate) {
    if (!gate || typeof gate !== "object") return null
    if (!GATE_OPTIONS.some(option => option.value === gate.signal)) return null
    const op = gate.op === "lt" ? "lt" : "gt"
    let level = Number(gate.level)
    if (!Number.isFinite(level)) level = 50
    const max = gateSpan(gate.signal)
    level = Math.round(Math.max(0, Math.min(max, level)))
    return { signal: gate.signal, op, level }
  }

  function fitGateList(list) {
    const grouped = new Map()
    for (const gate of list) {
      if (!gate) continue
      if (!grouped.has(gate.signal)) grouped.set(gate.signal, [])
      grouped.get(gate.signal).push(gate)
    }
    const out = []
    for (const [signal, rows] of grouped) {
      let gt = null
      let lt = null
      for (const row of rows) {
        if (row.op === "gt") gt = gt == null ? row.level : Math.max(gt, row.level)
        else lt = lt == null ? row.level : Math.min(lt, row.level)
      }
      const max = gateSpan(signal)
      if (gt != null && lt != null && gt >= lt) {
        if (lt > 0) gt = lt - 1
        else if (gt < max) lt = gt + 1
        else lt = null
      }
      if (gt != null) out.push({ signal, op: "gt", level: gt })
      if (lt != null) out.push({ signal, op: "lt", level: lt })
    }
    return out
  }

  function readGates(saved) {
    if (!Array.isArray(saved)) return []
    const out = []
    for (const gate of saved) {
      const clean = cleanGate(gate)
      if (clean) out.push(clean)
    }
    return fitGateList(out)
  }

  function placeGate(index, next) {
    const clean = cleanGate(next)
    if (!clean || clean.signal === driverSignal()) return false
    const duplicate = gates.some((gate, i) => i !== index && gate && gate.signal === clean.signal && gate.op === clean.op)
    if (duplicate) return false
    const other = gates.find((gate, i) => i !== index && gate && gate.signal === clean.signal && gate.op !== clean.op)
    if (other) {
      const max = gateSpan(clean.signal)
      if (clean.op === "gt") {
        if (other.level <= 0) return false
        clean.level = Math.min(clean.level, other.level - 1)
      } else if (other.level >= max) return false
      else clean.level = Math.max(clean.level, other.level + 1)
    }
    gates[index] = clean
    return true
  }

  function freshGate(options) {
    for (const option of options) {
      const hasGt = gates.some(gate => gate && gate.signal === option.value && gate.op === "gt")
      const hasLt = gates.some(gate => gate && gate.signal === option.value && gate.op === "lt")
      const max = gateSpan(option.value)
      if (!hasGt) {
        const lt = gates.find(gate => gate && gate.signal === option.value && gate.op === "lt")
        if (lt && lt.level <= 0) continue
        return { signal: option.value, op: "gt", level: lt ? lt.level - 1 : 0 }
      }
      if (!hasLt) {
        const gt = gates.find(gate => gate && gate.signal === option.value && gate.op === "gt")
        if (gt && gt.level >= max) continue
        return { signal: option.value, op: "lt", level: gt ? Math.max(gt.level + 1, max) : max }
      }
    }
    return null
  }

  function driverSignal() {
    return ctx.settings.get("signal") === "relax" ? "relax" : "focus"
  }

  function saveGates() {
    ctx.settings.set("gates", gates)
  }

  function signalReading(name) {
    if (name === "heart") {
      const shown = displayedHeart()
      return shown ? Number(shown.bpm) : null
    }
    if (name === "focus") return frame.focus
    if (name === "relax") return frame.relax
    if (name === "movement") return frame.movement
    const powers = {}
    if (Array.isArray(frame.bands)) {
      for (const band of frame.bands) {
        if (band && band.name) powers[String(band.name).toLowerCase()] = band.power
      }
    }
    return powers[name]
  }

  function gatesPass() {
    const driver = driverSignal()
    for (const gate of gates) {
      if (!gate || gate.signal === driver) continue
      const reading = Number(signalReading(gate.signal))
      if (!Number.isFinite(reading)) return false
      const level = Number(gate.level)
      const span = gateSpan(gate.signal)
      const threshold = gate.signal === "heart" ? level : level / 100
      if (gate.op === "lt") {
        const holds = level >= span ? reading <= threshold : reading < threshold
        if (!holds) return false
      } else {
        const holds = level <= 0 ? reading >= threshold : reading > threshold
        if (!holds) return false
      }
    }
    return true
  }

  function endConfigDrag() {
    const host = document.querySelector(".nj-set")
    if (host) host.dataset.drag = ""
  }

  function bindplayhoundMax() {
    if (capSlider && capSlider.isConnected) return
    const input = findplayhoundMaxInput()
    if (!input) {
      capSlider = null
      return
    }
    capSlider = input
    input.addEventListener("input", () => { refreshConfig() })
  }

  function refreshConfig() {
    const host = document.querySelector(".nj-set")
    if (!host) return
    bindplayhoundMax()
    if (host.dataset.drag === "1") return
    const cap = playhoundMaxPercent()
    if (host.dataset.cap === String(cap)) return
    const saved = Number(ctx.settings.get("intensityMin"))
    if (Number.isFinite(saved) && saved > cap) ctx.settings.set("intensityMin", cap)
    paintConfig(host)
  }

  function isPluginCapSlider(input) {
    if (!input) return false
    const min = Number(input.min)
    const max = Number(input.max)
    const step = Number(input.step)
    return min === 0.1 && max === 2 && Math.abs(step - 0.05) < 1e-6
  }

  function findplayhoundMaxInput() {
    const inputs = document.querySelectorAll("input.ui-slider")
    let fallback = null
    for (const input of inputs) {
      if (!isPluginCapSlider(input)) continue
      const label = input.closest("label")
      if (label && label.classList.contains("w-32")) return input
      if (!fallback) fallback = input
    }
    return fallback
  }

  function writeplayhoundMax(percent) {
    const snapped = Math.round(Math.max(10, Math.min(200, percent)) / 5) * 5
    const input = findplayhoundMaxInput()
    if (!input) return snapped
    const fraction = (snapped / 100).toFixed(2)
    if (Math.abs(Number(input.value) - Number(fraction)) > 0.001) {
      input.value = fraction
      input.dispatchEvent(new Event("input", { bubbles: true }))
    }
    return snapped
  }

  function mountConfig() {
    if (stopped || document.querySelector(".nj-set")) return
    const buttons = document.querySelectorAll("button")
    for (const button of buttons) {
      if (!button.textContent.includes("Allowed intensity range")) continue
      const section = button.closest("section")
      if (!section || section.querySelector(".nj-set")) continue
      if (button.getAttribute("aria-expanded") !== "true") button.click()
      button.remove()
      let body = null
      for (const child of section.children) {
        if (child.tagName === "DIV") body = child
      }
      const parent = body || section
      if (parent.querySelector(".nj-set")) return
      const host = document.createElement("div")
      host.className = "nj-set"
      parent.append(host)
      paintConfig(host)
      bindplayhoundMax()
      return
    }
  }

  function fillSelect(select, options, selected) {
    for (const option of options) {
      const node = document.createElement("option")
      node.value = option.value
      node.textContent = option.label
      node.selected = option.value === selected
      select.append(node)
    }
  }

  function paintConfig(host) {
    const bounds = intensityBounds()
    const driver = driverSignal()
    host.dataset.cap = String(bounds.cap)
    host.replaceChildren()

    const title = document.createElement("p")
    title.className = "nj-set-title"
    title.textContent = "Allowed intensity range"
    host.append(title)

    const range = document.createElement("div")
    range.className = "nj-set-range"
    const track = document.createElement("div")
    track.className = "nj-set-track"
    const fill = document.createElement("div")
    fill.className = "nj-set-fill"
    track.append(fill)
    const minInput = document.createElement("input")
    const maxInput = document.createElement("input")
    for (const input of [minInput, maxInput]) {
      input.type = "range"
      input.min = "10"
      input.max = "200"
      input.className = "nj-set-thumb"
    }
    minInput.step = "1"
    maxInput.step = "5"
    minInput.setAttribute("aria-label", "Allowed intensity, low end")
    maxInput.setAttribute("aria-label", "Allowed intensity, high end")
    range.append(track, minInput, maxInput)
    const readout = document.createElement("div")
    readout.className = "nj-set-readout"
    const loLabel = document.createElement("span")
    const hiLabel = document.createElement("span")
    readout.append(loLabel, hiLabel)

    function showRange(lo, hi) {
      const span = 190
      fill.style.left = ((lo - 10) / span * 100) + "%"
      fill.style.width = ((hi - lo) / span * 100) + "%"
      loLabel.textContent = lo + "%"
      hiLabel.textContent = hi + "%"
      minInput.value = String(lo)
      maxInput.value = String(hi)
    }
    showRange(bounds.lo, bounds.hi)
    minInput.addEventListener("pointerdown", () => { host.dataset.drag = "1" })
    maxInput.addEventListener("pointerdown", () => { host.dataset.drag = "1" })
    minInput.addEventListener("input", () => {
      let lo = Number(minInput.value)
      const hi = Number(maxInput.value)
      if (lo > hi) lo = hi
      ctx.settings.set("intensityMin", lo)
      showRange(lo, hi)
    })
    maxInput.addEventListener("input", () => {
      let lo = Number(minInput.value)
      let hi = Number(maxInput.value)
      if (!findplayhoundMaxInput()) {
        showRange(bounds.lo, bounds.hi)
        return
      }
      if (hi < lo) {
        lo = hi
        ctx.settings.set("intensityMin", lo)
      }
      hi = writeplayhoundMax(hi)
      showRange(lo, hi)
    })
    host.append(range, readout)

    const step = document.createElement("div")
    step.className = "nj-set-step"
    const stepLabel = document.createElement("span")
    stepLabel.className = "nj-set-step-label"
    stepLabel.textContent = "Minimum intensity change per update (higher means less frequent updates)"
    const stepInput = document.createElement("input")
    stepInput.type = "range"
    stepInput.min = "1"
    stepInput.max = "10"
    stepInput.step = "1"
    stepInput.className = "nj-set-level"
    stepInput.value = String(intensityStep())
    stepInput.setAttribute("aria-label", "Minimum intensity change per update (higher means less frequent updates)")
    const stepNum = document.createElement("span")
    stepNum.className = "nj-set-num"
    stepNum.textContent = stepInput.value
    stepInput.addEventListener("input", () => {
      const next = clampStep(stepInput.value)
      ctx.settings.set("intensityStep", next)
      stepInput.value = String(next)
      stepNum.textContent = String(next)
    })
    step.append(stepLabel, stepInput, stepNum)
    host.append(step)

    const metricTitle = document.createElement("p")
    metricTitle.className = "nj-set-title"
    metricTitle.textContent = "Metric and thresholds"
    host.append(metricTitle)

    const drive = document.createElement("div")
    drive.className = "nj-set-drive"
    const driverSelect = document.createElement("select")
    driverSelect.setAttribute("aria-label", "Controls playhound intensity")
    fillSelect(driverSelect, DRIVER_OPTIONS, driver)
    driverSelect.addEventListener("change", () => {
      ctx.settings.set("signal", driverSelect.value)
      saveGates()
      paintConfig(host)
    })
    const driveLead = document.createElement("span")
    driveLead.textContent = "Use"
    const driveText = document.createElement("span")
    const gated = gates.some(gate => gate && gate.signal !== driver)
    driveText.textContent = gated ? "to control playhound intensity setting only when" : "to control playhound intensity setting"
    drive.append(driveLead, driverSelect, driveText)
    host.append(drive)

    const choices = GATE_OPTIONS.filter(option => option.value !== driver)
    gates.forEach((gate, index) => {
      if (gate.signal === driver) return
      const row = document.createElement("div")
      row.className = "nj-set-gate"
      const signalSelect = document.createElement("select")
      signalSelect.setAttribute("aria-label", "Gate signal")
      fillSelect(signalSelect, choices, gate.signal)
      const is = document.createElement("span")
      is.className = "nj-set-is"
      is.textContent = "is"
      const opSelect = document.createElement("select")
      opSelect.setAttribute("aria-label", "Greater or less than")
      fillSelect(opSelect, [
        { value: "gt", label: "Greater than" },
        { value: "lt", label: "Less than" },
      ], gate.op)
      const other = gates.find((item, itemIndex) => itemIndex !== index && item && item.signal === gate.signal && item.op !== gate.op)
      const span = gateSpan(gate.signal)
      let levelMin = 0
      let levelMax = span
      if (other && gate.op === "gt") levelMax = Math.max(0, other.level - 1)
      if (other && gate.op === "lt") levelMin = Math.min(span, other.level + 1)
      const level = document.createElement("input")
      level.type = "range"
      level.className = "nj-set-level"
      level.min = String(levelMin)
      level.max = String(levelMax)
      level.step = "1"
      level.value = String(gate.level)
      level.setAttribute("aria-label", "Gate level")
      const num = document.createElement("span")
      num.className = "nj-set-num"
      const unit = gate.signal === "heart" ? " bpm" : "%"
      num.textContent = gate.level + unit
      const remove = document.createElement("button")
      remove.type = "button"
      remove.className = "nj-set-del"
      remove.setAttribute("aria-label", "Remove gate")
      remove.textContent = "−"
      row.dataset.signal = gate.signal
      row.dataset.op = gate.op
      const write = repaint => {
        const previous = gates[index]
        if (!placeGate(index, {
          signal: signalSelect.value,
          op: opSelect.value,
          level: Number(level.value),
        })) {
          if (previous) gates[index] = previous
          paintConfig(host)
          return
        }
        const saved = gates[index]
        level.value = String(saved.level)
        num.textContent = saved.level + (saved.signal === "heart" ? " bpm" : "%")
        const sibling = host.querySelector(`.nj-set-gate[data-signal="${saved.signal}"][data-op="${saved.op === "gt" ? "lt" : "gt"}"] input`)
        if (sibling && saved.op === "gt") sibling.min = String(saved.level + 1)
        if (sibling && saved.op === "lt") sibling.max = String(Math.max(0, saved.level - 1))
        saveGates()
        if (repaint) paintConfig(host)
      }
      signalSelect.addEventListener("change", () => write(true))
      opSelect.addEventListener("change", () => write(true))
      level.addEventListener("input", () => write(false))
      remove.addEventListener("click", () => {
        gates.splice(index, 1)
        saveGates()
        paintConfig(host)
      })
      row.append(signalSelect, is, opSelect, level, num, remove)
      host.append(row)
    })

    const addRow = document.createElement("div")
    addRow.className = "nj-set-addrow"
    const add = document.createElement("button")
    add.type = "button"
    add.className = "nj-set-add"
    add.setAttribute("aria-label", "Add new threshold/gate")
    add.textContent = "+"
    const addLabel = document.createElement("span")
    addLabel.textContent = "Add new threshold/gate"
    const added = freshGate(choices)
    if (!added) add.disabled = true
    const addGate = () => {
      const next = freshGate(choices)
      if (!next) return
      gates.push(next)
      saveGates()
      paintConfig(host)
    }
    add.addEventListener("click", addGate)
    addLabel.addEventListener("click", addGate)
    addRow.append(add, addLabel)
    host.append(addRow)
  }

  function playhoundMaxPercent() {
    let cap = 100
    try {
      const max = Number(ctx.session.intensity.max())
      if (Number.isFinite(max)) cap = max <= 2 ? Math.round(max * 100) : Math.round(max)
    } catch (error) {
      ctx.log(error)
    }
    cap = Math.round(cap / 5) * 5
    return Math.max(10, Math.min(200, cap))
  }

  function clampStep(value) {
    const saved = Math.round(Number(value))
    if (!Number.isFinite(saved)) return 6
    return Math.max(1, Math.min(10, saved))
  }

  function intensityStep() {
    return clampStep(ctx.settings.get("intensityStep"))
  }

  function intensityBounds() {
    const cap = playhoundMaxPercent()
    let lo = Number(ctx.settings.get("intensityMin"))
    if (!Number.isFinite(lo)) lo = 10
    lo = Math.round(Math.max(10, Math.min(cap, lo)))
    return { lo, hi: cap, cap }
  }

  function intensityLevel(signal) {
    const bounds = intensityBounds()
    const raw = bounds.lo / 100 + Number(signal) * ((bounds.hi - bounds.lo) / 100)
    return Math.round(Math.max(0.1, Math.min(bounds.cap / 100, raw)) * 100) / 100
  }

  function displayedPercent(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return null
    return Math.max(0, Math.min(200, Math.round(value * 100)))
  }

  function driveIntensity() {
    if (panicked || frame.paused) return
    if (intensityPaused || !ctx.settings.get("intensity")) {
      clearEdgeHold()
      return
    }
    watchEdge()
    if (edgeHold) return
    if (frame.state !== "running" || frame.settling) return
    if (!gatesPass()) return
    const signal = ctx.settings.get("signal") === "relax" ? frame.relax : frame.focus
    if (signal == null) return
    let want = displayedPercent(intensityLevel(signal))
    const knob = knobPercent()
    if (want == null || knob == null) return
    let cap = null
    try { cap = displayedPercent(ctx.session.intensity.max()) } catch (error) { ctx.log(error) }
    if (cap != null) want = Math.max(10, Math.min(cap, want))
    const gap = intensityStep()
    if (Math.abs(want - knob) < gap) return
    if (sentPercent != null && Math.abs(want - sentPercent) < gap) return
    const live = knobPercent()
    if (live == null || Math.abs(want - live) < gap) return
    const level = want / 100
    drivingKnob = true
    try {
      intensityTarget = level
      intensitySent = level
      sentPercent = want
      intensitySeen = live / 100
      ctx.session.intensity.set(level)
      if (realHeadset(frame)) earn("hands-free")
    } catch (error) {
      ctx.log(error)
    } finally {
      drivingKnob = false
    }
  }

  function sampleHeart() {
    const unix = Date.now() / 1000
    if (unix - lastHeartAt < 0.9) return
    const shown = displayedHeart()
    if (!shown || !Number.isFinite(Number(shown.bpm))) return
    lastHeartAt = unix
    heartSamples = finish.noteHeart(heartSamples, unix, Number(shown.bpm), shown.source)
  }

  function samplePlayhead() {
    if (stopped) return
    let state = null
    try { state = ctx.player.state() } catch (error) { ctx.log(error); return }
    const unix = Date.now() / 1000
    if (!state || !state.playing) {
      playLog = finish.notePlayback(playLog, { playing: false, unix })
      return
    }
    if (state.title !== watchedTitle) {
      watchedTitle = state.title
      refreshLibrary()
    }
    let media = null
    try { media = ctx.player.clock() } catch (error) { ctx.log(error); return }
    if (!Number.isFinite(media)) return
    const hit = matchVideo(library, state.title)
    playLog = finish.notePlayback(playLog, {
      playing: true,
      media,
      unix,
      rate: state.rate,
      id: hit ? hit.id : null,
      title: hit && hit.title ? hit.title : (state.title || ""),
      path: hit ? hit.path : null,
      fileTitle: state.title || "",
    })
  }

  function refreshLibrary() {
    if (libraryTask) return libraryTask
    libraryTask = loadLibrary().finally(() => { libraryTask = null })
    return libraryTask
  }

  async function loadLibrary() {
    try {
      const list = await ctx.library.list()
      if (Array.isArray(list)) {
        library = list
        libraryFresh = true
        for (const id of [...missingIds]) {
          if (library.some(video => video && video.id === id)) missingIds.delete(id)
        }
        let changedCards = false
        let changedBin = false
        for (const card of cards) {
          if (attachLibrary(card)) changedCards = true
        }
        for (const entry of bin) {
          if (entry && entry.card && attachLibrary(entry.card)) changedBin = true
        }
        if (changedCards) await saveCards()
        if (changedBin) await saveBin(bin)
      }
    } catch (error) {
      ctx.log(error)
    }
    finishRev++
    paintFinish()
    return library
  }

  function attachLibrary(card) {
    if (!card || card.libraryId) return false
    const named = fileName(card.path)
    let hit = matchVideo(library, named) || matchVideo(library, card.title)
    if (!hit && card.title) {
      const titled = library.filter(video => video && video.title === card.title)
      if (titled.length === 1) hit = titled[0]
    }
    if (!hit || !hit.id) return false
    card.libraryId = hit.id
    if (!card.path && hit.path) card.path = hit.path
    if (hit.title && (!card.title || card.title === "Untitled" || card.title === hit.id || (named && card.title === named))) {
      card.title = hit.title
    }
    return true
  }

  let scoring = false
  async function scoreFinish(videoTime) {
    if (scoring) return
    scoring = true
    try {
    const markedAt = Date.now() / 1000
    const liveShot = cloneData(frame)
    samplePlayhead()
    playLog = finish.noteMark(playLog, videoTime, markedAt)
    let state = null
    try { state = ctx.player.state() } catch (error) { ctx.log(error) }
    const passes = playLog.passes.map(pass => ({
      id: pass.id,
      title: pass.title,
      path: pass.path,
      fileTitle: pass.fileTitle,
      samples: pass.samples.slice(),
    }))
    let strap = false
    let heartSource = "NeuroJack"
    try {
      const reading = ctx.heart.reading()
      if (reading && reading.source && reading.source !== "NeuroJack") {
        strap = true
        heartSource = String(reading.source)
      }
    } catch (error) {
      ctx.log(error)
    }
    const hearts = finish.heartForSource(heartSamples, heartSource)
    const fileTitle = state && state.title
    const list = await refreshLibrary()
    const hit = matchVideo(list, fileTitle)
    const picked = finish.pickPlay(passes, videoTime, {
      id: hit && hit.id,
      fileTitle: fileTitle || "",
    }, markedAt)
    let image = null
    try {
      const shot = await ctx.player.frame({ maxWidth: 320, quality: 0.72 })
      if (typeof shot === "string" && shot) image = shot
    } catch (error) {
      ctx.log(error)
    }
    const card = {
      id: String(Date.now()) + "-" + Math.round(videoTime * 1000),
      image,
      title: (hit && hit.title) || (picked && picked.title) || fileTitle || "Untitled",
      libraryId: (hit && hit.id) || (picked && picked.id) || null,
      path: (hit && hit.path) || (picked && picked.path) || null,
      videoTime,
      unix: picked ? picked.unix : null,
      savedAt: Date.now(),
      score: null,
      defaultComment: null,
      note: null,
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
      customComment: null,
      snapshot: { markedAt, keypress: liveShot, history: null, heart: null },
    }
    const liveMark = picked ? finish.markedLive(passes, picked.unix) : false
    const lookback = liveMark ? finish.LIVE_LOOKBACK : 0
    if (lookback) card.snapshot.lookback = lookback
    if (!picked) {
      card.note = "That stretch was not in the last 5 minutes."
    } else {
      try {
        const at = picked.unix
        const center = lookback ? at - lookback : at
        const before = center - finish.WINDOW_SECONDS
        const asks = [
          askHistory("bands", center),
          askHistory("gyro", center),
          askHistory("contact", center),
          askHistory("movement", center),
          askHistory("bands", before),
          askHistory("gyro", before),
          askHistory("contact", before),
        ]
        if (!strap) {
          asks.push(askHistory("heart", center), askHistory("heart", before))
        }
        const signalAt = asks.length
        asks.push(askHistory("focus", center), askHistory("relax", center))
        const replies = await Promise.all(asks.map(ask => ask.catch(() => null)))
        const [bands, gyro, contact, movement, bandsBefore, gyroBefore, contactBefore] = replies
        const radioHeart = strap ? [] : heartFromHistory(replies[7], replies[8])
        applyScore(card, finish.scoreWindow({
          at,
          heart: radioHeart.length ? radioHeart : hearts,
          event: { bands, gyro, contact, movement, focus: replies[signalAt], relax: replies[signalAt + 1] },
          baseline: { bands: bandsBefore, gyro: gyroBefore, contact: contactBefore },
          lookback,
        }))
        card.snapshot.history = {
          bands: cloneData(bands),
          gyro: cloneData(gyro),
          contact: cloneData(contact),
          movement: cloneData(movement),
          focus: cloneData(replies[signalAt]),
          relax: cloneData(replies[signalAt + 1]),
          heart: strap ? null : cloneData(replies[7]),
          before: {
            bands: cloneData(bandsBefore),
            gyro: cloneData(gyroBefore),
            contact: cloneData(contactBefore),
            heart: strap ? null : cloneData(replies[8]),
          },
        }
        card.snapshot.heart = cloneData(radioHeart.length ? radioHeart : hearts)
        if (card.score == null && card.heart == null && card.movement == null && card.clench == null && !card.bands && !card.bandPeaks && card.contact == null) {
          card.note = "The window had no signal."
        }
      } catch (error) {
        ctx.log(error)
        card.note = "The radio didn't answer."
        applyScore(card, finish.scoreWindow({
          at: picked.unix,
          heart: hearts,
          event: null,
          baseline: null,
          lookback,
        }))
        card.snapshot.heart = cloneData(hearts)
      }
    }
    if (card.customComment === card.defaultComment) card.customComment = null
    cards.unshift(card)
    cards = cards.filter(item => item)
    noteCard(card)
    shownId = card.id
    await keepArchive()
    finishRev++
    paintFinish()
    } finally {
      scoring = false
    }
  }

  function applyScore(card, scored) {
    card.score = scored.score
    card.defaultComment = scored.defaultComment
    card.heart = scored.heart
    card.rise = scored.rise
    card.movement = scored.movement
    card.moveShape = scored.moveShape || null
    card.clench = scored.clench
    card.bands = scored.bands
    card.bandPeaks = scored.bandPeaks
    card.focus = scored.focus
    card.relax = scored.relax
    card.contact = scored.contact
    card.contactOn = scored.contactOn
    card.reasons = Array.isArray(scored.reasons) ? scored.reasons.slice() : []
  }

  function shownReasons(card) {
    if (card.score == null) return []
    const copy = {
      focus: card.focus,
      relax: card.relax,
      movement: card.movement,
      moveShape: card.moveShape,
      rise: card.rise,
      clench: card.clench,
      bands: card.bands,
    }
    finish.blendScore(copy)
    if (copy.score === card.score && Array.isArray(copy.reasons)) return copy.reasons
    return (Array.isArray(card.reasons) ? card.reasons : []).map(reason => {
      if (reason && typeof reason === "object") return reason
      return { text: String(reason), tone: "flat" }
    })
  }

  function keepScore(card, scored) {
    const keys = ["heart", "rise", "movement", "moveShape", "clench", "bands", "bandPeaks", "focus", "relax", "contact", "contactOn"]
    if (!card.adjusted) keys.unshift("score", "defaultComment")
    for (const key of keys) {
      if (scored[key] != null) card[key] = scored[key]
    }
    if (!card.adjusted && Array.isArray(scored.reasons)) card.reasons = scored.reasons.slice()
  }

  function needsRepair(card) {
    return !!(card && card.unix && !card.bandPeaks && !card.levels && !card.bands && !repairing.has(card.id))
  }

  function savedHeartSamples(card) {
    const samples = card.snapshot && card.snapshot.heart
    if (!Array.isArray(samples)) return []
    return samples.filter(sample => sample && Number.isFinite(Number(sample.unix)) && Number.isFinite(Number(sample.bpm)))
  }

  function markedFromStrap(card) {
    const history = card.snapshot && card.snapshot.history
    return !!(history && history.heart == null)
  }

  async function repairCard(card) {
    if (!needsRepair(card) || !link || link.closed) return
    repairing.add(card.id)
    const at = card.unix
    const shift = Number(card.snapshot && card.snapshot.lookback) || 0
    const center = shift > 0 ? at - shift : at
    const before = center - finish.WINDOW_SECONDS
    const jobs = [
      ["bands", center], ["gyro", center], ["contact", center], ["movement", center],
      ["bands", before], ["gyro", before], ["contact", before],
      ["focus", center], ["relax", center],
    ]
    const savedHeart = savedHeartSamples(card)
    const keepHeart = card.heart != null || savedHeart.length > 0 || markedFromStrap(card)
    if (!keepHeart) jobs.push(["heart", center], ["heart", before])
    let done = false
    try {
      const replies = await Promise.all(jobs.map(([series, moment]) => askHistory(series, moment).catch(() => null)))
      const byKey = {}
      jobs.forEach((job, index) => {
        const key = job[0] + (job[1] === center ? "" : "Before")
        byKey[key] = replies[index]
      })
      const answered = ["bands", "gyro", "contact", "movement", "bandsBefore", "gyroBefore", "contactBefore", "focus", "relax"].some(key => byKey[key] && typeof byKey[key] === "object")
      if (!answered) return
      const radioHeart = keepHeart ? [] : heartFromHistory(byKey.heart, byKey.heartBefore)
      const heart = card.heart != null ? [] : (savedHeart.length ? savedHeart : radioHeart)
      keepScore(card, finish.scoreWindow({
        at,
        heart,
        event: {
          bands: byKey.bands,
          gyro: byKey.gyro,
          contact: byKey.contact,
          movement: byKey.movement,
          focus: byKey.focus,
          relax: byKey.relax,
        },
        baseline: { bands: byKey.bandsBefore, gyro: byKey.gyroBefore, contact: byKey.contactBefore },
        lookback: card.snapshot && card.snapshot.lookback,
      }))
      if (!card.snapshot) card.snapshot = { markedAt: card.unix, keypress: null, history: null, heart: null }
      if (!card.snapshot.history) {
        card.snapshot.history = {
          bands: cloneData(byKey.bands),
          gyro: cloneData(byKey.gyro),
          contact: cloneData(byKey.contact),
          movement: cloneData(byKey.movement),
          focus: cloneData(byKey.focus),
          relax: cloneData(byKey.relax),
          heart: keepHeart ? null : cloneData(byKey.heart),
          before: {
            bands: cloneData(byKey.bandsBefore),
            gyro: cloneData(byKey.gyroBefore),
            contact: cloneData(byKey.contactBefore),
            heart: keepHeart ? null : cloneData(byKey.heartBefore),
          },
        }
        if (!savedHeart.length && radioHeart.length) card.snapshot.heart = cloneData(radioHeart)
      }
      if (!finish.repairFilled(card)) {
        done = true
        return
      }
      const previousNote = card.note
      card.note = null
      if (!(await saveCards())) {
        card.note = previousNote
        return
      }
      done = true
      finishRev++
      paintFinish()
      noteCard(card)
    } catch (error) {
      ctx.log(error)
    } finally {
      if (!done) {
        repairing.delete(card.id)
        repairAfter = Date.now() + 5000
      }
    }
  }

  function paintFinish() {
    if (!root) return
    const box = root.querySelector(".nj-finish")
    if (!box || paintedRev === finishRev) return
    paintedRev = finishRev
    box.replaceChildren()
    box.classList.toggle("is-open", historyOpen)
    const summary = document.createElement("button")
    summary.type = "button"
    summary.className = "nj-kicker"
    summary.setAttribute("aria-expanded", historyOpen ? "true" : "false")
    summary.textContent = "Finish Cards"
    summary.addEventListener("click", () => {
      historyOpen = !historyOpen
      box.classList.toggle("is-open", historyOpen)
      summary.setAttribute("aria-expanded", historyOpen ? "true" : "false")
      if (!historyOpen) return
      const list = box.querySelector(".nj-hist-list")
      const opened = list && list.querySelector(".nj-card")
      if (list && opened) revealCard(list, opened)
    })
    box.append(summary)
    if (!cards.length) {
      const empty = document.createElement("p")
      empty.className = "nj-empty"
      const words = document.createElement("span")
      words.className = "nj-empty-words"
      words.textContent = "No finish cards. Mark one with"
      const came = document.createElement("span")
      came.className = "nj-came"
      came.setAttribute("aria-label", "I came")
      came.innerHTML = CAME_ICON
      empty.append(words, came)
      box.append(empty)
      paintBin()
      return
    }
    const shown = cards.find(card => card.id === shownId) || cards[0]
    const list = document.createElement("div")
    list.className = "nj-hist-list"
    for (const card of cards) {
      if (card === shown) list.append(cardView(card))
      else list.append(historyRow(card, false))
    }
    box.append(list)
    const opened = list.querySelector(".nj-card")
    if (historyOpen && opened) revealCard(list, opened)
    if (needsRepair(shown)) repairCard(shown)
    paintBin()
  }

  function trashLeftLabel(trashedAt) {
    const left = Number(trashedAt) + TRASH_MS - Date.now()
    const days = Math.max(1, Math.ceil(left / (24 * 60 * 60 * 1000)))
    return days === 1 ? "1 day" : days + " days"
  }

  function paintBin() {
    if (!root) return
    const box = root.querySelector(".nj-bin")
    if (!box) return
    box.replaceChildren()
    if (!bin.length) {
      box.classList.remove("is-open")
      return
    }
    box.classList.toggle("is-open", trashOpen)
    const summary = document.createElement("button")
    summary.type = "button"
    summary.className = "nj-kicker"
    summary.setAttribute("aria-expanded", trashOpen ? "true" : "false")
    summary.textContent = "Trash Bin"
    summary.addEventListener("click", () => {
      trashOpen = !trashOpen
      paintBin()
    })
    box.append(summary)
    if (!trashOpen) return
    const empty = document.createElement("button")
    empty.type = "button"
    empty.className = "nj-bin-empty"
    empty.textContent = "Empty trash"
    empty.addEventListener("click", () => { emptyTrash() })
    const list = document.createElement("div")
    list.className = "nj-bin-list"
    for (const entry of bin) {
      if (!entry || !entry.card) continue
      const row = document.createElement("div")
      row.className = "nj-bin-row"
      const title = document.createElement("span")
      title.textContent = entry.card.title || "Untitled"
      const when = document.createElement("time")
      const left = trashLeftLabel(entry.trashedAt)
      when.textContent = left
      when.title = "Deletes in " + left
      const restore = document.createElement("button")
      restore.type = "button"
      restore.textContent = "Restore"
      restore.addEventListener("click", () => { restoreCard(entry.card.id) })
      row.append(scoreShot(entry.card), title, when, restore)
      list.append(row)
    }
    box.append(empty, list)
  }

  async function saveBin(list) {
    try {
      await ctx.storage.set(BIN_KEY, list)
      return true
    } catch (error) {
      ctx.log(error)
      return false
    }
  }

  async function dropBinEntries(entries) {
    const ids = new Set()
    for (const entry of entries) {
      if (!entry || !entry.card || !entry.card.id) continue
      ids.add(entry.card.id)
    }
    const previousBin = bin
    bin = bin.filter(entry => !entry || !entry.card || !ids.has(entry.card.id))
    if (await saveBin(bin)) return true
    bin = previousBin
    return false
  }

  async function sweepBin() {
    const now = Date.now()
    lastBinSweep = now
    const due = bin.filter(entry => entry && Number.isFinite(Number(entry.trashedAt)) && now - Number(entry.trashedAt) >= TRASH_MS)
    if (!due.length) return
    const ok = await dropBinEntries(due)
    if (!ok) return
    finishRev++
    paintFinish()
  }

  async function emptyTrash() {
    if (!bin.length) return
    const ok = await dropBinEntries(bin.slice())
    if (!ok) return
    trashOpen = false
    finishRev++
    paintFinish()
  }

  async function moveToTrash(id) {
    const card = cards.find(item => item && item.id === id)
    if (!card) return
    const entry = { trashedAt: Date.now(), card: cloneData(card) || card }
    const previousBin = bin.slice()
    const nextBin = [entry].concat(bin.filter(item => !item || !item.card || item.card.id !== id))
    if (!(await saveBin(nextBin))) return
    const previousCards = cards
    const previousShown = shownId
    bin = nextBin
    cards = cards.filter(item => !item || item.id !== id)
    if (shownId === id) shownId = null
    if (!(await saveCards())) {
      cards = previousCards
      shownId = previousShown
      bin = previousBin
      await saveBin(previousBin)
      finishRev++
      paintFinish()
      return
    }
    finishRev++
    paintFinish()
  }

  async function restoreCard(id) {
    const entry = bin.find(item => item && item.card && item.card.id === id)
    if (!entry) return
    const card = entry.card
    const previousBin = bin.slice()
    const nextBin = bin.filter(item => !item || !item.card || item.card.id !== id)
    if (!(await saveBin(nextBin))) return
    const previousCards = cards
    bin = nextBin
    const real = cards.filter(item => item && item.id !== card.id)
    real.push(card)
    real.sort((a, b) => Number(b.savedAt) - Number(a.savedAt))
    cards = real
    if (!(await keepArchive())) {
      cards = previousCards
      bin = previousBin
      await saveBin(previousBin)
      finishRev++
      paintFinish()
      return
    }
    finishRev++
    paintFinish()
  }

  function cardView(card) {
    const article = document.createElement("article")
    article.className = "nj-card"
    const trash = document.createElement("button")
    trash.type = "button"
    trash.className = "nj-trash"
    trash.setAttribute("aria-label", "Move to trash")
    trash.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M6.2 2.2h3.6l.4 1.1H13v1.3H3V3.3h2.8l.4-1.1zM4.1 5.4h7.8l-.5 8.1a1 1 0 0 1-1 .9H5.6a1 1 0 0 1-1-.9l-.5-8.1z"/></svg>'
    trash.addEventListener("click", () => { moveToTrash(card.id) })
    const state = linkState(card)
    const title = document.createElement("button")
    title.type = "button"
    title.className = "nj-title"
    const at = clockLabel(card.videoTime)
    const name = document.createElement("span")
    name.className = "nj-title-text"
    name.textContent = card.title || "Untitled"
    title.append(name)
    if (at) {
      const stamp = document.createElement("span")
      stamp.className = "nj-stamp"
      stamp.insertAdjacentHTML("beforeend", CAME_ICON)
      stamp.append(document.createTextNode(at))
      title.append(stamp)
    }
    if (state === "play") title.addEventListener("click", () => { openAt(card) })
    else title.disabled = true
    article.append(title)
    const top = document.createElement("div")
    top.className = "nj-card-top"
    if (typeof card.image === "string" && card.image) {
      const shot = document.createElement("img")
      shot.className = "nj-shot"
      shot.alt = ""
      shot.src = card.image
      if (state === "play") {
        const open = document.createElement("button")
        open.type = "button"
        open.className = "nj-shot-btn"
        open.setAttribute("aria-label", "Play this moment")
        open.append(shot)
        open.addEventListener("click", () => { openAt(card) })
        top.append(open)
      } else top.append(shot)
    }
    const copy = document.createElement("div")
    copy.className = "nj-card-copy"
    const score = document.createElement("div")
    score.className = "nj-score"
    score.append(document.createTextNode("Finish Score "))
    score.append(text("b", null, card.score == null ? "—" : card.score + "/10"))
    const scoreRow = document.createElement("div")
    scoreRow.className = "nj-score-row"
    scoreRow.append(score, trash)
    copy.append(scoreRow)
    const reasons = shownReasons(card)
    const why = document.createElement("div")
    why.className = "nj-reasons"
    for (const reason of reasons) {
      const bit = document.createElement("span")
      bit.className = reason.tone === "up" ? "is-up" : reason.tone === "down" ? "is-down" : "is-flat"
      bit.textContent = reason.text
      why.append(bit)
    }
    copy.append(why)
    const stamp = markedLine(card)
    if (stamp) copy.append(text("div", "nj-when", stamp))
    top.append(copy)
    article.append(top)
    if (state === "missing") article.append(text("div", "nj-missing", "File missing"))
    if (card.note) article.append(text("p", "nj-card-note", card.note))
    const comment = commentLine(card)
    if (comment) article.append(comment)
    const stack = document.createElement("div")
    stack.className = "nj-card-stack"
    if (card.focus != null || card.relax != null || card.movement != null) stack.append(signalMeters(card))
    const pulse = pulseLine(card)
    if (pulse) stack.append(text("p", "nj-pulse", pulse))
    const fit = contactLine(card)
    if (fit) stack.append(text("p", "nj-contact is-off", fit))
    const bands = bandSource(card)
    if (bands) stack.append(bandBars(bands))
    if (stack.childElementCount) article.append(stack)
    return article
  }

  function signalMeters(card) {
    const box = document.createElement("div")
    box.className = "nj-meters"
    if (card.focus != null) box.append(signalMeter("Focused", "nj-focus", "focus", card.focus, true))
    if (card.relax != null) box.append(signalMeter("Relaxed", "nj-relax", "relax", card.relax, true))
    if (card.movement != null) box.append(signalMeter("Moved", "nj-move", "movement", card.movement, false))
    return box
  }

  function signalMeter(label, tone, key, value, midline) {
    const row = document.createElement("div")
    row.className = "nj-meter"
    const name = document.createElement("span")
    name.className = tone
    name.textContent = label
    const bar = document.createElement("div")
    bar.className = "nj-bar"
    const fill = document.createElement("i")
    fill.dataset.bar = key
    const number = Number(value)
    const shown = Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : 0
    fill.style.width = (shown * 100) + "%"
    bar.append(fill)
    if (midline) bar.append(document.createElement("b"))
    const num = document.createElement("em")
    num.textContent = Number.isFinite(number) ? String(Math.round(shown * 100)) : "—"
    row.append(name, bar, num)
    return row
  }

  function bandSource(card) {
    const names = ["Delta", "Theta", "Alpha", "Beta", "Gamma"]
    const colors = {
      Delta: "#7f8c8d",
      Theta: "#5dade2",
      Alpha: "#58d68d",
      Beta: "#f4d03f",
      Gamma: "#e67e22",
    }
    const rows = []
    for (const name of names) {
      const level = bandNumber(card.bandPeaks, name)
      const delta = bandNumber(card.bands, name)
      if (Number.isFinite(level)) {
        rows.push({ name, color: colors[name], shown: Math.max(0, Math.min(1, level)), text: String(Math.round(level * 100)) })
      } else if (Number.isFinite(delta)) {
        const shown = Math.max(0, Math.min(1, (delta + 0.12) / 0.24))
        const text = (delta > 0 ? "+" : "") + delta.toFixed(2)
        rows.push({ name, color: colors[name], shown, text })
      } else {
        rows.push({ name, color: colors[name], shown: 0, text: "—" })
      }
    }
    if (!rows.some(row => row.text !== "—")) return null
    return rows
  }

  function bandNumber(bag, name) {
    if (!bag) return NaN
    if (bag[name] != null) return Number(bag[name])
    const lower = bag[String(name).toLowerCase()]
    return lower == null ? NaN : Number(lower)
  }

  function bandBars(rows) {
    const wrap = document.createElement("div")
    wrap.className = "nj-card-bands"
    const heights = rows.map(row => Math.round(Math.max(0, row.shown) * 120))
    const tallest = Math.max(4, ...heights)
    for (const row of rows) {
      const col = document.createElement("div")
      col.className = "nj-col"
      const vbar = document.createElement("div")
      vbar.className = "nj-vbar"
      vbar.style.height = tallest + "px"
      const fill = document.createElement("i")
      fill.style.height = Math.round(Math.max(0, row.shown) * 120) + "px"
      fill.style.background = row.color
      vbar.append(fill)
      const num = document.createElement("em")
      num.textContent = row.text
      col.append(vbar, num, text("span", null, row.name))
      wrap.append(col)
    }
    return wrap
  }

  function revealCard(scroller, card) {
    const view = scroller.getBoundingClientRect()
    const box = card.getBoundingClientRect()
    if (!(view.height > 0)) return
    if (box.height >= view.height) {
      scroller.scrollTop += box.top - view.top
      return
    }
    if (box.top < view.top) scroller.scrollTop += box.top - view.top
    else if (box.bottom > view.bottom) scroller.scrollTop += box.bottom - view.bottom
  }

  function scoreShot(card) {
    const shot = document.createElement("span")
    shot.className = "nj-hist-shot"
    if (card && typeof card.image === "string" && card.image) {
      const img = document.createElement("img")
      img.alt = ""
      img.src = card.image
      shot.append(img)
    }
    const mark = document.createElement("b")
    mark.textContent = !card || card.score == null ? "–" : String(card.score)
    shot.append(mark)
    return shot
  }

  function historyRow(card, open) {
    const row = document.createElement("button")
    row.type = "button"
    row.className = "nj-hist"
    if (open) row.classList.add("is-open")
    if (linkState(card) === "missing") row.classList.add("is-missing")
    const title = document.createElement("span")
    title.textContent = card.title || "Untitled"
    const when = document.createElement("time")
    when.textContent = dateLabel(card.savedAt)
    row.append(scoreShot(card), title, when)
    row.addEventListener("click", () => {
      shownId = card.id
      finishRev++
      paintFinish()
    })
    return row
  }

  const openComments = new Set()

  function commentPreview(line) {
    const first = String(line).split("\n")[0].trim()
    const limit = 46
    let cut = first
    if (first.length > limit) {
      cut = first.slice(0, limit)
      const space = cut.lastIndexOf(" ")
      if (space > 24) cut = cut.slice(0, space)
      cut = cut.trimEnd()
    }
    return cut.replace(/[.!?]+$/, "") + "..."
  }

  function commentLine(card) {
    const line = card.customComment || card.defaultComment || ""
    if (!line) return null
    if (line.length <= 48 && line.indexOf("\n") < 0) return text("p", "nj-comment", line)
    const roll = document.createElement("details")
    roll.className = "nj-comment-roll"
    roll.open = openComments.has(card.id)
    const summary = document.createElement("summary")
    const showSummary = () => {
      summary.textContent = roll.open ? line : commentPreview(line)
      summary.classList.toggle("is-open", roll.open)
    }
    showSummary()
    roll.append(summary)
    roll.addEventListener("toggle", () => {
      if (roll.open) openComments.add(card.id)
      else openComments.delete(card.id)
      showSummary()
    })
    return roll
  }

  let cardWrite = Promise.resolve()
  let cardWrites = 0
  let dumpQueued = null

  function enqueueCards(mutate) {
    if (stopped) return Promise.resolve(false)
    if (!mutate && dumpQueued) return dumpQueued
    cardWrites++
    let run
    run = cardWrite.then(() => {
      if (dumpQueued === run) dumpQueued = null
      return commitCards(mutate)
    }).finally(() => { cardWrites-- })
    cardWrite = run.then(() => {}, () => {})
    if (!mutate) dumpQueued = run
    return run
  }

  async function commitCards(mutate) {
    if (stopped) return false
    try {
      if (mutate && mutate() === false) return false
      if (stopped) return false
      await ctx.storage.set(CARD_KEY, cards.filter(item => item))
      return true
    } catch (error) {
      ctx.log(error)
      return false
    }
  }

  function saveCards() {
    return enqueueCards()
  }

  async function keepArchive() {
    const previousCards = cards
    const previousBin = bin
    const trimmed = finish.trimArchive(cards, bin)
    const binChanged = trimmed.bin.length !== bin.length
    cards = trimmed.cards
    bin = trimmed.bin
    if (binChanged && !(await saveBin(bin))) {
      cards = previousCards
      bin = previousBin
      return false
    }
    if (await saveCards()) return true
    cards = previousCards
    bin = previousBin
    if (binChanged) await saveBin(previousBin)
    return false
  }

  function finishSummary(card) {
    return {
      id: card.id,
      title: card.title || "",
      libraryId: card.libraryId || null,
      path: card.path || null,
      videoTime: card.videoTime,
      unix: card.unix,
      savedAt: card.savedAt,
      score: card.score,
      defaultComment: card.defaultComment || "",
      customComment: card.customComment || "",
    }
  }

  function finishRecord(card) {
    const copy = cloneData(card) || {}
    delete copy.image
    finish.currentNames(copy)
    return copy
  }

  async function setFinishComment(id, comment) {
    const next = comment == null || comment === "" ? null : String(comment)
    let card = null
    let previous
    const saved = await enqueueCards(() => {
      card = cards.find(item => item && String(item.id) === String(id)) || null
      if (!card) return false
      previous = card.customComment
      card.customComment = next
    })
    if (!card) return { ok: false, error: "No finish card with that id." }
    if (!saved) {
      if (card.customComment === next) {
        card.customComment = previous
        finishRev++
        paintFinish()
      }
      return { ok: false, error: "The comment could not be saved." }
    }
    finishRev++
    paintFinish()
    return { ok: true, card: finishSummary(card) }
  }

  function onFinishComment(event) {
    const detail = event && event.detail
    if (!detail) return
    setFinishComment(detail.id, detail.customComment)
  }

  function onFinishScore(event) {
    const detail = event && event.detail
    if (!detail) return
    setFinishScore(detail.id, detail.score)
  }

  async function setFinishScore(id, score) {
    const number = Math.round(Number(score))
    if (!Number.isFinite(number) || number < 1 || number > 10) {
      return { ok: false, error: "Score must be from 1 to 10." }
    }
    let card = null
    let previous = null
    let nextLine = null
    const saved = await enqueueCards(() => {
      card = cards.find(item => item && String(item.id) === String(id)) || null
      if (!card) return false
      previous = { score: card.score, adjusted: card.adjusted, defaultComment: card.defaultComment }
      nextLine = finish.phraseFor(number)
      card.score = number
      card.adjusted = true
      card.defaultComment = nextLine
    })
    if (!card) return { ok: false, error: "No finish card with that id." }
    if (!saved) {
      if (previous && card.score === number && card.adjusted === true && card.defaultComment === nextLine) {
        card.score = previous.score
        card.adjusted = previous.adjusted
        card.defaultComment = previous.defaultComment
        finishRev++
        paintFinish()
      }
      return { ok: false, error: "The score could not be saved." }
    }
    finishRev++
    paintFinish()
    noteScore(card.score)
    return { ok: true, card: finishSummary(card) }
  }

  function publishFinishApi() {
    const api = {
      cards() {
        return cards.map(finishSummary)
      },
      card(id) {
        const card = cards.find(item => item && String(item.id) === String(id))
        return card ? finishRecord(card) : null
      },
      latest() {
        const card = cards.find(item => item) || null
        return card ? finishRecord(card) : null
      },
      setCustomComment(id, comment) {
        return setFinishComment(id, comment)
      },
      setScore(id, score) {
        return setFinishScore(id, score)
      },
      controlIsOn() {
        return !!ctx.settings.get("intensity")
      },
      setControl,
    }
    globalThis.neurojack = api
  }

  function cloneData(value) {
    if (value == null) return null
    try { return JSON.parse(JSON.stringify(value)) } catch (error) { return null }
  }

  function pulseLine(card) {
    if (card.heart == null) return ""
    let line = "Pulse at orgasm was " + Math.round(card.heart)
    if (card.rise != null) {
      const rise = Math.round(card.rise)
      line += rise < 0 ? ", down " + Math.abs(rise) : ", up " + rise
      line += " from baseline"
    }
    return line
  }

  function contactLine(card) {
    if (!card) return ""
    const off = card.contactOn != null ? card.contactOn === false : card.contact != null && Number(card.contact) < 0.5
    return off ? "Electrodes came off" : ""
  }

  function linkState(card) {
    if (!card.libraryId || missingIds.has(card.libraryId)) return "missing"
    if (libraryFresh && !library.some(video => video && video.id === card.libraryId)) return "missing"
    return "play"
  }

  async function openAt(card) {
    if (!card.libraryId) return
    try {
      const list = await ctx.library.list()
      if (Array.isArray(list)) {
        library = list
        libraryFresh = true
      }
    } catch (error) {
      ctx.log(error)
    }
    if (!library.some(video => video && video.id === card.libraryId)) {
      missingIds.add(card.libraryId)
      finishRev++
      paintFinish()
      return
    }
    const mark = Number(card.videoTime)
    const at = Number.isFinite(mark) ? Math.max(0, mark - 4) : mark
    let state = null
    try { state = ctx.player.state() } catch (error) { ctx.log(error) }
    if (!playingThis(state, card)) {
      try {
        const ok = await ctx.playback.play(card.libraryId)
        if (!ok) {
          missingIds.add(card.libraryId)
          finishRev++
          paintFinish()
          return
        }
      } catch (error) {
        ctx.log(error)
        return
      }
    }
    if (!Number.isFinite(at)) return
    const started = Date.now()
    while (Date.now() - started < 4000) {
      try { state = ctx.player.state() } catch (error) { ctx.log(error) }
      const duration = state && Number(state.duration)
      if (playingThis(state, card) && duration > 0) {
        try {
          if (ctx.player.seek(at) !== false) {
            await wait(80)
            let clock = null
            try { clock = ctx.player.clock() } catch (error) { ctx.log(error) }
            if (Number.isFinite(clock) && Math.abs(clock - at) < 1.25) return
          }
        } catch (error) {
          ctx.log(error)
        }
      }
      await wait(100)
    }
  }

  function playingThis(state, card) {
    if (!state || !state.title || !card) return false
    if (state.title === card.title) return true
    if (card.path && fileName(card.path) === state.title) return true
    const hit = matchVideo(library, state.title)
    return !!(hit && card.libraryId && hit.id === card.libraryId)
  }

  function heartFromHistory(eventReply, baseReply) {
    const samples = []
    add(eventReply)
    add(baseReply)
    return samples
    function add(reply) {
      if (!reply || !reply.t || !reply.heart_rate) return
      const count = Math.min(reply.t.length, reply.heart_rate.length)
      for (let i = 0; i < count; i++) {
        if (reply.heart_rate[i] == null) continue
        const unix = Number(reply.t[i])
        const bpm = Number(reply.heart_rate[i])
        if (Number.isFinite(unix) && Number.isFinite(bpm)) samples.push({ unix, bpm })
      }
    }
  }

  function askHistory(series, at) {
    if (!link || link.closed) return Promise.reject(new Error("radio is not connected"))
    return new Promise((resolve, reject) => {
      const job = { series, at, resolve, reject, timer: null }
      job.timer = setTimeout(() => {
        const index = pending.indexOf(job)
        if (index >= 0) pending.splice(index, 1)
        reject(new Error("history timed out"))
      }, 4000)
      pending.push(job)
      try {
        link.send(JSON.stringify({ cmd: "history", series, at, seconds: finish.WINDOW_SECONDS }) + "\n")
      } catch (error) {
        clearTimeout(job.timer)
        const index = pending.indexOf(job)
        if (index >= 0) pending.splice(index, 1)
        reject(error)
      }
    })
  }

  function settleHistory(msg) {
    const at = Number(msg.at)
    const index = pending.findIndex(job => job.series === msg.series && Number.isFinite(at) && Math.abs(job.at - at) < 1e-3)
    if (index < 0) return
    const job = pending.splice(index, 1)[0]
    clearTimeout(job.timer)
    if (msg.error) job.reject(new Error(String(msg.error)))
    else job.resolve(msg)
  }

  function failPending(error) {
    for (const job of pending.splice(0)) {
      clearTimeout(job.timer)
      job.reject(error)
    }
  }

  function takeLine(line) {
    const textLine = line.replace(/\r$/, "")
    if (!textLine) return
    let msg
    try { msg = JSON.parse(textLine) } catch (error) { ctx.log(error); return }
    if (!msg || typeof msg !== "object") return
    if (msg.cmd === "history") {
      settleHistory(msg)
      return
    }
    if (typeof msg.state === "string") {
      frame = msg
      noteLive()
    }
  }

  async function connect() {
    if (!ctx.net.socketAvailable || stopped || connecting) return
    if (link && !link.closed) return
    connecting = true
    let socket = null
    try {
      socket = await ctx.net.socket({ host: HOST, port: PORT })
      if (stopped || (link && !link.closed)) {
        socket.close()
        return
      }
      link = socket
      buffer = ""
      socket.onData((bytes) => {
        if (link !== socket) return
        buffer += decoder.decode(bytes)
        let cut = buffer.indexOf("\n")
        while (cut >= 0) {
          const line = buffer.slice(0, cut)
          buffer = buffer.slice(cut + 1)
          if (line) takeLine(line)
          cut = buffer.indexOf("\n")
        }
        paint()
      })
      socket.onClose(() => {
        if (link !== socket) return
        failPending(new Error("radio closed"))
        link = null
        frame = { state: "disconnected", reason: "Radio is not running", contact: 0 }
        paint()
      })
    } catch (error) {
      if (socket && link !== socket) {
        try { socket.close() } catch (closeError) { ctx.log(closeError) }
      }
      if (!link || link.closed) link = null
    } finally {
      connecting = false
    }
  }

  function floatAlpha(value) {
    const number = Number(value)
    if (!Number.isFinite(number)) return FLOAT_ALPHA
    return Math.max(0.15, Math.min(1, Math.round(number * 100) / 100))
  }

  function transparencyOf(alpha) {
    return Math.round((1 - floatAlpha(alpha)) * 100)
  }

  function applyFloatAlpha() {
    if (!floatEl) return
    floatEl.style.setProperty("--nj-alpha", String(floatAlpha(floatPlace.alpha)))
  }

  function placeFloat() {
    if (!floatEl) return
    const pad = 8
    applyFloatAlpha()
    floatEl.style.width = FLOAT_W + "px"
    floatEl.style.height = ""
    const w = Math.round(FLOAT_W * FLOAT_SCALE)
    const h = Math.round((floatEl.offsetHeight || 1) * FLOAT_SCALE)
    const x = Math.min(Math.max(pad, floatPlace.x), Math.max(pad, window.innerWidth - w - pad))
    const y = Math.min(Math.max(pad, floatPlace.y), Math.max(pad, window.innerHeight - h - pad))
    floatPlace.x = x
    floatPlace.y = y
    floatEl.style.left = x + "px"
    floatEl.style.top = y + "px"
  }

  function saveFloat() {
    ctx.storage.set(FLOAT_KEY, {
      x: floatPlace.x,
      y: floatPlace.y,
      open: !!floatEl,
      alpha: floatAlpha(floatPlace.alpha),
    }).catch(error => ctx.log(error))
  }

  async function loadFloat() {
    try {
      const saved = await ctx.storage.get(FLOAT_KEY)
      if (saved && typeof saved === "object") {
        if (Number.isFinite(saved.x)) floatPlace.x = saved.x
        if (Number.isFinite(saved.y)) floatPlace.y = saved.y
        floatPlace.open = !!saved.open
        if (Number.isFinite(saved.alpha)) floatPlace.alpha = floatAlpha(saved.alpha)
      }
    } catch (error) {
      ctx.log(error)
    }
    if (floatPlace.open) openFloat()
  }

  function openFloat() {
    if (floatEl || stopped) return
    const box = document.createElement("div")
    box.className = "nj-float"
    box.setAttribute("role", "dialog")
    box.setAttribute("aria-label", "NeuroJack")
    box.innerHTML = `
      <header class="nj-float-bar">
        <span class="nj-float-mark">${PANEL_ICON}</span>
        <span class="nj-float-title">NeuroJack</span>
        <input class="nj-float-clear" type="range" min="0" max="85" step="1" value="${transparencyOf(floatPlace.alpha)}" aria-label="Transparency">
        <button type="button" class="nj-float-close" aria-label="Close">×</button>
      </header>
      <div class="nj">${liveMarkup(true)}</div>`
    document.body.append(box)
    bindLive(box.querySelector(".nj"))
    box.querySelector(".nj-float-close").addEventListener("click", () => closeFloat())
    const clear = box.querySelector(".nj-float-clear")
    const showTransparency = () => {
      clear.setAttribute("aria-valuetext", clear.value + " percent")
    }
    showTransparency()
    clear.addEventListener("input", () => {
      floatPlace.alpha = floatAlpha(1 - Number(clear.value) / 100)
      showTransparency()
      applyFloatAlpha()
    })
    clear.addEventListener("change", () => saveFloat())
    box.querySelector(".nj-float-bar").addEventListener("pointerdown", event => dragFloat(event))
    floatEl = box
    placeFloat()
    paint()
    placeFloat()
    saveFloat()
  }

  function closeFloat() {
    if (!floatEl) return
    const live = floatEl.querySelector(".nj")
    if (live) liveRoots.delete(live)
    floatEl.remove()
    floatEl = null
    saveFloat()
    paint()
  }

  function dragFloat(event) {
    if (event.button !== 0 || event.target.closest("button, input")) return
    event.preventDefault()
    const startX = event.clientX
    const startY = event.clientY
    const originX = floatPlace.x
    const originY = floatPlace.y
    const move = ev => {
      floatPlace.x = originX + ev.clientX - startX
      floatPlace.y = originY + ev.clientY - startY
      placeFloat()
    }
    const up = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      saveFloat()
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  return () => {
    stopped = true
    if (typeof stopEdgeWatch === "function") stopEdgeWatch()
    configObserver.disconnect()
    if (configFrame) cancelAnimationFrame(configFrame)
    window.removeEventListener("pointerup", endConfigDrag)
    const configHost = document.querySelector(".nj-set")
    if (configHost) configHost.remove()
    window.removeEventListener("resize", placeFloat)
    if (floatEl) {
      const live = floatEl.querySelector(".nj")
      if (live) liveRoots.delete(live)
      floatEl.remove()
      floatEl = null
    }
    if (titlePop) {
      titlePop.remove()
      titlePop = null
    }
    clearInterval(timer)
    clearInterval(playTimer)
    window.removeEventListener("neurojack-set-custom-comment", onFinishComment)
    window.removeEventListener("neurojack-set-score", onFinishScore)
    if (globalThis.neurojack) delete globalThis.neurojack
    failPending(new Error("plugin stopped"))
    if (provider) provider.close()
    if (link) link.close()
  }
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function matchVideo(list, fileTitle) {
  if (!fileTitle || !list) return null
  return list.find(video => video && video.id === fileTitle)
    || list.find(video => video && fileName(video.path) === fileTitle)
    || null
}

function fileName(path) {
  if (!path) return ""
  const parts = String(path).split(/[\\/]/)
  return parts[parts.length - 1] || ""
}

function markedLine(card) {
  const number = Number(card.savedAt)
  if (!Number.isFinite(number)) return ""
  const date = new Date(number)
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
  const day = date.toLocaleDateString([], { month: "numeric", day: "numeric", year: "numeric" })
  return "Marked at " + time + " . " + day
}

function dateLabel(ms) {
  const number = Number(ms)
  if (!Number.isFinite(number)) return ""
  return new Date(number).toLocaleDateString([], { month: "numeric", day: "numeric", year: "numeric" })
}

function clockLabel(seconds) {
  const number = Number(seconds)
  if (!Number.isFinite(number)) return ""
  const total = Math.max(0, Math.round(number))
  const minutes = Math.floor(total / 60)
  const remain = total % 60
  return minutes + ":" + String(remain).padStart(2, "0")
}

function text(tag, className, value) {
  const node = document.createElement(tag)
  if (className) node.className = className
  node.textContent = value
  return node
}
