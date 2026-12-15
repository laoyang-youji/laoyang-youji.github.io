// 首页 · 老杨足迹地图的交互：中国 / 世界切换、年份筛选、缩放拖动、悬停提示、点击展开行程卡片。
//
// Quartz 是无刷新跳转：每次 "nav" 事件（含第一次打开）都在当前页面里重新找地图并初始化；
// 所有事件监听都登记到 window.addCleanup，离开首页时自动解除，来回跳转不会重复绑定。

type AtTrip = { t: string; y: number; h: string; r: string; n: number; p: string }
type AtPin = {
  id: string
  label: string
  name: string
  prov?: string
  places: string[]
  trips: number[]
  years: number[]
  x: number
  y: number
  china?: boolean
  countries?: string[]
}
type AtData = {
  trips: AtTrip[]
  cn: AtPin[]
  world: AtPin[]
  recorded: string[]
  countryNames: Record<string, string>
  defaultPin?: string
  reviewHref: string
}
type AtMode = "china" | "world"
type AtSel = { kind: "pin"; id: string } | { kind: "prov"; name: string } | null
type AtZoom = { s: number; cx: number; cy: number }

const escHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

const clamp = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)))

const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

function setupAtlas() {
  const root = document.querySelector<HTMLElement>(".sh-atlas")
  if (!root || root.dataset.ready === "1") return
  const dataEl = root.querySelector(".sh-atlas-data")
  if (!dataEl?.textContent) return
  let D: AtData
  try {
    D = JSON.parse(dataEl.textContent)
  } catch {
    return
  }
  root.dataset.ready = "1"

  const stage = root.querySelector<HTMLElement>(".sh-atlas-stage")!
  const tip = root.querySelector<HTMLElement>(".sh-atlas-tooltip")!
  const drawer = root.querySelector<HTMLElement>(".sh-atlas-drawer")!
  const svgs: Partial<Record<AtMode, SVGSVGElement>> = {
    china: root.querySelector<SVGSVGElement>('svg[data-map="china"]') ?? undefined,
  }
  const cleanups: (() => void)[] = []
  const on = <K extends keyof HTMLElementEventMap>(
    el: EventTarget,
    type: K | string,
    fn: (e: any) => void,
    opts?: AddEventListenerOptions,
  ) => {
    el.addEventListener(type, fn, opts)
    cleanups.push(() => el.removeEventListener(type, fn, opts))
  }

  const baseVB = (svg: SVGSVGElement) => (svg.dataset.viewbox ?? "0 0 800 600").split(/\s+/).map(Number)
  const zoomFor = (svg: SVGSVGElement): AtZoom => {
    const [x, y, w, h] = baseVB(svg)
    return { s: 1, cx: x + w / 2, cy: y + h / 2 }
  }
  const state = {
    mode: "china" as AtMode,
    year: "all",
    sel: null as AtSel,
    zoom: {} as Partial<Record<AtMode, AtZoom>>,
  }
  if (svgs.china) state.zoom.china = zoomFor(svgs.china)

  const pinsOf = (mode: AtMode) => (mode === "china" ? D.cn : D.world)
  const findPin = (id: string) => D.cn.find((p) => p.id === id) ?? D.world.find((p) => p.id === id)
  const modeOfPin = (id: string): AtMode => (D.cn.some((p) => p.id === id) ? "china" : "world")
  const yearOk = (years: string | null | undefined) =>
    state.year === "all" || (years ?? "").split(" ").includes(state.year)

  // ---------- 视图（缩放 / 平移，用 viewBox 实现，线条和图钉始终清晰）
  let anim = 0
  function currentVB(svg: SVGSVGElement) {
    const v = svg.viewBox.baseVal
    return v && v.width ? [v.x, v.y, v.width, v.height] : baseVB(svg)
  }
  function pinScale(svg: SVGSVGElement, vbw: number) {
    const cw = svg.clientWidth || svg.getBoundingClientRect().width || 1
    const z = state.zoom[state.mode]
    svg.style.setProperty("--sh-pin-scale", (vbw / cw).toFixed(4))
    svg.classList.toggle("is-compact", cw < 520 && (z?.s ?? 1) < 1.6)
    svg.classList.toggle("is-zoomed", (z?.s ?? 1) > 1.01)
  }
  function applyView(animate = true) {
    const svg = svgs[state.mode]
    const z = state.zoom[state.mode]
    if (!svg || !z) return
    const [bx, by, bw, bh] = baseVB(svg)
    const w = bw / z.s
    const h = bh / z.s
    z.cx = clamp(z.cx, bx + w / 2, bx + bw - w / 2)
    z.cy = clamp(z.cy, by + h / 2, by + bh - h / 2)
    const to = [z.cx - w / 2, z.cy - h / 2, w, h]
    const from = currentVB(svg)
    cancelAnimationFrame(anim)
    if (!animate || reduceMotion()) {
      svg.setAttribute("viewBox", to.map((n) => n.toFixed(2)).join(" "))
      pinScale(svg, to[2])
      return
    }
    const t0 = performance.now()
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 240)
      const e = 1 - Math.pow(1 - k, 3)
      const v = from.map((f, i) => f + (to[i] - f) * e)
      svg.setAttribute("viewBox", v.map((n) => n.toFixed(2)).join(" "))
      pinScale(svg, v[2])
      if (k < 1) anim = requestAnimationFrame(tick)
    }
    anim = requestAnimationFrame(tick)
  }
  function zoom(dir: "in" | "out" | "reset") {
    const svg = svgs[state.mode]
    const z = state.zoom[state.mode]
    if (!svg || !z) return
    if (dir === "reset") {
      Object.assign(z, zoomFor(svg))
    } else {
      const next = dir === "in" ? z.s * 1.6 : z.s / 1.6
      if (dir === "in" && state.sel?.kind === "pin" && modeOfPin(state.sel.id) === state.mode && z.s < 1.01) {
        const p = findPin(state.sel.id)
        if (p) {
          z.cx = p.x
          z.cy = p.y
        }
      }
      z.s = Math.min(5, Math.max(1, next))
    }
    applyView(true)
  }

  // ---------- 年份筛选
  function applyYear() {
    root.dataset.year = state.year
    const ys = root.querySelector<HTMLSelectElement>(".sh-year-select select")
    if (ys && ys.value !== state.year) ys.value = state.year
    root.querySelectorAll<HTMLElement>(".sh-chip").forEach((c) => {
      const active = c.dataset.year === state.year
      c.classList.toggle("is-active", active)
      c.setAttribute("aria-pressed", active ? "true" : "false")
    })
    for (const svg of Object.values(svgs)) {
      if (!svg) continue
      svg.querySelectorAll<SVGElement>("[data-pin]").forEach((g) => {
        g.classList.toggle("is-off", !g.classList.contains("sh-pin-home") && !yearOk(g.getAttribute("data-years")))
      })
      svg.querySelectorAll<SVGElement>(".sh-arc").forEach((a) => a.classList.toggle("is-off", !yearOk(a.getAttribute("data-years"))))
      svg.querySelectorAll<SVGElement>(".sh-prov").forEach((p) => {
        p.classList.toggle("is-off", state.year !== "all" && !yearOk(p.getAttribute("data-years")))
      })
    }
    renderDrawer()
  }

  // ---------- 选中
  function highlight() {
    const sel = state.sel
    const pin = sel?.kind === "pin" ? findPin(sel.id) : undefined
    const prov = sel?.kind === "prov" ? sel.name : pin?.prov
    const countries = new Set(pin?.countries ?? [])
    for (const svg of Object.values(svgs)) {
      if (!svg) continue
      svg.querySelectorAll<SVGElement>("[data-pin]").forEach((g) =>
        g.classList.toggle("is-active", !!pin && g.getAttribute("data-pin") === pin.id),
      )
      svg.querySelectorAll<SVGElement>(".sh-prov").forEach((p) =>
        p.classList.toggle("is-selected", !!prov && p.getAttribute("data-prov") === prov),
      )
      svg.querySelectorAll<SVGElement>(".sh-land[data-country]").forEach((l) =>
        l.classList.toggle("is-selected", !pin?.china && countries.has(l.getAttribute("data-country") ?? "")),
      )
    }
  }
  function select(sel: AtSel, opts: { scroll?: boolean } = {}) {
    if (sel?.kind === "prov") {
      const pin = D.cn.find((p) => p.prov === sel.name && !p.id.endsWith("西沙")) ?? D.cn.find((p) => p.prov === sel.name)
      if (pin) sel = { kind: "pin", id: pin.id }
    }
    if (sel?.kind === "pin") {
      const m = modeOfPin(sel.id)
      if (m !== state.mode) switchMode(m, false)
    }
    state.sel = sel
    highlight()
    renderDrawer()
    if (opts.scroll) root.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" })
  }

  // ---------- 下方的行程卡片
  function card(i: number) {
    const t = D.trips[i]
    return (
      `<a class="sh-trip-card" href="${escHtml(t.h)}">` +
      `<span class="sh-trip-top"><span class="sh-trip-title">${escHtml(t.t)}</span><span class="sh-trip-year">${t.y}</span></span>` +
      `<span class="sh-trip-places">${escHtml(t.p)}</span>` +
      `<span class="sh-trip-foot"><span>${escHtml(t.r)}${t.n ? ` · ${t.n} 篇` : ""}</span><span class="sh-trip-go">阅读 →</span></span>` +
      `</a>`
    )
  }
  function renderDrawer() {
    const sel = state.sel
    if (!sel) {
      drawer.innerHTML = `<p class="sh-drawer-hint">点击地图上的省份或橘红图钉，这里会列出对应的游记。</p>`
      return
    }
    if (sel.kind === "prov") {
      drawer.innerHTML =
        `<div class="sh-drawer-head"><div class="sh-drawer-place">${escHtml(sel.name)}<span class="sh-drawer-badge is-soft">早年已打卡</span></div></div>` +
        `<p class="sh-drawer-note">2016 年 8 月，老杨走完了全国 34 个省级行政区（最后一站是吉林）。这里暂时没有收录对应的游记，` +
        `点地图上的橘红图钉，可以读到 2016–2026 年的行程。<a href="${escHtml(D.reviewHref)}">读 2016 年岁末盘点 →</a></p>`
      return
    }
    const pin = findPin(sel.id)
    if (!pin) return
    if (pin.china) {
      const total = D.trips.filter((t) => state.year === "all" || String(t.y) === state.year).length
      drawer.innerHTML =
        `<div class="sh-drawer-head"><div class="sh-drawer-place">中国 · 34 个省级行政区</div>` +
        `<span class="sh-drawer-badge">2016—2026</span></div>` +
        `<p class="sh-drawer-note">十年间的国内行程都标在中国地图上${state.year === "all" ? `，本站共收录 ${D.trips.length} 程` : `；${state.year} 年共 ${total} 程`}。` +
        `<button type="button" class="sh-link-btn" data-sh-mode="china">切换到中国足迹地图 →</button></p>`
      return
    }
    let list = [...pin.trips].sort((a, b) => b - a)
    const filtered = list.filter((i) => state.year === "all" || String(D.trips[i].y) === state.year)
    const note = filtered.length === 0 && state.year !== "all" ? `<p class="sh-drawer-note">${state.year} 年没有到过这里，下面是这里的全部行程。</p>` : ""
    if (filtered.length) list = filtered
    const placeNames = pin.places.length
      ? `<small>${escHtml(pin.places.slice(0, 8).join(" · "))}${pin.places.length > 8 ? " …" : ""}</small>`
      : ""
    drawer.innerHTML =
      `<div class="sh-drawer-head"><div class="sh-drawer-place">${escHtml(pin.prov ?? pin.name.split(" · ")[0])}${placeNames}</div>` +
      `<span class="sh-drawer-badge">${pin.years.join(" / ")}</span></div>` +
      note +
      `<div class="sh-trip-grid">${list.map(card).join("")}</div>`
  }

  // ---------- 中国 / 世界
  function ensureWorld() {
    if (svgs.world) return svgs.world
    const tpl = root.querySelector<HTMLTemplateElement>("template.sh-world-template")
    const node = tpl?.content.firstElementChild?.cloneNode(true) as SVGSVGElement | undefined
    if (!node || !tpl) return undefined
    tpl.parentNode!.insertBefore(node, tpl)
    svgs.world = node
    state.zoom.world = zoomFor(node)
    return node
  }
  function switchMode(mode: AtMode, pickDefault = true) {
    if (mode === "world" && !ensureWorld()) return
    state.mode = mode
    root.dataset.mode = mode
    for (const [m, svg] of Object.entries(svgs)) svg?.classList.toggle("is-hidden", m !== mode)
    root.querySelectorAll<HTMLElement>(".sh-atlas-legend").forEach((l) => (l.hidden = l.dataset.for !== mode))
    root.querySelectorAll<HTMLElement>(".sh-atlas-tab").forEach((t) => {
      const active = t.dataset.mode === mode
      t.classList.toggle("is-active", active)
      t.setAttribute("aria-selected", active ? "true" : "false")
    })
    hideTip()
    applyYear()
    applyView(false)
    if (pickDefault) {
      const cur = state.sel
      const inMode = cur?.kind === "pin" ? modeOfPin(cur.id) === mode : mode === "china" && cur?.kind === "prov"
      if (!inMode) {
        const pins = pinsOf(mode).filter((p) => !p.china)
        const id = mode === "china" ? D.defaultPin : (pins.find((p) => p.id === "w-spain") ?? pins[0])?.id
        state.sel = id ? { kind: "pin", id } : null
        highlight()
        renderDrawer()
      }
    }
  }

  // ---------- 悬停提示（鼠标）
  function hideTip() {
    tip.classList.remove("is-visible")
  }
  function showTip(e: PointerEvent, html: string) {
    if (tip.dataset.html !== html) {
      tip.innerHTML = html
      tip.dataset.html = html
    }
    const r = stage.getBoundingClientRect()
    const w = tip.offsetWidth
    const h = tip.offsetHeight
    // 不让提示框超出地图边缘：左右夹住，太靠上时显示在指针下方
    const x = clamp(e.clientX - r.left, w / 2 + 6, r.width - w / 2 - 6)
    const y = e.clientY - r.top
    tip.classList.toggle("is-below", y < h + 18)
    tip.style.left = `${x}px`
    tip.style.top = `${y}px`
    tip.classList.add("is-visible")
  }
  on(stage, "pointermove", (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || drag) return
    const t = e.target as Element
    const g = t.closest?.("[data-pin]")
    if (g) {
      const p = findPin(g.getAttribute("data-pin") ?? "")
      if (!p) return hideTip()
      const n = p.trips.length
      showTip(
        e,
        `<strong>${escHtml(p.china ? "中国" : (p.prov ?? p.name))}</strong>` +
          `<span>${p.years.join("、")}${n ? ` · ${n} 程` : ""}（点击展开）</span>`,
      )
      return
    }
    const pv = t.closest?.(".sh-prov")
    if (pv) {
      const name = pv.getAttribute("data-prov") ?? ""
      const ys = pv.getAttribute("data-years")
      showTip(e, `<strong>${escHtml(name)}</strong><span>${ys ? `${ys.split(" ").join("、")}（点击查看行程）` : "早年已打卡"}</span>`)
      return
    }
    const land = t.closest?.(".sh-land.is-visited, .sh-land.is-transit")
    if (land) {
      const c = land.getAttribute("data-country") ?? ""
      const cn = D.countryNames[c] ?? c
      showTip(e, `<strong>${escHtml(cn)}</strong><span>${land.classList.contains("is-transit") ? "途经" : "点击查看行程"}</span>`)
      return
    }
    hideTip()
  })
  on(stage, "pointerleave", hideTip)

  // ---------- 拖动平移（放大后）
  let drag: { x: number; y: number; cx: number; cy: number; upp: number; id: number } | null = null
  let dragMoved = false
  on(stage, "pointerdown", (e: PointerEvent) => {
    const svg = svgs[state.mode]
    const z = state.zoom[state.mode]
    if (!svg || !z || z.s <= 1.01 || !svg.contains(e.target as Node)) return
    const vb = currentVB(svg)
    drag = { x: e.clientX, y: e.clientY, cx: z.cx, cy: z.cy, upp: vb[2] / (svg.clientWidth || 1), id: e.pointerId }
    dragMoved = false
  })
  on(stage, "pointermove", (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return
    const dx = e.clientX - drag.x
    const dy = e.clientY - drag.y
    if (!dragMoved && Math.hypot(dx, dy) < 5) return
    if (!dragMoved) {
      dragMoved = true
      try {
        svgs[state.mode]?.setPointerCapture(e.pointerId)
      } catch {
        // 某些浏览器不支持，忽略
      }
    }
    const z = state.zoom[state.mode]!
    z.cx = drag.cx - dx * drag.upp
    z.cy = drag.cy - dy * drag.upp
    applyView(false)
  })
  const endDrag = () => {
    drag = null
    if (dragMoved) setTimeout(() => (dragMoved = false), 0)
  }
  on(stage, "pointerup", endDrag)
  on(stage, "pointercancel", endDrag)

  // ---------- 切换年份（年份按钮和手机上的下拉选择共用）
  function setYear(year: string) {
    state.year = year
    const sel = state.sel
    // 当前选中的地方在这一年没去过，就换成这一年第一个去过的地方
    if (state.year !== "all" && sel?.kind === "pin") {
      const p = findPin(sel.id)
      if (p && !p.china && !p.years.map(String).includes(state.year)) {
        const alt = pinsOf(state.mode).find((q) => !q.china && q.years.map(String).includes(state.year))
        if (alt) state.sel = { kind: "pin", id: alt.id }
      }
    }
    highlight()
    applyYear()
  }
  const yearSelect = root.querySelector<HTMLSelectElement>(".sh-year-select select")
  if (yearSelect) on(yearSelect, "change", () => setYear(yearSelect.value))

  // ---------- 点击（事件委托）
  on(root, "click", (e: MouseEvent) => {
    if (dragMoved) {
      e.preventDefault()
      return
    }
    const t = e.target as Element
    const tab = t.closest<HTMLElement>(".sh-atlas-tab")
    if (tab) return switchMode(tab.dataset.mode as AtMode)
    const modeBtn = t.closest<HTMLElement>("[data-sh-mode]")
    if (modeBtn) return switchMode(modeBtn.dataset.shMode as AtMode)
    const chip = t.closest<HTMLElement>(".sh-chip")
    if (chip) return setYear(chip.dataset.year ?? "all")
    const zb = t.closest<HTMLElement>("[data-zoom]")
    if (zb) return zoom(zb.dataset.zoom as "in" | "out" | "reset")
    const g = t.closest("[data-pin]")
    if (g) return select({ kind: "pin", id: g.getAttribute("data-pin") ?? "" })
    const pv = t.closest(".sh-prov")
    if (pv) return select({ kind: "prov", name: pv.getAttribute("data-prov") ?? "" })
    const land = t.closest(".sh-land.is-visited, .sh-land.is-transit, .sh-land.is-home")
    if (land) {
      const c = land.getAttribute("data-country") ?? ""
      const p = D.world.find((q) => (q.countries ?? []).includes(c))
      if (p) select({ kind: "pin", id: p.id })
    }
  })
  on(root, "keydown", (e: KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== " ") return
    const g = (e.target as Element).closest?.("[data-pin]")
    if (!g) return
    e.preventDefault()
    select({ kind: "pin", id: g.getAttribute("data-pin") ?? "" })
  })

  // 右栏“足迹速览”等处的快捷链接：<a data-sh-pin="cn-云南">
  on(document, "click", (e: MouseEvent) => {
    const a = (e.target as Element).closest?.<HTMLElement>("[data-sh-pin]")
    if (!a || root.contains(a)) return
    e.preventDefault()
    select({ kind: "pin", id: a.dataset.shPin ?? "" }, { scroll: true })
  })

  // 尺寸变化时保持图钉大小
  if ("ResizeObserver" in window) {
    const ro = new ResizeObserver(() => {
      const svg = svgs[state.mode]
      if (svg) pinScale(svg, currentVB(svg)[2])
    })
    ro.observe(stage)
    cleanups.push(() => ro.disconnect())
  }

  // ---------- 初始状态：?pin=xxx（从游记页“在足迹地图中定位”过来）或最近一次旅行
  const want = new URLSearchParams(location.search).get("pin")
  const first = want && findPin(want) ? want : D.defaultPin
  if (first && modeOfPin(first) === "world") switchMode("world", false)
  else switchMode("china", false)
  select(first ? { kind: "pin", id: first } : null)

  const w = window as unknown as { addCleanup?: (f: () => void) => void }
  const teardown = () => {
    cancelAnimationFrame(anim)
    cleanups.forEach((f) => f())
    cleanups.length = 0
    root.dataset.ready = ""
  }
  if (typeof w.addCleanup === "function") w.addCleanup(teardown)
}

document.addEventListener("nav", setupAtlas)
