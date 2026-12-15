import type {
  QuartzComponent,
  QuartzComponentConstructor,
  QuartzComponentProps,
} from "../../quartz/components/types"
import { FP, href, isHome, slugMap, type Pin } from "../lib"
import china from "../data/china.json"
import world from "../data/world.json"
// @ts-ignore
import atlasScript from "../scripts/atlas.inline"

/**
 * 首页 · 老杨足迹地图
 *
 * 地图矢量直接复用 demo-preview.html：Albers 投影的中国 34 省区（含南海诸岛与西沙插图框）
 * 和世界地图，全部内嵌在页面里，离线可用、不依赖任何地图瓦片服务。
 * 图钉和行程卡片的数据来自 shanhai/data/footprints.json（scripts/footprints.py 扫描 content/ 生成），
 * 这里构建时再核对一遍：页面不存在的行程不会出现在地图上。
 */

type ChinaData = { viewBox: string; provinces: { name: string; d: string }[]; scsLines: string[]; scsContext: string[]; xisha: number[] }
type WorldData = { viewBox: string; countries: { name: string; d: string }[]; chinaOfficial: string }
const CN = china as ChinaData
const WD = world as WorldData

export type ClientTrip = { t: string; y: number; h: string; r: string; n: number; p: string }
export type ClientPin = {
  id: string
  label: string
  name: string
  prov?: string
  places: string[]
  trips: number[]
  years: number[]
  x: number
  y: number
  china?: boolean
  countries?: string[]
}

const LABEL_GAP = 8

function PinMark({ pin, mode }: { pin: Pin; mode: "china" | "world" }) {
  const left = pin.dir === "left"
  const trips = pin.trips.length
  return (
    <g
      class={`sh-pin${pin.china ? " sh-pin-home" : ""}`}
      data-pin={pin.id}
      data-mode={mode}
      data-years={pin.years.join(" ")}
      transform={`translate(${pin.x} ${pin.y})`}
      tabIndex={0}
      role="button"
      aria-label={`${pin.label}${trips ? `：${trips} 程游记` : ""}`}
    >
      <g class="sh-pin-inner">
        <circle class="sh-pin-halo" r="8.5" />
        <circle class="sh-pin-core" r="4.3" />
        <text
          class="sh-pin-label"
          x={left ? -LABEL_GAP : LABEL_GAP}
          y="3.6"
          text-anchor={left ? "end" : "start"}
        >
          {pin.label}
        </text>
      </g>
    </g>
  )
}

function arc(a: { x: number; y: number }, b: { x: number; y: number }, lift: number) {
  const mx = (a.x + b.x) / 2
  const my = (a.y + b.y) / 2 - Math.hypot(a.x - b.x, a.y - b.y) * lift
  return `M${a.x},${a.y} Q${mx.toFixed(1)},${my.toFixed(1)} ${b.x},${b.y}`
}

const HomeAtlas: QuartzComponent = ({ fileData, allFiles }: QuartzComponentProps) => {
  const slug = fileData.slug as string
  if (!isHome(slug)) return null

  // ---- 构建时核对：只保留真实存在的页面
  const realSlug = slugMap(allFiles)
  const keep = new Map<number, number>()
  const trips: ClientTrip[] = []
  FP.trips.forEach((t, i) => {
    const target = realSlug.get(t.slug)
    if (!target) {
      console.warn(`[山海] 足迹地图：找不到页面 ${t.slug}.md，已跳过`)
      return
    }
    keep.set(i, trips.length)
    trips.push({ t: t.title, y: t.year, h: href(slug, target), r: t.range, n: t.posts, p: t.places })
  })
  const remap = (p: Pin): Pin => {
    const tl = p.trips.filter((i) => keep.has(i)).map((i) => keep.get(i)!)
    return { ...p, trips: tl, years: [...new Set(tl.map((i) => trips[i].y))].sort() }
  }
  const cnPins = FP.cn.pins.map(remap).filter((p) => p.trips.length > 0)
  const worldPins = FP.world.pins.map(remap).filter((p) => p.china || p.trips.length > 0)

  const provYears = new Map<string, number[]>()
  for (const p of cnPins) {
    if (!p.prov) continue
    const ys = new Set([...(provYears.get(p.prov) ?? []), ...p.years])
    provYears.set(p.prov, [...ys].sort())
  }
  const allYears = [...new Set(trips.map((t) => t.y))].sort((a, b) => b - a)

  const visited = new Set(FP.world.visited)
  const transit = new Set(FP.world.transit)
  const beijing = cnPins.find((p) => p.prov === "北京市")
  const homeW = worldPins.find((p) => p.china)

  // 默认展开最近一次旅行所在的省区（trips 按“年份/序号”排列，最后一条最新）
  const latest = trips.length - 1
  const defaultPin =
    cnPins.find((p) => p.trips.includes(latest) && !p.inset) ?? cnPins[cnPins.length - 1]

  const clientPins = (ps: Pin[]): ClientPin[] =>
    ps.map((p) => ({
      id: p.id,
      label: p.label,
      name: p.name ?? `${p.label}${p.places.length ? " · " + p.places.slice(0, 4).join(" / ") : ""}`,
      prov: p.prov,
      places: p.places,
      trips: p.trips,
      years: p.years,
      x: p.x,
      y: p.y,
      china: p.china,
      countries: p.countries,
    }))

  const data = {
    trips,
    cn: clientPins(cnPins),
    world: clientPins(worldPins),
    recorded: [...provYears.keys()],
    countryNames: FP.world.countryNames,
    defaultPin: defaultPin?.id,
    reviewHref: href(slug, "2016/index", "序--岁末盘点"),
  }
  const json = JSON.stringify(data).replace(/</g, "\\u003c")

  const worldSvg = (
    <svg
      class="sh-map sh-map-world"
      data-map="world"
      viewBox={WD.viewBox}
      data-viewbox={WD.viewBox}
      role="img"
      aria-label="世界足迹地图"
    >
      <g class="sh-graticule">
        <line x1="280" y1="100" x2="745" y2="100" />
        <line x1="280" y1="185" x2="745" y2="185" />
        <line x1="280" y1="265" x2="745" y2="265" />
      </g>
      <g class="sh-lands">
        {WD.countries.map((c) => {
          const cls =
            c.name === "China" || c.name === "Taiwan"
              ? "sh-land is-home"
              : visited.has(c.name)
                ? "sh-land is-visited"
                : transit.has(c.name)
                  ? "sh-land is-transit"
                  : "sh-land"
          return <path class={cls} d={c.d} data-country={c.name} />
        })}
        {/* 中国国界以中国地图数据为准（含台湾省、藏南等），覆盖在世界地图上 */}
        <path class="sh-land is-home sh-china-official" d={WD.chinaOfficial} data-country="China" />
      </g>
      <g class="sh-arcs">
        {homeW &&
          worldPins
            .filter((p) => !p.china)
            .map((p) => (
              <path
                class="sh-arc"
                d={`M${homeW.x},${homeW.y} Q${((homeW.x + p.x) / 2).toFixed(1)},${(Math.min(homeW.y, p.y) - 34).toFixed(1)} ${p.x},${p.y}`}
                data-years={p.years.join(" ")}
              />
            ))}
      </g>
      <g class="sh-pins">
        {worldPins.map((p) => (
          <PinMark pin={p} mode="world" />
        ))}
      </g>
    </svg>
  )

  return (
    <section class="sh-section sh-atlas-section" id="atlas" aria-labelledby="sh-atlas-title">
      <div class="sh-section-head">
        <h2 class="sh-section-title" id="sh-atlas-title">
          老杨足迹地图
        </h2>
        <span class="sh-section-sub">点省份或橘红图钉，下方列出那里的游记</span>
      </div>
      <div class="sh-atlas" data-mode="china" data-year="all">
        <div class="sh-atlas-toolbar">
          <div class="sh-atlas-tabs" role="tablist" aria-label="地图">
            <button type="button" class="sh-atlas-tab is-active" data-mode="china" role="tab" aria-selected="true">
              中国足迹（34 省区）
            </button>
            <button type="button" class="sh-atlas-tab" data-mode="world" role="tab" aria-selected="false">
              世界足迹（亚欧行记）
            </button>
          </div>
          <div class="sh-year-chips" role="group" aria-label="按年份筛选">
            <button type="button" class="sh-chip is-active" data-year="all">
              全部年份
            </button>
            {allYears.map((y) => (
              <button type="button" class="sh-chip" data-year={String(y)}>
                {y}
              </button>
            ))}
          </div>
          {/* 手机上年份按钮一行放不下，换成下拉选择（custom.scss 第 17 节切换显示） */}
          <label class="sh-year-select">
            <span class="sh-visually-hidden">按年份筛选</span>
            <select aria-label="按年份筛选足迹">
              <option value="all">全部年份</option>
              {allYears.map((y) => (
                <option value={String(y)}>
                  {y} 年 · {trips.filter((t) => t.y === y).length} 程
                </option>
              ))}
            </select>
          </label>
        </div>

        <div class="sh-atlas-stage">
          <div class="sh-atlas-controls">
            <button type="button" class="sh-atlas-ctrl" data-zoom="in" title="放大" aria-label="放大">
              +
            </button>
            <button type="button" class="sh-atlas-ctrl" data-zoom="out" title="缩小" aria-label="缩小">
              −
            </button>
            <button type="button" class="sh-atlas-ctrl" data-zoom="reset" title="复位" aria-label="复位">
              ↺
            </button>
          </div>
          <div class="sh-atlas-tooltip" role="tooltip" aria-hidden="true"></div>

          <svg
            class="sh-map sh-map-china"
            data-map="china"
            viewBox={CN.viewBox}
            data-viewbox={CN.viewBox}
            role="img"
            aria-label="中国足迹地图（34 个省级行政区，含南海诸岛）"
          >
            <g class="sh-graticule">
              <line x1="40" y1="140" x2="780" y2="140" />
              <line x1="40" y1="280" x2="780" y2="280" />
              <line x1="40" y1="420" x2="780" y2="420" />
              <line x1="210" y1="20" x2="210" y2="565" />
              <line x1="410" y1="20" x2="410" y2="565" />
              <line x1="610" y1="20" x2="610" y2="565" />
            </g>
            <g class="sh-provs">
              {CN.provinces.map((p) => {
                const ys = provYears.get(p.name)
                return (
                  <path
                    class={`sh-prov ${ys ? "is-recorded" : "is-pre"}`}
                    d={p.d}
                    data-prov={p.name}
                    data-years={ys ? ys.join(" ") : ""}
                  />
                )
              })}
            </g>
            <g class="sh-arcs">
              {beijing &&
                cnPins
                  .filter((p) => p !== beijing && !p.inset)
                  .map((p) => <path class="sh-arc" d={arc(beijing, p, 0.14)} data-years={p.years.join(" ")} />)}
            </g>
            <g class="sh-scs" aria-label="南海诸岛">
              <rect class="sh-scs-frame" x="668" y="452" width="112" height="148" rx="6" />
              <text class="sh-scs-title" x="676" y="467">
                南海诸岛
              </text>
              {CN.scsContext.map((d) => (
                <path class="sh-scs-land" d={d} />
              ))}
              {CN.scsLines.map((d) => (
                <path class="sh-scs-line" d={d} />
              ))}
            </g>
            <g class="sh-pins">
              {cnPins.map((p) => (
                <PinMark pin={p} mode="china" />
              ))}
            </g>
          </svg>

          {/* 世界地图第一次切换时才放进页面，手机上首屏更轻 */}
          <template class="sh-world-template">{worldSvg}</template>

          <div class="sh-atlas-legend" data-for="china">
            <span class="sh-legend-item">
              <i class="sh-swatch is-recorded"></i>2016–2026 有游记
            </span>
            <span class="sh-legend-item">
              <i class="sh-swatch is-pre"></i>早年已打卡
            </span>
            <span class="sh-legend-item">
              <i class="sh-legend-dot"></i>行程图钉
            </span>
          </div>
          <div class="sh-atlas-legend" data-for="world" hidden>
            <span class="sh-legend-item">
              <i class="sh-swatch is-visited"></i>到访国家
            </span>
            <span class="sh-legend-item">
              <i class="sh-swatch is-transit"></i>途经
            </span>
            <span class="sh-legend-item">
              <i class="sh-legend-dot"></i>行程图钉
            </span>
          </div>
        </div>

        <div class="sh-atlas-drawer" aria-live="polite">
          <p class="sh-drawer-hint">点击地图上的省份或橘红图钉，这里会列出对应的游记。</p>
        </div>
        <script type="application/json" class="sh-atlas-data" dangerouslySetInnerHTML={{ __html: json }} />
      </div>
    </section>
  )
}

HomeAtlas.displayName = "ShanhaiHomeAtlas"
HomeAtlas.afterDOMLoaded = atlasScript

export default (() => HomeAtlas) satisfies QuartzComponentConstructor
