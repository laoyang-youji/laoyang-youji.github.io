import type {
  QuartzComponent,
  QuartzComponentConstructor,
  QuartzComponentProps,
} from "../../quartz/components/types"
import {
  COMPASS_SVG,
  FP,
  href,
  isHome,
  publishedSlugs,
  splitDescription,
  splitTripTitle,
  tripOf,
  tripYearOf,
  yearIndexOf,
} from "../lib"

/**
 * 右栏的“地理志辅助栏”（取代关系图 / 反向链接）：
 *   首页：足迹速览（点一下在地图上定位）+ 岁末盘点合集
 *   每一程：本程坐标（途经地点、在足迹地图中定位）
 *   年度页：本卷行程
 * “本篇行程”目录仍由 table-of-contents 插件提供，样式在 custom.scss 里统一。
 */
/** “盘点2016” → “岁末盘点”；“我的2020” → “我的 2020”；“写在2026年的开头 · 回望2025” → “回望 2025” */
function reviewText(label: string) {
  if (/^盘点\d{4}$/.test(label)) return "岁末盘点"
  const mine = label.match(/^我的(\d{4})$/)
  if (mine) return `我的 ${mine[1]}`
  const back = label.match(/回望\s*(\d{4})/)
  if (back) return `回望 ${back[1]}`
  return label
}

const SidePanels: QuartzComponent = ({ fileData, allFiles }: QuartzComponentProps) => {
  const slug = fileData.slug as string
  const published = publishedSlugs(allFiles)

  if (isHome(slug)) {
    const cnHot = [...FP.cn.pins]
      .filter((p) => !p.inset)
      .sort((a, b) => b.trips.length - a.trips.length)
      .slice(0, 8)
    const xisha = FP.cn.pins.find((p) => p.inset)
    const abroad = FP.world.pins.filter((p) => !p.china)
    const reviews = FP.reviews.filter((r) => published.has(r.slug)).sort((a, b) => b.year - a.year)
    return (
      <div class="sh-side" data-kind="home">
        <section class="sh-panel">
          <h3 class="sh-panel-title">
            足迹速览<small>点一下在地图上定位</small>
          </h3>
          <div class="sh-tags">
            {cnHot.map((p, i) => (
              <button type="button" class={`sh-tag${i < 2 ? " is-hot" : ""}`} data-sh-pin={p.id}>
                {p.label}
                <em>{p.trips.length}</em>
              </button>
            ))}
            {xisha && (
              <button type="button" class="sh-tag" data-sh-pin={xisha.id}>
                西沙群岛
              </button>
            )}
            {abroad.map((p) => (
              <button type="button" class="sh-tag is-abroad" data-sh-pin={p.id}>
                {p.label}
              </button>
            ))}
          </div>
        </section>
        {reviews.length > 0 && (
          <section class="sh-panel">
            <h3 class="sh-panel-title">岁末盘点合集</h3>
            <ul class="sh-list">
              {reviews.map((r) => (
                <li>
                  <a href={href(slug, r.slug, r.anchor)}>
                    <b>{r.year}</b>
                    {reviewText(r.label)}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    )
  }

  const tripYear = tripYearOf(slug)
  if (tripYear) {
    const fm = (fileData.frontmatter ?? {}) as Record<string, unknown>
    const desc = splitDescription(fm.description as string | undefined)
    const trip = tripOf(fileData)
    const places = trip?.places || desc.places
    const pin = trip
      ? (FP.cn.pins.find((p) => p.trips.includes(trip.index) && !p.inset) ??
        FP.cn.pins.find((p) => p.trips.includes(trip.index)) ??
        FP.world.pins.find((p) => p.trips.includes(trip.index)))
      : undefined
    const regions = (trip?.regions ?? []).map((r) => FP.world.countryNames[r] ?? r)
    if (!places && !pin) return null
    return (
      <div class="sh-side" data-kind="trip">
        <section class="sh-panel">
          <h3 class="sh-panel-title">本程坐标</h3>
          {places && <p class="sh-panel-text">{places}</p>}
          {regions.length > 0 && <p class="sh-panel-sub">{regions.join(" · ")}</p>}
          {pin && (
            <a class="sh-panel-btn" href={href(slug, "index") + `?pin=${encodeURIComponent(pin.id)}#atlas`}>
              <span dangerouslySetInnerHTML={{ __html: COMPASS_SVG }} />
              在足迹地图中定位
            </a>
          )}
        </section>
      </div>
    )
  }

  const year = yearIndexOf(slug)
  if (year) {
    const pages = allFiles
      .filter((f) => String(f.slug).startsWith(`${year}/`) && !String(f.slug).endsWith("/index"))
      .sort((a, b) => String(a.slug).localeCompare(String(b.slug), "zh-CN", { numeric: true }))
    if (pages.length === 0) return null
    return (
      <div class="sh-side" data-kind="year">
        <section class="sh-panel">
          <h3 class="sh-panel-title">
            {year} 卷 · 本年行程<small>{pages.length} 程</small>
          </h3>
          <ol class="sh-list sh-list-trips">
            {pages.map((f) => {
              const t = String((f.frontmatter as Record<string, unknown> | undefined)?.title ?? f.slug)
              const { ord, name } = splitTripTitle(t)
              const n = tripOf(f)?.posts
              return (
                <li>
                  <a href={href(slug, String(f.slug))}>
                    <b>{ord.replace(/^第|程$/g, "") || "·"}</b>
                    {name}
                    {n ? <small>{n} 篇</small> : null}
                  </a>
                </li>
              )
            })}
          </ol>
        </section>
      </div>
    )
  }
  return null
}

SidePanels.displayName = "ShanhaiSidePanels"

export default (() => SidePanels) satisfies QuartzComponentConstructor
