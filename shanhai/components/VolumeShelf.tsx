import type {
  QuartzComponent,
  QuartzComponentConstructor,
  QuartzComponentProps,
} from "../../quartz/components/types"
import {
  FP,
  VOLUMES,
  cnNum,
  href,
  isHome,
  publishedSlugs,
  slugMap,
  splitTripTitle,
  volumeData,
  volumeKey,
  volumeLabel,
} from "../lib"

/**
 * 首页 · 十年九卷：按年份翻阅（2026 → 2016）。
 * 每卷一张代表照片 + 一句老杨自己的话（shanhai/data/volumes.json，卷封小图由 scripts/share_images.py 生成）。
 * 单年卷：点击直达年度页。2020–2022 合卷：点击就地展开，按年份分组列出三年的全部行程。
 * 篇数、行程名都从 content/ 实际文件统计，不写死。
 */
const shortName = (title: string) =>
  splitTripTitle(title)
    .name.replace(/^[春夏秋冬]+·/, "")
    .replace(/之[一二三四五六七八九十]$/, "")

const VolumeShelf: QuartzComponent = ({ fileData, allFiles }: QuartzComponentProps) => {
  const slug = fileData.slug as string
  if (!isHome(slug)) return null
  const published = publishedSlugs(allFiles)
  const realSlug = slugMap(allFiles)

  let panel: any = null
  const visible = VOLUMES.filter((v) => v.years.some((y) => published.has(`${y}/index`)))
  const cards = visible.map((v, idx) => {
    const years = v.years.filter((y) => published.has(`${y}/index`))
    if (years.length === 0) return null
    const trips = FP.trips.filter((t) => years.includes(t.year) && realSlug.has(t.slug))
    const names: string[] = []
    for (const t of trips) {
      const n = shortName(t.title)
      if (n && !names.includes(n)) names.push(n)
    }
    const posts = trips.reduce((s, t) => s + t.posts, 0)
    const label = volumeLabel({ no: v.no, years })
    const merged = years.length > 1
    const data = volumeData(volumeKey(v))
    const shown = names.slice(0, merged ? 5 : 6)

    const cover = (
      <span class="sh-vol-cover">
        {data?.photo ? (
          <img
            class="sh-vol-photo"
            src={`./static/shanhai/vol-${volumeKey(v)}.jpg`}
            alt=""
            loading="lazy"
            decoding="async"
            width={720}
            height={405}
          />
        ) : (
          <span class="sh-vol-photo is-empty" aria-hidden="true" />
        )}
        <span class={`sh-vol-year${merged ? " is-merged" : ""}`}>{label}</span>
        <span class="sh-vol-tag">
          {trips.length} 程 · {posts} 篇
        </span>
      </span>
    )
    const body = (
      <span class="sh-vol-body">
        {data?.theme && (
          <span class="sh-vol-theme" title={data.source ?? ""}>
            {data.theme}
          </span>
        )}
        <span class="sh-vol-places">
          {shown.join(" · ")}
          {names.length > shown.length ? " …" : ""}
        </span>
        <span class="sh-vol-meta">
          <span>
            第{cnNum(v.no)}卷{merged ? " · 合卷" : ""}
          </span>
          {merged ? (
            <span class="sh-vol-go">
              <span class="sh-when-closed">展开三年行程 ▾</span>
              <span class="sh-when-open">收起 ▴</span>
            </span>
          ) : (
            <span class="sh-vol-go">翻阅本卷 →</span>
          )}
        </span>
      </span>
    )

    if (!merged) {
      return (
        <li class="sh-vol" style={{ order: idx * 2 }}>
          <a class="sh-vol-link" href={href(slug, `${years[0]}/index`)}>
            {cover}
            {body}
          </a>
        </li>
      )
    }

    // 合卷：点卡片（<details> 开关，不依赖脚本）后，在这张卡片所在行的下面插入一整行，按年份分组列出三年行程。
    // 卡片和展开行都用 CSS order 排位：展开行排在“这一行最后一张卡片”之后（3 列 / 2 列 / 1 列各算一次）。
    const rowEnd = (cols: number) => Math.min(visible.length - 1, Math.ceil((idx + 1) / cols) * cols - 1)
    panel = (
      <li
        class="sh-vol-panel"
        id="sh-vol-panel"
        style={{ "--o3": rowEnd(3) * 2 + 1, "--o2": rowEnd(2) * 2 + 1, "--o1": rowEnd(1) * 2 + 1 } as any}
      >
        <div class="sh-vol-expand">
          {years.map((y) => {
            const ys = trips.filter((t) => t.year === y)
            const n = ys.reduce((s, t) => s + t.posts, 0)
            return (
              <section class="sh-vol-yeargroup">
                <h3>
                  <a href={href(slug, `${y}/index`)}>{y}</a>
                  <span>
                    {ys.length} 程 · {n} 篇
                  </span>
                </h3>
                <ol>
                  {ys.map((t) => {
                    const { ord, name } = splitTripTitle(t.title)
                    return (
                      <li>
                        <a href={href(slug, realSlug.get(t.slug)!)}>
                          <span class="sh-vol-ord">{ord}</span>
                          <span class="sh-vol-name">{name}</span>
                          <span class="sh-vol-n">{t.posts} 篇</span>
                        </a>
                      </li>
                    )
                  })}
                </ol>
                <a class="sh-vol-yearlink" href={href(slug, `${y}/index`)}>
                  {FP.reviews.some((r) => r.year === y) ? `${y} 年度页 · 岁末盘点 →` : `${y} 年度页 →`}
                </a>
              </section>
            )
          })}
        </div>
      </li>
    )
    return (
      <li class="sh-vol sh-vol-merged" style={{ order: idx * 2 }}>
        <details class="sh-vol-details">
          <summary class="sh-vol-link" aria-controls="sh-vol-panel">
            {cover}
            {body}
          </summary>
        </details>
      </li>
    )
  }).filter(Boolean)

  return (
    <section class="sh-section sh-volumes-section" id="volumes" aria-labelledby="sh-volumes-title">
      <div class="sh-section-head">
        <h2 class="sh-section-title" id="sh-volumes-title">
          十年{cnNum(cards.length)}卷 · 按年份翻阅
        </h2>
        <span class="sh-section-sub">按年份收录旅途见闻与岁末盘点</span>
      </div>
      <ul class="sh-volumes">
        {cards}
        {panel}
      </ul>
    </section>
  )
}

VolumeShelf.displayName = "ShanhaiVolumeShelf"

export default (() => VolumeShelf) satisfies QuartzComponentConstructor
