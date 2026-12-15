/**
 * 「那年今日」的数据：构建时从每一程的正文里收集每一篇（二级标题）的日期、锚点和第一张配图，
 * 写成网站的 static/shanhai/days.json。首页的「那年今日」在浏览器里按当天日期挑选，
 * 只有打开首页时才下载这一个小文件，不会让每个页面变大。
 *
 * 日期取自每篇下面那行 <p class="post-meta">2019.12.15 07:48 · 地点</p>；
 * 没有这行时退回到标题里的「12月15日」。锚点直接用 Quartz 生成的标题 id，保证能跳到对应那篇。
 * 不需要手动运行任何脚本：新增或修改游记后，正常 build / 预览即可自动更新。
 */
import fs from "fs"
import path from "path"
import type { QuartzEmitterPlugin } from "../quartz/plugins/types"
import type { ProcessedContent } from "../quartz/plugins/vfile"
import type { FilePath } from "../quartz/util/path"

const TRIP = /^(\d{4})\/\d{2}-/

type Node = {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: Node[]
}

const textOf = (n: Node): string =>
  n.type === "text" ? String(n.value ?? "") : (n.children ?? []).map(textOf).join("")

const hasClass = (n: Node, c: string) => {
  const cls = n.properties?.className
  return Array.isArray(cls) ? cls.includes(c) : typeof cls === "string" && cls.split(/\s+/).includes(c)
}

/** “2019.12.15 07:48 · 曼谷” → [2019, 1215, "07:48"] */
function parseMeta(s: string): [number, number, string] | undefined {
  const m = s.match(/(\d{4})\.(\d{1,2})\.(\d{1,2})(?:\s+(\d{1,2}:\d{2}))?/)
  if (!m) return undefined
  return [Number(m[1]), Number(m[2]) * 100 + Number(m[3]), m[4] ?? ""]
}

/** 标题 “12月15日｜曼谷·湄南河” → [1215, "曼谷·湄南河"] */
function parseHeading(s: string): [number | undefined, string] {
  const t = s.trim()
  const m = t.match(/^(\d{1,2})月(\d{1,2})日\s*[｜|]?\s*(.*)$/)
  if (!m) return [undefined, t]
  return [Number(m[1]) * 100 + Number(m[2]), m[3].trim() || t]
}

type Post = { y: number; md: number; anchor: string; title: string; img: string }

/** 一程里第一张照片（没有配图的那几篇用它当缩略图） */
function firstImage(n: Node): string {
  if (n.type === "element" && n.tagName === "img") {
    const name = decodeURIComponent(String(n.properties?.src ?? "")).split("/").pop() ?? ""
    if (/^\d{4}-\d{2}-\d{3}\.(jpe?g|png|webp)$/i.test(name)) return name
  }
  for (const c of n.children ?? []) {
    const r = firstImage(c)
    if (r) return r
  }
  return ""
}

function collect(tree: Node, tripYear: number): Post[] {
  const posts: Post[] = []
  let cur: Post | undefined
  let metaSeen = false
  const visit = (n: Node) => {
    if (n.type === "element" && n.tagName === "h2") {
      const id = String(n.properties?.id ?? "")
      const [md, title] = parseHeading(textOf(n))
      cur = { y: tripYear, md: md ?? 0, anchor: id, title, img: "" }
      metaSeen = false
      if (id) posts.push(cur)
      return
    }
    if (!cur) return walk(n)
    // 每篇标题下的 post-meta 一行：raw HTML 或已经解析成元素都能识别
    if (!metaSeen) {
      let meta: string | undefined
      if (n.type === "raw" && /class=["']post-meta["']/.test(String(n.value))) meta = String(n.value)
      else if (n.type === "element" && n.tagName === "p" && hasClass(n, "post-meta")) meta = textOf(n)
      if (meta !== undefined) {
        metaSeen = true
        const p = parseMeta(meta)
        if (p) {
          cur.y = p[0]
          cur.md = p[1]
        }
        return
      }
    }
    if (!cur.img && n.type === "element" && n.tagName === "img") {
      const src = decodeURIComponent(String(n.properties?.src ?? ""))
      const name = src.split("/").pop() ?? ""
      if (/^\d{4}-\d{2}-\d{3}\.(jpe?g|png|webp)$/i.test(name)) cur.img = name
      return
    }
    walk(n)
  }
  const walk = (n: Node) => n.children?.forEach(visit)
  walk(tree)
  return posts.filter((p) => p.md > 0)
}

export function buildDays(content: ProcessedContent[]) {
  const trips: [string, string, string][] = []
  const posts: (string | number)[][] = []
  const files = content
    .map(([tree, file]) => ({ tree, slug: String(file.data.slug ?? ""), fm: file.data.frontmatter }))
    .filter((f) => TRIP.test(f.slug))
    .sort((a, b) => a.slug.localeCompare(b.slug, "zh-CN", { numeric: true }))
  for (const f of files) {
    const year = Number(f.slug.match(TRIP)![1])
    const title = String((f.fm as Record<string, unknown> | undefined)?.title ?? f.slug)
    const list = collect(f.tree as unknown as Node, year)
    if (list.length === 0) continue
    const t = trips.push([f.slug, title, firstImage(f.tree as unknown as Node)]) - 1
    for (const p of list) posts.push([p.y, p.md, t, p.anchor, p.title, p.img])
  }
  return {
    note: "由 shanhai/onthisday.ts 在构建时自动生成。trips = [网址, 标题, 封面图]；posts = [年, 月日(MMDD), 行程序号, 锚点, 标题, 第一张图]",
    trips,
    posts,
  }
}

async function write(argv: { output: string }, content: ProcessedContent[]) {
  const outDir = path.join(argv.output, "static", "shanhai")
  await fs.promises.mkdir(outDir, { recursive: true })
  const dest = path.join(outDir, "days.json") as FilePath
  await fs.promises.writeFile(dest, JSON.stringify(buildDays(content)))
  return dest
}

export const ShanhaiDays: QuartzEmitterPlugin = () => ({
  name: "ShanhaiDays",
  async *emit({ argv }, content) {
    yield await write(argv, content)
  },
  // 预览时改了游记，也顺手更新一次（全部重算也只要几十毫秒）
  async *partialEmit({ argv }, content) {
    yield await write(argv, content)
  },
})
