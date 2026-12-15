import type {
  QuartzComponent,
  QuartzComponentConstructor,
  QuartzComponentProps,
} from "../../quartz/components/types"
import { href, randomTripProps, splitTripTitle, tripYearOf } from "../lib"

/** 每一程的页尾：上一程 / 下一程（跨年份连续翻读），中间是本年目录和「随老杨去远方」（随机一程） */
const TripPager: QuartzComponent = ({ fileData, allFiles }: QuartzComponentProps) => {
  const slug = fileData.slug as string
  const year = tripYearOf(slug)
  if (!year) return null
  const trips = allFiles
    .filter((f) => /^\d{4}\/\d{2}-/.test(String(f.slug)))
    .sort((a, b) => String(a.slug).localeCompare(String(b.slug), "zh-CN", { numeric: true }))
  const i = trips.findIndex((f) => f.slug === slug)
  if (i < 0) return null
  const prev = trips[i - 1]
  const next = trips[i + 1]
  const item = (f: (typeof trips)[number], dir: "prev" | "next") => {
    const s = String(f.slug)
    const y = tripYearOf(s)
    const t = String((f.frontmatter as Record<string, unknown> | undefined)?.title ?? s)
    const { ord, name } = splitTripTitle(t)
    return (
      <a class={`sh-pager-card is-${dir}`} href={href(slug, s)}>
        <span class="sh-pager-label">
          {dir === "prev" ? "← 上一程" : "下一程 →"}
          <em>
            {y} 卷{ord ? ` · ${ord}` : ""}
          </em>
        </span>
        <span class="sh-pager-title">{name}</span>
      </a>
    )
  }
  return (
    <nav class="sh-pager" aria-label="上一程 / 下一程">
      {prev ? item(prev, "prev") : <span class="sh-pager-card is-empty" />}
      <div class="sh-pager-mid">
        <a class="sh-pager-home" href={href(slug, `${year}/index`)}>
          {year} 卷目录
        </a>
        <a class="sh-pager-home sh-random" {...randomTripProps(slug, allFiles)}>
          随机一程
        </a>
      </div>
      {next ? item(next, "next") : <span class="sh-pager-card is-empty" />}
    </nav>
  )
}

TripPager.displayName = "ShanhaiTripPager"

export default (() => TripPager) satisfies QuartzComponentConstructor
