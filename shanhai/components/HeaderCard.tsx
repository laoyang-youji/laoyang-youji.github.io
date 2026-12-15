import type {
  QuartzComponent,
  QuartzComponentConstructor,
  QuartzComponentProps,
} from "../../quartz/components/types"
import { concatenateResources } from "../../quartz/util/resources"
import {
  FP,
  VOLUMES,
  cnNum,
  href,
  isHome,
  readingMinutes,
  splitDescription,
  randomTripProps,
  splitTripTitle,
  tripOf,
  tripYearOf,
  volumeLabel,
  volumeOf,
  yearIndexOf,
} from "../lib"

type Opts = { fallbackTitle?: QuartzComponent; fallbackMeta?: QuartzComponent }

const QUOTE = "旅行路途中，用眼睛和心去发现，学会欣赏和尊重这个世界的不同，我要做个有思想的行者。"

function HomeHero({ fileData, allFiles }: QuartzComponentProps) {
  const slug = fileData.slug as string
  const years = VOLUMES.flatMap((v) => v.years)
  const first = Math.min(...years)
  const last = Math.max(...years)
  return (
    <header class="sh-hero">
      <div class="sh-hero-kicker">TRAVELOGUE · {first}—{last}</div>
      <h1 class="sh-hero-title">
        老杨游记<span class="sh-hero-sub">山海地理志</span>
      </h1>
      <blockquote class="sh-hero-quote">
        <p>「{QUOTE}」</p>
        <cite>
          —— 老杨，<a href={href(slug, "2017/index", "序--岁末盘点")}>2017 年岁末盘点</a>
        </cite>
      </blockquote>
      <div class="sh-hero-stats">
        <span class="sh-stat">
          <strong>
            {first}–{last}
          </strong>
          十年行记
        </span>
        <span class="sh-stat">
          <strong>{VOLUMES.length}</strong>卷成册
        </span>
        <span class="sh-stat">
          <strong class="sh-accent">34</strong>省区足迹
        </span>
        <span class="sh-stat">
          <strong>{FP.stats.countries}</strong>国亚欧行记
        </span>
      </div>
      <nav class="sh-hero-jump" aria-label="首页导航">
        <a href="#atlas">
          从足迹地图出发
        </a>
        <a href="#volumes">
          按年份翻阅十年九卷
        </a>
        <a class="sh-random" {...randomTripProps(slug, allFiles)}>
          随老杨去远方
        </a>
      </nav>
    </header>
  )
}

function TripHeader(props: QuartzComponentProps) {
  const { fileData } = props
  const slug = fileData.slug as string
  const year = Number(tripYearOf(slug))
  const fm = (fileData.frontmatter ?? {}) as Record<string, unknown>
  const title = String(fm.title ?? "")
  const { ord, name } = splitTripTitle(title)
  const desc = splitDescription(fm.description as string | undefined)
  const trip = tripOf(fileData)
  const vol = volumeOf(year)
  const posts = trip?.posts ?? (desc.posts ? parseInt(desc.posts, 10) : 0)
  const range = trip?.range || desc.date
  const minutes = readingMinutes(fileData.text as string | undefined)
  const pin = trip ? FP.cn.pins.find((p) => p.trips.includes(trip.index)) ??
    FP.world.pins.find((p) => p.trips.includes(trip.index)) : undefined
  return (
    <header class="sh-headcard sh-headcard-trip">
      <div class="sh-badges">
        <a class="sh-badge" href={href(slug, `${year}/index`)}>
          {year} 卷{ord ? ` · ${ord}` : ""}
        </a>
        {vol && <span class="sh-badge sh-badge-soft">第{cnNum(vol.no)}卷</span>}
      </div>
      <h1 class="article-title sh-title">{name}</h1>
      {desc.places && <p class="sh-route">{desc.places}</p>}
      <p class="sh-meta-row">
        {range && <span class="sh-meta-date">{range}</span>}
        {posts > 0 && <span>{posts} 篇</span>}
        {minutes > 0 && <span>约 {minutes} 分钟读完</span>}
        {pin && (
          <a class="sh-meta-map" href={href(slug, "index") + `?pin=${encodeURIComponent(pin.id)}#atlas`}>
            在足迹地图中定位
          </a>
        )}
      </p>
    </header>
  )
}

function YearHeader(props: QuartzComponentProps) {
  const { fileData, allFiles } = props
  const slug = fileData.slug as string
  const year = Number(yearIndexOf(slug))
  const vol = volumeOf(year)
  const pages = allFiles
    .filter((f) => (f.slug as string)?.startsWith(`${year}/`) && !(f.slug as string).endsWith("/index"))
    .sort((a, b) => String(a.slug).localeCompare(String(b.slug), "zh-CN", { numeric: true }))
  const names = pages.map((f) => {
    const t = String((f.frontmatter as Record<string, unknown> | undefined)?.title ?? "")
    return splitTripTitle(t).name.replace(/^[春夏秋冬]+·/, "")
  })
  const posts = FP.trips.filter((t) => t.year === year).reduce((s, t) => s + t.posts, 0)
  const review = FP.reviews.find((r) => r.year === year)
  return (
    <header class="sh-headcard sh-headcard-year">
      <div class="sh-badges">
        {vol && (
          <span class="sh-badge">
            第{cnNum(vol.no)}卷{vol.years.length > 1 ? ` · ${volumeLabel(vol)} 合卷` : ""}
          </span>
        )}
        <span class="sh-badge sh-badge-soft">山海十年</span>
      </div>
      <h1 class="article-title sh-title">{year}</h1>
      {names.length > 0 && <p class="sh-route">{names.join(" · ")}</p>}
      <p class="sh-meta-row">
        <span>{pages.length} 程</span>
        {posts > 0 && <span>{posts} 篇</span>}
        {review && (
          <a href={`#${review.anchor}`}>
            序 · 岁末盘点
          </a>
        )}
      </p>
    </header>
  )
}

export default ((opts?: Opts) => {
  const Fallback = opts?.fallbackTitle
  const Meta = opts?.fallbackMeta
  const HeaderCard: QuartzComponent = (props: QuartzComponentProps) => {
    const slug = props.fileData.slug as string | undefined
    if (isHome(slug)) return <HomeHero {...props} />
    if (tripYearOf(slug)) return <TripHeader {...props} />
    if (yearIndexOf(slug)) return <YearHeader {...props} />
    if (!Fallback && !Meta) return null
    return (
      <header class="sh-headcard">
        {Fallback && <Fallback {...props} />}
        {Meta && <Meta {...props} />}
      </header>
    )
  }
  HeaderCard.displayName = "ShanhaiHeaderCard"
  HeaderCard.css = concatenateResources(Fallback?.css, Meta?.css)
  HeaderCard.beforeDOMLoaded = concatenateResources(Fallback?.beforeDOMLoaded, Meta?.beforeDOMLoaded)
  HeaderCard.afterDOMLoaded = concatenateResources(Fallback?.afterDOMLoaded, Meta?.afterDOMLoaded)
  return HeaderCard
}) satisfies QuartzComponentConstructor<Opts>
