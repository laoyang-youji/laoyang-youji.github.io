/**
 * 搜索结果：完整匹配优先 + 精简摘要（浏览器端，配合 @quartz-community/search，不改插件本身）
 *
 * 插件把中文拆成单个字来检索，搜「洱海」时，只要一页里分别出现过「洱」和「海」就会算命中，
 * 而且只给前 8 条。这里在插件出结果后，用 Quartz 已经加载的全文（contentIndex.json）重新找一遍
 * 搜索词原文（多个词用空格隔开时要求每个词都出现），按下面的顺序给出结果：
 *   1. 行程标题里有完整的搜索词；
 *   2. 正文里有完整的搜索词（多个词时标题含其中部分词的在前；再按出现次数多少，同样多时新的在前）；
 *   3. 一条完整匹配都没有时，才保留插件的分字模糊结果，并在上方注明“只含部分文字”。
 * 每条结果：
 *   - 标题前加年份；摘要第一行是命中的那一篇（“12月11日｜环洱海一日游”），点进去直接跳到那一篇；
 *   - 摘要只留第一个命中处前约 20 字、后约 60 字，关键词高亮，最多三行（CSS：custom.scss 第 18 节）。
 * 卡片沿用插件的结构（a.result-card），键盘上下键、回车、电脑端右侧预览都照常工作。
 */
const BEFORE = 20
const CONTEXT = 60
const MAX_RESULTS = 12

type Entry = { title?: string; content?: string }
type DaysData = { trips: [string, string, string][]; posts: [number, number, number, string, string, string][] }
declare const fetchData: Promise<Record<string, Entry>>

const SW = window as unknown as {
  __shSearchObserver?: boolean
  __shDays?: Promise<DaysData | null>
}

const srEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const basepath = () => document.body?.dataset?.basepath ?? ""

// ---------- 全文缓存（小写、空白合并），每次按键不用重复处理 ----------
type Doc = {
  slug: string
  title: string
  titleLower: string
  raw: string
  rawLower: string
  flat: string
  flatLower: string
}
let docs: Doc[] | undefined
async function getDocs(): Promise<Doc[]> {
  if (docs) return docs
  const data = (await fetchData) ?? {}
  docs = Object.entries(data).map(([slug, e]) => {
    const raw = e.content ?? ""
    const flat = raw.replace(/\s+/g, " ")
    const title = e.title ?? slug
    return {
      slug,
      title,
      titleLower: title.toLowerCase(),
      raw,
      rawLower: raw.toLowerCase(),
      flat,
      flatLower: flat.toLowerCase(),
    }
  })
  return docs
}

// ---------- 每一篇的锚点（来自「那年今日」的 days.json；拿不到就只跳到这一程开头） ----------
let anchors: Map<string, Map<string, string>> | null | undefined
async function getAnchors() {
  if (anchors) return anchors
  if (!SW.__shDays) {
    SW.__shDays = fetch(`${basepath()}/static/shanhai/days.json`)
      .then((r) => (r.ok ? (r.json() as Promise<DaysData>) : null))
      .catch(() => null)
      .then((d) => {
        if (!d) SW.__shDays = undefined
        return d
      })
  }
  const days = await SW.__shDays
  if (!days) return null
  const m = new Map<string, Map<string, string>>()
  for (const [, md, t, anchor, title] of days.posts) {
    const slug = days.trips[t]?.[0]
    if (!slug) continue
    const key = `${Math.floor(md / 100)}月${md % 100}日｜${title}`
    let inner = m.get(slug)
    if (!inner) m.set(slug, (inner = new Map()))
    if (!inner.has(key)) inner.set(key, anchor)
  }
  anchors = m
  return m
}

type PostSpan = { line: string; start: number; end: number; next: number }
const POST_LINE = /(?:^|\n)[ \t]*(\d{1,2}月\d{1,2}日｜[^\n]+)/g

/** 命中处所在的那一篇：往前找最近的“12月11日｜标题”那一行；end = 这一行结尾，next = 下一篇开始 */
function postAt(raw: string, at: number): PostSpan | null {
  POST_LINE.lastIndex = 0
  let cur: PostSpan | null = null
  for (let m = POST_LINE.exec(raw); m; m = POST_LINE.exec(raw)) {
    const start = m.index + m[0].indexOf(m[1])
    if (start > at) {
      if (cur) cur.next = start
      break
    }
    cur = { line: m[1].trim(), start, end: start + m[1].length, next: raw.length }
  }
  return cur
}

const countOf = (hay: string, needle: string) => {
  let n = 0
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) n++
  return n
}

type Hit = { doc: Doc; tier: number; titled: number; count: number; year: number }

/** 完整匹配：每个词都要原样出现（标题或正文） */
function exactHits(all: Doc[], terms: string[]): Hit[] {
  const hits: Hit[] = []
  for (const doc of all) {
    let inTitleAll = true
    let titled = 0
    let count = 0
    let ok = true
    for (const t of terms) {
      const inTitle = doc.titleLower.includes(t)
      const n = countOf(doc.flatLower, t)
      if (!inTitle && n === 0) {
        ok = false
        break
      }
      if (!inTitle) inTitleAll = false
      else titled++
      count += n
    }
    if (!ok) continue
    const year = Number(doc.slug.match(/^(\d{4})\//)?.[1] ?? 0)
    hits.push({ doc, tier: inTitleAll ? 1 : 2, titled, count, year })
  }
  return hits.sort(
    (a, b) =>
      a.tier - b.tier ||
      b.titled - a.titled || // 多个词时，标题里含其中几个词的排前
      b.count - a.count ||
      b.year - a.year ||
      a.doc.slug.localeCompare(b.doc.slug),
  )
}

/** 把文字里所有搜索词包成高亮 */
function highlight(text: string, terms: string[]): string {
  const lower = text.toLowerCase()
  const marks: [number, number][] = []
  for (const t of terms) {
    for (let i = lower.indexOf(t); i >= 0; i = lower.indexOf(t, i + t.length)) marks.push([i, i + t.length])
  }
  marks.sort((a, b) => a[0] - b[0])
  let html = ""
  let pos = 0
  for (const [a, b] of marks) {
    if (a < pos) continue
    html += srEsc(text.slice(pos, a)) + `<span class="highlight">${srEsc(text.slice(a, b))}</span>`
    pos = b
  }
  return html + srEsc(text.slice(pos))
}

const firstIndex = (hay: string, terms: string[], from = 0) => {
  let at = -1
  let len = 0
  for (const t of terms) {
    const i = hay.indexOf(t, from)
    if (i >= 0 && (at < 0 || i < at)) {
      at = i
      len = t.length
    }
  }
  return { at, len }
}

/**
 * 摘要：命中处前 BEFORE 字、后 CONTEXT 字（在原文上截，再把换行合并成空格）。
 * floor / ceil：不越过这一篇的正文范围（不带上标题下的日期行，也不带出下一篇的标题）
 */
function excerptAt(raw: string, at: number, len: number, terms: string[], floor = 0, ceil = raw.length) {
  const from = Math.max(floor, at - BEFORE)
  const to = Math.min(ceil, at + len + CONTEXT)
  const text = raw.slice(from, to).replace(/\s+/g, " ").trim()
  return (from > 0 ? "…" : "") + highlight(text, terms) + (to < raw.length ? "…" : "")
}

function buildCard(hit: Hit, terms: string[], anchorMap: Map<string, Map<string, string>> | null) {
  const { doc } = hit
  const a = document.createElement("a")
  a.className = "result-card suggestion-item mod-complex"
  a.id = doc.slug
  a.dataset.shPolished = "1"
  a.dataset.shExact = "1"
  let { at, len } = firstIndex(doc.rawLower, terms)
  const post = at >= 0 ? postAt(doc.raw, at) : null
  const anchor = post ? anchorMap?.get(doc.slug)?.get(post.line) : undefined
  let floor = 0
  let ceil = doc.raw.length
  if (anchor && post) {
    // 这一篇的正文：标题下面那行日期之后，到下一篇标题之前
    const metaEnd = doc.raw.indexOf("\n", post.end + 1)
    const body = metaEnd > 0 && metaEnd < post.next ? metaEnd + 1 : post.end
    ceil = post.next
    if (at < post.end) {
      // 搜索词在这一篇的标题里：标题已经单独显示，摘要改取正文里的命中处，没有就从正文开头取
      const next = firstIndex(doc.rawLower, terms, body)
      if (next.at >= 0 && next.at < post.next) ({ at, len } = next)
      else {
        at = body
        len = 0
      }
    }
    // 命中的是标题下那行“日期 · 地点”：从这一行开始截
    floor = at < body ? post.end : body
  }
  const ex = at >= 0 ? excerptAt(doc.raw, at, len, terms, floor, ceil) : ""
  a.href = `${basepath()}/${doc.slug}${anchor ? `#${anchor}` : ""}`
  const isYearPage = doc.slug.endsWith("/index") || doc.slug === "index"
  const year = hit.year && !isYearPage ? `<span class="sh-sr-year">${hit.year}</span>` : ""
  a.innerHTML =
    `<h3 class="card-title suggestion-title">${year}<span>${highlight(doc.title, terms)}</span></h3>` +
    `<p class="card-description suggestion-note">` +
    (anchor && post ? `<span class="sh-sr-post">${highlight(post.line, terms)}</span>` : "") +
    ex +
    `</p>`
  return a
}

// ---------- 插件的模糊结果：只做精简（没有任何完整匹配时才会看到它们） ----------
type Seg = { text: string; hit: boolean }
function trimDescription(p: HTMLElement) {
  const segs: Seg[] = []
  p.childNodes.forEach((n) => {
    if (n.nodeType === Node.TEXT_NODE) segs.push({ text: n.textContent ?? "", hit: false })
    else if (n instanceof HTMLElement) segs.push({ text: n.textContent ?? "", hit: n.classList.contains("highlight") })
  })
  const full = segs
    .map((s) => s.text)
    .join("")
    .replace(/\s+/g, " ")
  let pos = 0
  let hitStart = -1
  let hitEnd = -1
  for (const s of segs) {
    if (s.hit && hitStart < 0) {
      hitStart = pos
      hitEnd = pos + s.text.length
    }
    pos += s.text.length
  }
  let from = 0
  let to = Math.min(full.length, CONTEXT * 2)
  if (hitStart >= 0) {
    from = Math.max(0, hitStart - BEFORE)
    to = Math.min(full.length, hitEnd + CONTEXT)
  }
  let html = from > 0 ? "…" : ""
  pos = 0
  for (const s of segs) {
    const a = pos
    const b = pos + s.text.length
    pos = b
    const x = Math.max(a, from)
    const y = Math.min(b, to)
    if (x >= y) continue
    const piece = srEsc(s.text.slice(x - a, y - a).replace(/\s+/g, " "))
    html += s.hit ? `<span class="highlight">${piece}</span>` : piece
  }
  if (to < full.length) html += "…"
  p.innerHTML = html
}

function polishFuzzy(card: HTMLElement) {
  if (card.dataset.shPolished) return
  card.dataset.shPolished = "1"
  const slug = decodeURIComponent(card.id || "")
  const year = slug.match(/^(\d{4})\//)?.[1]
  const h3 = card.querySelector("h3")
  if (year && h3 && !slug.endsWith("/index") && !h3.querySelector(".sh-sr-year")) {
    const tag = document.createElement("span")
    tag.className = "sh-sr-year"
    tag.textContent = year
    h3.prepend(tag)
  }
  const p = card.querySelector<HTMLElement>("p.card-description")
  if (p) trimDescription(p)
}

// ---------- 插件每出一批结果，就按完整匹配重排 ----------
let seq = 0

async function rework(box: HTMLElement) {
  const input = document.querySelector<HTMLInputElement>(".search-bar")
  const raw = input?.value ?? ""
  const query = raw.trim()
  const mine = String(++seq)
  box.dataset.shSeq = mine
  const fuzzy = Array.from(box.querySelectorAll<HTMLElement>(".result-card:not(.no-match)"))
  fuzzy.forEach(polishFuzzy) // 先把插件的结果就地截短，避免整段闪一下
  const noMatch = box.querySelector<HTMLElement>(".result-card.no-match")
  if (noMatch && !noMatch.dataset.shPolished) {
    noMatch.dataset.shPolished = "1"
    noMatch.innerHTML = `<h3>没有找到相关游记</h3><p>换个地名或关键词试试？</p>`
  }
  // 标签搜索（# 开头）交给插件
  if (!query || query.includes("#") || typeof fetchData === "undefined") return
  const terms = [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))]
  const [all, anchorMap] = await Promise.all([getDocs(), getAnchors().catch(() => null)])
  // 等待期间读者又输入了，或者插件已经换了一批结果：作废
  if (box.dataset.shSeq !== mine || (input?.value ?? "") !== raw || !box.isConnected) return

  const hits = exactHits(all, terms)
  const label = srEsc(terms.join(" "))
  if (hits.length === 0) {
    if (fuzzy.length > 0) {
      const tip = document.createElement("div")
      tip.className = "sh-sr-head is-fuzzy"
      tip.innerHTML = `没有找到完整的「${label}」，以下结果只包含其中部分文字`
      box.prepend(tip)
    }
    return
  }
  const shown = hits.slice(0, MAX_RESULTS)
  const head = document.createElement("div")
  head.className = "sh-sr-head"
  head.innerHTML =
    `${hits.length} 篇游记提到「<b>${label}</b>」` +
    (hits.length > shown.length ? `，先列出最相关的 ${shown.length} 篇` : "")
  box.replaceChildren(head, ...shown.map((h) => buildCard(h, terms, anchorMap)))
  // 让插件把“当前选中”和右侧预览换成新的第一条（键盘上下键、回车都以它为准）
  box.querySelector(".result-card")?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }))
}

// 搜索框和结果列表是插件按需生成、也可能被替换的，所以在 body 上监听新出现的结果卡片
const pending = new Set<HTMLElement>()
const srObserver = new MutationObserver((records) => {
  for (const r of records) {
    r.addedNodes.forEach((n) => {
      if (!(n instanceof HTMLElement)) return
      const cards = n.classList.contains("result-card")
        ? [n]
        : Array.from(n.querySelectorAll<HTMLElement>(".result-card"))
      for (const c of cards) {
        if (c.dataset.shExact) continue // 自己生成的卡片
        if (c.parentElement) pending.add(c.parentElement)
      }
    })
  }
  if (pending.size === 0) return
  const boxes = [...pending]
  pending.clear()
  boxes.forEach((b) => void rework(b))
})

if (!SW.__shSearchObserver) {
  SW.__shSearchObserver = true
  srObserver.observe(document.body, { childList: true, subtree: true })
}
