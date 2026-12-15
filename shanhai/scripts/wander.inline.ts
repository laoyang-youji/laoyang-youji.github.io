// 「随老杨去远方」与「那年今日」
//
// 随老杨去远方：页面上带 data-sh-random 的链接（首页横幅、每一程页尾），点击的一瞬间把 href
//   换成随机的一程，再交给 Quartz 的无刷新跳转（或浏览器正常跳转）。不会抽到当前这一程，
//   同一次浏览里也尽量不重复。
// 那年今日：首页 #sh-otd 一节。按读者手机/电脑上的今天，从 static/shanhai/days.json
//   （构建时由 shanhai/onthisday.ts 生成）里挑出往年同一天或前后几天的游记；可以按 ‹ › 换一天。

type Post = [number, number, number, string, string, string] // 年, 月日 MMDD, 行程序号, 锚点, 标题, 图
type Days = { trips: [string, string, string][]; posts: Post[] }
type G = {
  __shWander?: boolean
  __shDays?: Promise<Days | null>
  __shRecent?: string[]
}
const W = window as unknown as G

// ---------- 随老杨去远方 ----------
function onRandomClick(e: MouseEvent) {
  const t = e.target as Element | null
  const a = t?.closest?.("a[data-sh-random]") as HTMLAnchorElement | null
  if (!a) return
  const list = (a.dataset.shRandom ?? "").split("|").filter(Boolean)
  const here = document.body.dataset.slug ?? ""
  const recent = W.__shRecent ?? (W.__shRecent = [])
  let pool = list.filter((s) => s !== here && !recent.includes(s))
  if (pool.length === 0) pool = list.filter((s) => s !== here)
  if (pool.length === 0) return
  const chosen = pool[Math.floor(Math.random() * pool.length)]
  recent.push(chosen)
  if (recent.length > Math.max(1, list.length - 2)) recent.shift()
  a.href = `${a.dataset.root || "."}/${chosen}`
}

// ---------- 那年今日 ----------
const CUM = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]
const doy = (md: number) => CUM[Math.floor(md / 100) - 1] + (md % 100)
/** 带方向的天数差（跨年按一圈 365 天算）：负数 = 比目标日期早 */
const diff = (md: number, target: number) => {
  let d = doy(md) - doy(target)
  if (d > 182) d -= 365
  if (d < -182) d += 365
  return d
}
const mdOf = (d: Date) => (d.getMonth() + 1) * 100 + d.getDate()
const mdLabel = (md: number) => `${Math.floor(md / 100)}月${md % 100}日`
const CN = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"]
const cnNum = (n: number) => (n <= 10 ? CN[n] : n < 20 ? "十" + CN[n - 10] : String(n))
const otdEsc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

function loadDays(src: string): Promise<Days | null> {
  if (!W.__shDays) {
    W.__shDays = fetch(src)
      .then((r) => (r.ok ? (r.json() as Promise<Days>) : null))
      .catch(() => null)
      .then((d) => {
        if (!d) W.__shDays = undefined // 下次再试
        return d
      })
  }
  return W.__shDays
}

type DayPick = { year: number; md: number; d: number; posts: number[] }

/** 每个年份挑离目标日期最近的那一天（窗口内），同一天的几篇算在一起 */
function choose(days: Days, target: number, nowYear: number, win: number): DayPick[] {
  const best = new Map<number, DayPick>()
  days.posts.forEach((p, i) => {
    const [y, md] = p
    if (y >= nowYear) return
    const d = diff(md, target)
    if (Math.abs(d) > win) return
    const b = best.get(y)
    if (!b || Math.abs(d) < Math.abs(b.d)) best.set(y, { year: y, md, d, posts: [i] })
    else if (b.md === md) b.posts.push(i)
  })
  return [...best.values()].sort((a, b) => Math.abs(a.d) - Math.abs(b.d) || b.year - a.year)
}

function card(days: Days, root: string, pk: DayPick, nowYear: number, isToday: boolean) {
  // 同一天有好几篇时，优先用自带照片的那篇
  const i = pk.posts.find((k) => days.posts[k][5]) ?? pk.posts[0]
  const [y, md, t, anchor, title, img] = days.posts[i]
  const [slug, tripTitle, cover] = days.trips[t]
  const photo = img || cover
  const ago = nowYear - y
  const tag =
    pk.d === 0
      ? `<em class="is-exact">${cnNum(ago)}年前的${isToday ? "今天" : "这一天"}</em>`
      : `<em>${pk.d < 0 ? "早" : "晚"} ${Math.abs(pk.d)} 天</em>`
  const more = pk.posts.length > 1 ? ` · 当天 ${pk.posts.length} 篇` : ""
  const trip = tripTitle.replace(/^第[一二三四五六七八九十]+程\s*·\s*/, "")
  return `<li><a class="sh-otd-card" href="${otdEsc(`${root}/${slug}#${anchor}`)}">
<span class="sh-otd-thumb">${photo ? `<img src="${otdEsc(`${root}/${photo.slice(0, 4)}/assets/${photo}`)}" alt="" loading="lazy" decoding="async">` : ""}</span>
<span class="sh-otd-body">
<span class="sh-otd-when"><b>${y}</b><span>${mdLabel(md)}</span>${tag}</span>
<span class="sh-otd-title">${otdEsc(title)}</span>
<span class="sh-otd-trip">${otdEsc(trip)}${more}</span>
</span></a></li>`
}

function renderOtd(sec: HTMLElement, days: Days) {
  const root = sec.dataset.root || "."
  const offset = Number(sec.dataset.offset || "0")
  const now = new Date()
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
  const target = mdOf(day)
  const isToday = offset === 0
  const nowYear = now.getFullYear()

  let picks = choose(days, target, nowYear, 7)
  if (picks.length < 2) picks = choose(days, target, nowYear, 15)
  if (picks.length === 0) picks = choose(days, target, nowYear, 45)
  picks = picks.slice(0, 6)
  const exact = picks.filter((p) => p.d === 0).length

  const label = sec.querySelector(".sh-otd-date")
  if (label) label.innerHTML = `${mdLabel(target)}${isToday ? "<small>今天</small>" : ""}`
  const back = sec.querySelector<HTMLButtonElement>(".sh-otd-reset")
  if (back) back.hidden = isToday

  const which = isToday ? "今天" : "这一天"
  const lead = sec.querySelector(".sh-otd-lead")
  if (lead)
    lead.textContent =
      picks.length === 0
        ? `往年的${which}前后，老杨都在家休整。`
        : exact > 0
          ? `往年的${which}，老杨正在路上——`
          : `往年的${which}没有留下记录，翻到了前后几天的旅途：`

  const list = sec.querySelector(".sh-otd-list")
  if (list) {
    list.innerHTML = picks.map((p) => card(days, root, p, nowYear, isToday)).join("")
    list.classList.remove("is-open")
  }
  const more = sec.querySelector<HTMLButtonElement>(".sh-otd-more")
  if (more) {
    more.hidden = picks.length <= 3
    more.textContent = `再看 ${Math.max(0, picks.length - 3)} 条 ▾`
  }
  sec.classList.remove("is-loading")
  sec.classList.toggle("is-empty", picks.length === 0)
}

function setupOnThisDay() {
  const sec = document.getElementById("sh-otd")
  if (!sec) return
  sec.dataset.offset = "0"
  const src = sec.dataset.src || "./static/shanhai/days.json"
  loadDays(src).then((days) => {
    if (!document.body.contains(sec)) return
    if (!days) {
      sec.hidden = true // 数据没取到就整节不显示，不留空框
      return
    }
    renderOtd(sec, days)
  })
}

function onOtdClick(e: MouseEvent) {
  const t = e.target as Element | null
  const btn = t?.closest?.("#sh-otd button") as HTMLButtonElement | null
  if (!btn) return
  const sec = document.getElementById("sh-otd")!
  if (btn.classList.contains("sh-otd-more")) {
    sec.querySelector(".sh-otd-list")?.classList.add("is-open")
    btn.hidden = true
    return
  }
  let off = Number(sec.dataset.offset || "0")
  if (btn.dataset.step) off += Number(btn.dataset.step)
  else if (btn.classList.contains("sh-otd-reset")) off = 0
  else return
  sec.dataset.offset = String(off)
  W.__shDays?.then((days) => days && renderOtd(sec, days))
}

if (!W.__shWander) {
  W.__shWander = true
  // 挂在 document 上：比 Quartz 挂在 window 上的无刷新跳转先执行，先换好 href
  document.addEventListener("click", onRandomClick)
  document.addEventListener("click", onOtdClick)
}
document.addEventListener("nav", setupOnThisDay)
