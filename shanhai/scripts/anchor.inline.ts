// 跳到某一篇（#锚点）之后，把目标标题“钉”在屏幕顶部几秒钟。
//
// 照片已经在构建时写好宽高（shanhai/imagesize.ts），不会再把页面撑开；但思源宋体等网页字体
// 加载完成后换字，上方几千行文字的折行会变，目标仍可能被推开一点。这里在跳转后的几秒内，
// 只要页面高度一变就把目标重新对齐；读者一旦自己滑动、点按或按键，就立刻停止，不和读者抢。
//
// 覆盖三种跳转：从别的页面跳过来（那年今日、岁末盘点、搜索等，Quartz 无刷新跳转后的 "nav"）、
// 直接打开带 # 的网址（首次加载也会触发 "nav"），以及本页目录里的跳转（点击同页 # 链接）。

type Pin = { stop: () => void }
const AW = window as unknown as { __shAnchorPin?: Pin; __shAnchor?: boolean }

const PIN_MS = 8000
/** 前几秒再定时复查一次：有的变化（例如上方变高、下方同时变矮）不会改变页面总高度 */
const POLL_MS = 3000

function targetOf(hash: string): HTMLElement | null {
  if (!hash || hash.length < 2) return null
  let id = hash.slice(1)
  try {
    id = decodeURIComponent(id)
  } catch {}
  return document.getElementById(id)
}

/** 目标标题应停的位置：标题的 scroll-margin-top + 页面的 scroll-padding-top（手机顶栏） */
function wantedTop(el: HTMLElement) {
  const m = parseFloat(getComputedStyle(el).scrollMarginTop) || 0
  const p = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0
  return m + p
}

function jumpTo(el: HTMLElement) {
  const root = document.documentElement
  const delta = el.getBoundingClientRect().top - wantedTop(el)
  if (Math.abs(delta) < 2) return
  // 页面设置了平滑滚动；校准时要瞬间到位，不然会追着一个还在动的目标
  const prev = root.style.scrollBehavior
  root.style.scrollBehavior = "auto"
  window.scrollTo(0, window.scrollY + delta)
  root.style.scrollBehavior = prev
}

function pin(el: HTMLElement, alignNow: boolean) {
  AW.__shAnchorPin?.stop()
  let frame = 0
  const realign = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (el.isConnected) jumpTo(el)
    })
  }
  // 页面高度一变（照片、字体、地图等加载完）就重新对齐；ResizeObserver 开始观察时会先回调一次，跳过
  let first = true
  const ro =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(() => {
          if (first) first = false
          else realign()
        })
      : undefined
  ro?.observe(document.body)
  // 定时复查：滚动位置停稳了（平滑滚动已结束）目标却不在原位，就再对齐
  let lastY = window.scrollY
  const started = Date.now()
  const poll = window.setInterval(() => {
    if (Date.now() - started > POLL_MS) return window.clearInterval(poll)
    const y = window.scrollY
    if (Math.abs(y - lastY) < 1 && el.isConnected) jumpTo(el)
    lastY = window.scrollY
  }, 250)

  const evs = ["wheel", "touchstart", "pointerdown", "keydown"] as const
  const stop = () => {
    clearTimeout(timer)
    clearInterval(poll)
    cancelAnimationFrame(frame)
    ro?.disconnect()
    evs.forEach((e) => window.removeEventListener(e, stop, true))
    document.removeEventListener("prenav", stop)
    if (AW.__shAnchorPin === p) AW.__shAnchorPin = undefined
  }
  const p: Pin = { stop }
  AW.__shAnchorPin = p
  // 读者自己动了就停（滚轮、触摸、点按、按键）
  evs.forEach((e) => window.addEventListener(e, stop, { capture: true, passive: true }))
  document.addEventListener("prenav", stop)
  const timer = window.setTimeout(stop, PIN_MS)
  // 网页字体加载完也对齐一次（换字不一定改变总高度）
  document.fonts?.ready.then(() => {
    if (AW.__shAnchorPin === p) realign()
  })
  if (alignNow) realign()
}

// 换页时 Quartz 会先用平滑滚动去找目标，滚到一半页面还在变，最后停在错的位置；
// 换页那一刻临时改成瞬间定位，对齐之后再恢复平滑滚动（本页目录跳转仍然是平滑的）
function onPrenav() {
  document.documentElement.style.scrollBehavior = "auto"
}

function onNav() {
  const el = targetOf(window.location.hash)
  if (el) pin(el, true)
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      document.documentElement.style.scrollBehavior = ""
    }),
  )
}

// 本页目录等同页 # 链接：Quartz 的路由会平滑滚过去，这里等它开始后接管校准
function onClick(e: MouseEvent) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null
  if (!a || !a.hash) return
  const url = new URL(a.href, window.location.href)
  if (url.origin !== window.location.origin || url.pathname !== window.location.pathname) return
  const el = targetOf(url.hash)
  if (el) setTimeout(() => pin(el, false), 0)
}

if (!AW.__shAnchor) {
  AW.__shAnchor = true
  document.addEventListener("prenav", onPrenav)
  document.addEventListener("nav", onNav)
  document.addEventListener("click", onClick)
}
