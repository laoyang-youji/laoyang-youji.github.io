// 全屏灯箱：点任意游记照片看大图；← → 或左右滑动切换，Esc / 点空白处 / 下滑 关闭。
//
// 点击用 document 上的“事件委托”，整个页面生命周期只注册一次——Quartz 无刷新跳转后，
// 新页面里的照片自然也能点，不会因为反复绑定而一次点击打开多次。
// 每次 "nav"（以及 "prenav"）时关闭残留的灯箱、重新整理本页可放大的照片。

type ShItem = { src: string; alt: string; title: string }

const st = {
  overlay: null as HTMLDivElement | null,
  items: [] as ShItem[],
  index: 0,
  lastFocus: null as HTMLElement | null,
  touchX: 0,
  touchY: 0,
}

const ZOOMABLE = "article img"

function zoomableImages(): HTMLImageElement[] {
  return Array.from(document.querySelectorAll<HTMLImageElement>(ZOOMABLE)).filter(
    (img) => !img.closest("a") && !img.closest(".sh-nozoom") && img.getAttribute("src"),
  )
}

/** 照片所属那条朋友圈的标题（往上找最近的二、三级标题） */
function titleFor(img: HTMLElement): string {
  let block: Element | null = img.closest(".markdown-preview-view > *") ?? img.closest("p")
  while (block) {
    const h = block.matches("h2, h3") ? block : block.querySelector("h2, h3")
    if (h) return (h.getAttribute("data-heading") ?? h.textContent ?? "").trim()
    block = block.previousElementSibling
  }
  const t = document.querySelector(".sh-headcard h1, h1.article-title")
  return (t?.textContent ?? "").trim()
}

function buildOverlay(): HTMLDivElement {
  const el = document.createElement("div")
  el.className = "sh-lightbox"
  el.setAttribute("role", "dialog")
  el.setAttribute("aria-modal", "true")
  el.setAttribute("aria-label", "照片大图")
  el.tabIndex = -1
  el.innerHTML =
    '<figure class="sh-lightbox-figure"><img class="sh-lightbox-img" alt="" decoding="async">' +
    '<figcaption class="sh-lightbox-cap"><span class="sh-lightbox-title"></span><span class="sh-lightbox-count"></span></figcaption></figure>' +
    '<button type="button" class="sh-lightbox-btn sh-lightbox-close" aria-label="关闭（Esc）" title="关闭（Esc）">×</button>' +
    '<button type="button" class="sh-lightbox-btn sh-lightbox-prev" aria-label="上一张（←）" title="上一张（←）">‹</button>' +
    '<button type="button" class="sh-lightbox-btn sh-lightbox-next" aria-label="下一张（→）" title="下一张（→）">›</button>'
  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement
    if (t.closest(".sh-lightbox-close")) close()
    else if (t.closest(".sh-lightbox-prev")) step(-1)
    else if (t.closest(".sh-lightbox-next")) step(1)
    else if (!t.closest(".sh-lightbox-img")) close()
  })
  el.addEventListener(
    "touchstart",
    (e) => {
      st.touchX = e.touches[0].clientX
      st.touchY = e.touches[0].clientY
    },
    { passive: true },
  )
  el.addEventListener(
    "touchend",
    (e) => {
      const dx = e.changedTouches[0].clientX - st.touchX
      const dy = e.changedTouches[0].clientY - st.touchY
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1)
      else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) close()
    },
    { passive: true },
  )
  return el
}

function render() {
  const o = st.overlay
  const it = st.items[st.index]
  if (!o || !it) return
  const img = o.querySelector<HTMLImageElement>(".sh-lightbox-img")!
  img.classList.add("is-loading")
  img.onload = () => img.classList.remove("is-loading")
  img.src = it.src
  img.alt = it.alt
  o.querySelector(".sh-lightbox-title")!.textContent = it.title
  o.querySelector(".sh-lightbox-count")!.textContent =
    st.items.length > 1 ? `${st.index + 1} / ${st.items.length}` : ""
  o.classList.toggle("is-single", st.items.length < 2)
  // 预先加载前后两张，切换时不用等
  for (const d of [1, -1]) {
    const n = st.items[(st.index + d + st.items.length) % st.items.length]
    if (n) new Image().src = n.src
  }
}

function onKey(e: KeyboardEvent) {
  if (!st.overlay) return
  if (e.key === "Escape") close()
  else if (e.key === "ArrowLeft") step(-1)
  else if (e.key === "ArrowRight") step(1)
  else return
  e.preventDefault()
}

function open(target: HTMLImageElement) {
  const imgs = zoomableImages()
  st.items = imgs.map((img) => ({
    src: img.currentSrc || img.src,
    alt: img.alt,
    title: titleFor(img),
  }))
  st.index = Math.max(0, imgs.indexOf(target))
  st.lastFocus = document.activeElement as HTMLElement | null
  if (!st.overlay || !document.body.contains(st.overlay)) {
    st.overlay = buildOverlay()
    document.body.appendChild(st.overlay)
  }
  document.documentElement.classList.add("sh-lightbox-open")
  document.addEventListener("keydown", onKey)
  render()
  requestAnimationFrame(() => st.overlay?.classList.add("is-open"))
  // 焦点放在对话框本身：读屏能读到“照片大图”，Tab 可进到按钮，但鼠标点开时不会出现焦点框
  st.overlay.focus({ preventScroll: true })
}

function step(d: number) {
  if (st.items.length < 2) return
  st.index = (st.index + d + st.items.length) % st.items.length
  render()
}

function close() {
  document.removeEventListener("keydown", onKey)
  document.documentElement.classList.remove("sh-lightbox-open")
  st.overlay?.remove()
  st.overlay = null
  st.lastFocus?.focus?.({ preventScroll: true })
  st.lastFocus = null
}

const g = window as unknown as { __shLightbox?: boolean }
if (!g.__shLightbox) {
  g.__shLightbox = true
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return
    const img = (e.target as HTMLElement | null)?.closest?.("img")
    if (!img || !img.matches(ZOOMABLE) || img.closest("a") || img.closest(".sh-nozoom")) return
    e.preventDefault()
    open(img as HTMLImageElement)
  })
  document.addEventListener("prenav", close)
}

document.addEventListener("nav", () => {
  close()
  for (const img of zoomableImages()) img.setAttribute("data-sh-zoom", "")
})
