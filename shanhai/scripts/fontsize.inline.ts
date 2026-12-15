// A+ / A− 正文字号切换：记在 localStorage，下次打开任何页面都保持。
// Quartz 是无刷新跳转（SPA），按钮会随页面一起被替换，所以每次 "nav" 都重新绑定，并登记清理函数。

const FONT_KEY = "sh-font"

const onCleanup = (fn: () => void) => {
  const w = window as unknown as { addCleanup?: (f: () => void) => void }
  if (typeof w.addCleanup === "function") w.addCleanup(fn)
}

const isLarge = () => document.documentElement.getAttribute("data-sh-font") === "large"

function syncButtons(large: boolean) {
  document.querySelectorAll<HTMLButtonElement>(".sh-font-toggle").forEach((btn) => {
    btn.textContent = large ? "A−" : "A+"
    btn.setAttribute("aria-pressed", large ? "true" : "false")
    const tip = large ? "恢复标准字号" : "放大正文字号"
    btn.title = tip
    btn.setAttribute("aria-label", tip)
  })
}

/** 找到视口顶部附近的一段正文，切换字号后把它放回原来的位置，读者不会“跑丢” */
function readingAnchor(): { el: Element; top: number } | null {
  const blocks = document.querySelectorAll("article p, article h2, article h3, article li")
  for (const el of Array.from(blocks)) {
    const r = el.getBoundingClientRect()
    if (r.bottom > 80) return { el, top: r.top }
  }
  return null
}

function toggleFontSize() {
  const large = !isLarge()
  const anchor = window.scrollY > 200 ? readingAnchor() : null
  if (large) document.documentElement.setAttribute("data-sh-font", "large")
  else document.documentElement.removeAttribute("data-sh-font")
  try {
    localStorage.setItem(FONT_KEY, large ? "large" : "normal")
  } catch {
    // 隐私模式下 localStorage 可能不可用，忽略即可
  }
  syncButtons(large)
  if (anchor) {
    const delta = anchor.el.getBoundingClientRect().top - anchor.top
    if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: "instant" as ScrollBehavior })
  }
}

document.addEventListener("nav", () => {
  syncButtons(isLarge())
  document.querySelectorAll<HTMLButtonElement>(".sh-font-toggle").forEach((btn) => {
    btn.addEventListener("click", toggleFontSize)
    onCleanup(() => btn.removeEventListener("click", toggleFontSize))
  })
})
