import type { QuartzPluginData } from "../quartz/plugins/vfile"
import { FullSlug, pathToRoot, resolveRelative } from "../quartz/util/path"
import footprints from "./data/footprints.json"
import volumesJson from "./data/volumes.json"

export type Trip = {
  slug: string
  year: number
  title: string
  range: string
  posts: number
  places: string
  regions: string[]
}

export type Pin = {
  id: string
  label: string
  x: number
  y: number
  trips: number[]
  years: number[]
  places: string[]
  prov?: string
  name?: string
  dir?: string
  inset?: boolean
  countries?: string[]
  china?: boolean
}

export type Footprints = {
  trips: Trip[]
  reviews: { slug: string; anchor: string; year: number; label: string }[]
  cn: { pins: Pin[]; recorded: string[] }
  world: { pins: Pin[]; visited: string[]; transit: string[]; countryNames: Record<string, string> }
  stats: { trips: number; posts: number; countries: number; provincesWithTrips: number }
}

export const FP = footprints as unknown as Footprints

/** 十年九卷：与 PDF 成书一致（2020–2022 为合卷） */
export const VOLUMES: { no: number; years: number[] }[] = [
  { no: 9, years: [2026] },
  { no: 8, years: [2025] },
  { no: 7, years: [2024] },
  { no: 6, years: [2023] },
  { no: 5, years: [2020, 2021, 2022] },
  { no: 4, years: [2019] },
  { no: 3, years: [2018] },
  { no: 2, years: [2017] },
  { no: 1, years: [2016] },
]

const CN_DIGITS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"]
export const cnNum = (n: number) =>
  n <= 10 ? CN_DIGITS[n] : n < 20 ? "十" + CN_DIGITS[n - 10] : CN_DIGITS[Math.floor(n / 10)] + "十" + (n % 10 ? CN_DIGITS[n % 10] : "")

/** 卷的文件名键：2016 / 2020-2022（与 volumes.json、static/shanhai/vol-*.jpg 一致） */
export const volumeKey = (v: { years: number[] }) =>
  v.years.length > 1 ? `${v.years[0]}-${v.years[v.years.length - 1]}` : `${v.years[0]}`

export type VolumeData = { photo?: string; theme?: string; source?: string }
/** 每卷的代表照片与主题语（shanhai/data/volumes.json） */
export const volumeData = (key: string): VolumeData | undefined =>
  (volumesJson as unknown as { volumes: Record<string, VolumeData> }).volumes[key]

export const volumeOf = (year: number) => VOLUMES.find((v) => v.years.includes(year))
export const volumeLabel = (v: { no: number; years: number[] }) =>
  v.years.length > 1 ? `${v.years[0]}–${v.years[v.years.length - 1]}` : `${v.years[0]}`

export const isHome = (slug?: string) => slug === "index"
export const yearIndexOf = (slug?: string) => slug?.match(/^(\d{4})\/index$/)?.[1]
export const tripYearOf = (slug?: string) => slug?.match(/^(\d{4})\/\d{2}-/)?.[1]

/** 本站真实存在的页面 slug 集合（构建时核对，保证地图和书架里没有死链） */
export function publishedSlugs(allFiles: QuartzPluginData[]): Set<string> {
  return new Set(allFiles.map((f) => f.slug as string).filter(Boolean))
}

export const href = (from: string | undefined, to: string, anchor?: string) =>
  resolveRelative((from ?? "index") as FullSlug, to as FullSlug) + (anchor ? `#${anchor}` : "")

export const tripBySlug = new Map(FP.trips.map((t, i) => [t.slug, { ...t, index: i }]))

/**
 * 页面对应的源文件路径（不含 .md），例如 “2023/04-下司古镇·台盘村BA”。
 * Quartz 生成网址时会做一些转换（例如大写字母变小写），所以足迹数据按源文件路径对应，再换成真实网址。
 */
export const pathKey = (f: QuartzPluginData) =>
  String(f.relativePath ?? f.filePath ?? "")
    .replace(/\\/g, "/")
    .replace(/^content\//, "")
    .replace(/\.md$/, "")

/** 源文件路径 → 真实网址 slug（只包含本次构建实际发布的页面） */
export function slugMap(allFiles: QuartzPluginData[]): Map<string, string> {
  const m = new Map<string, string>()
  for (const f of allFiles) if (f.slug && (f.relativePath || f.filePath)) m.set(pathKey(f), f.slug as string)
  return m
}

export const tripOf = (f: QuartzPluginData) => tripBySlug.get(pathKey(f))

/** “第七程 · 版纳 · 景迈山” → { ord: "第七程", name: "版纳 · 景迈山" }；“冬·泰国之一”之类的季节前缀保留 */
export function splitTripTitle(title: string) {
  const m = title.match(/^(第[一二三四五六七八九十]+程)\s*·\s*(.+)$/)
  return m ? { ord: m[1], name: m[2] } : { ord: "", name: title }
}

/** frontmatter.description “西双版纳 · 景迈山 ｜ 2026年11月28日 — 12月3日 | 16篇” 拆成三段 */
export function splitDescription(desc?: string) {
  if (!desc) return { places: "", date: "", posts: "" }
  const [places, rest = ""] = desc.split(/\s*｜\s*/)
  const [date = "", posts = ""] = rest.split(/\s*\|\s*/)
  return { places: places.trim(), date: date.trim(), posts: posts.trim() }
}

/** 正文大致阅读时长（中文约 400 字/分钟） */
export function readingMinutes(text?: string) {
  if (!text) return 0
  const cjk = (text.match(/[㐀-鿿]/g) ?? []).length
  const words = (text.replace(/[㐀-鿿]/g, " ").match(/[A-Za-z0-9]+/g) ?? []).length
  return Math.max(1, Math.round(cjk / 400 + words / 200))
}

/**
 * 「随老杨去远方」链接的属性：本站全部行程的网址（构建时核对，只含真实存在的页面），
 * 浏览器里点击的一瞬间由 scripts/wander.inline.ts 随机挑一程。
 * 不开 JS 时 href 指向一个固定的行程（按页面不同而不同），链接照样能用。
 */
export function randomTripProps(from: string, allFiles: QuartzPluginData[]) {
  const trips = allFiles
    .map((f) => String(f.slug ?? ""))
    .filter((s) => /^\d{4}\/\d{2}-/.test(s))
    .sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true }))
  let h = 0
  for (const c of from) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const others = trips.filter((s) => s !== from)
  const fallback = others.length ? others[h % others.length] : "index"
  return {
    href: href(from, fallback),
    "data-sh-random": trips.join("|"),
    "data-root": pathToRoot(from as FullSlug),
    title: "随机翻开老杨的一段旅程",
  }
}

/** 指南针图标（左上角品牌、首页等处复用） */
export const COMPASS_SVG = `<svg class="sh-compass" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><polygon points="15.8,8.2 13.4,13.4 8.2,15.8 10.6,10.6" class="sh-compass-needle"/><circle cx="12" cy="12" r="1.2" class="sh-compass-hub"/></svg>`
