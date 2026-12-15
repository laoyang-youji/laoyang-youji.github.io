/**
 * 山海地理志 · 老杨游记的站点组件
 *
 * 全部通过 quartz.ts 的 TypeScript 布局覆盖（Quartz 5 官方支持的 layout override）接入，
 * 不改 quartz/ 下的任何源码，也不需要 npm install 或创建符号链接（Windows 上无需开发者模式）。
 *
 *   左栏    PageTitle（CSS 加指南针与副标题） + 工具条（搜索 / 暗色 / 阅读模式 + A+/A− 字号）+ 游记目录
 *   正文上  面包屑 + 标题卡片（首页换成 Hero 横幅）
 *   正文下  首页：那年今日 + 足迹地图 + 十年九卷书架；每一程：上一程 / 随机一程 / 下一程
 *   右栏    本篇行程目录 + 本程坐标；首页：岁末盘点合集 + 足迹速览
 *   页脚    来源说明 + 献词 + Powered by Quartz
 *   全站    等高线水印 + 点阵底纹（contour.ts / scripts/topo.py）、全屏灯箱、字体异步加载、表情符号彩色显示（emoji.ts）
 *
 * 所有样式都在 quartz/styles/custom.scss 里，这里的组件只输出结构和脚本。
 */
import { componentRegistry } from "../quartz/components/registry"
import type { QuartzComponent } from "../quartz/components/types"
import type { LayoutOverrides, QuartzLayout } from "../quartz/plugins/loader/config-loader"
import type { FullPageLayout } from "../quartz/cfg"
import { withShanhaiToolbar } from "./components/Toolbar"
import HeaderCard from "./components/HeaderCard"
import HomeAtlas from "./components/HomeAtlas"
import VolumeShelf from "./components/VolumeShelf"
import OnThisDay from "./components/OnThisDay"
import TripPager from "./components/TripPager"
import SidePanels from "./components/SidePanels"
import ShareHead from "./components/ShareHead"
import ShanhaiFooter from "./components/Footer"
import { ShanhaiEmoji } from "./emoji"
import { ShanhaiStatic } from "./contour"
import { ShanhaiDays } from "./onthisday"
import { ShanhaiImageSize } from "./imagesize"

/**
 * 游记目录排序：年份文件夹 2026 → 2016 倒序（最新在上），同一年里仍按 01-、02- 行程先后。
 * 这个函数会被序列化后在浏览器里执行（explorer 插件的 sortFn），所以必须自包含、不引用外部变量。
 */
const explorerSort = (a: any, b: any) => {
  if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1
  const x = String(a.slugSegment || "")
  const y = String(b.slugSegment || "")
  if (a.isFolder && b.isFolder && /^\d{4}$/.test(x) && /^\d{4}$/.test(y)) {
    return x < y ? 1 : x > y ? -1 : 0
  }
  return x.localeCompare(y, "zh-CN", { numeric: true })
}

/** 必须在 loadQuartzConfig() 之前调用：给需要 JS 回调的插件选项登记覆盖值。 */
export function prepareShanhai() {
  componentRegistry.setOptionOverrides("@quartz-community/explorer", { sortFn: explorerSort })
}

const nameOf = (c: QuartzComponent | undefined) =>
  (c as { displayName?: string })?.displayName || (c as { name?: string })?.name || ""

/** 把左栏里的工具条（Flex：搜索 / 暗色 / 阅读模式）换成带 A+/A− 的版本 */
function patchLeft(left: QuartzComponent[] | undefined): QuartzComponent[] | undefined {
  if (!left) return left
  let done = false
  const out = left.map((c) => {
    if (!done && nameOf(c) === "Flex") {
      done = true
      return withShanhaiToolbar(c)
    }
    return c
  })
  // 没找到工具条（例如以后关掉了搜索）时，单独放一个字号按钮
  if (!done) out.splice(Math.min(1, out.length), 0, withShanhaiToolbar())
  return out
}

/** 正文上方：保留面包屑，其余（标题 / 日期阅读时长 / 短链接）放进标题卡片 */
function patchBeforeBody(before: QuartzComponent[] | undefined): QuartzComponent[] {
  const list = before ?? []
  const crumbs = list.filter((c) => nameOf(c) === "ConditionalRender")
  const meta = list.find((c) => nameOf(c) === "ContentMetadata")
  const title = list.find((c) => nameOf(c) === "ArticleTitle")
  const rest = list.filter(
    (c) => !crumbs.includes(c) && c !== meta && c !== title,
  )
  return [...crumbs, HeaderCard({ fallbackTitle: title, fallbackMeta: meta }), ...rest]
}

export function shanhaiLayout(base: QuartzLayout): LayoutOverrides {
  const d = base.defaults
  const right = [...(d.right ?? []), SidePanels()]
  const afterBody = [...(d.afterBody ?? []), OnThisDay(), HomeAtlas(), VolumeShelf(), TripPager()]
  // 页脚：来源说明 + 献词 + Powered by Quartz（components/Footer.tsx）
  const footer = [ShanhaiFooter()]
  const defaults: Partial<FullPageLayout> = {
    // 浏览器标题与分享图（见 components/ShareHead.tsx）
    head: ShareHead,
    left: patchLeft(d.left),
    beforeBody: patchBeforeBody(d.beforeBody),
    right,
    afterBody,
    footer,
  }

  const byPageType: Record<string, Partial<FullPageLayout>> = {}
  for (const [pageType, l] of Object.entries(base.byPageType)) {
    const o: Partial<FullPageLayout> = { ...l, head: ShareHead }
    if (l.footer) o.footer = footer
    if (l.left && l.left.length > 0) o.left = patchLeft(l.left)
    if (l.beforeBody && l.beforeBody.length > 0) o.beforeBody = patchBeforeBody(l.beforeBody)
    if (pageType === "folder") {
      // 年度页：右栏放本年目录（序 · 岁末盘点里的每条）和本卷信息
      o.right = right
    }
    byPageType[pageType] = o
  }
  return { defaults, byPageType }
}

/**
 * 额外的 transformer（在 quartz.ts 里加入 config.plugins.transformers）：
 * 表情符号用彩色字体（emoji.ts）；正文照片写入真实宽高，跳转锚点不再被懒加载的照片顶偏（imagesize.ts）
 */
export const shanhaiTransformers = () => [ShanhaiEmoji(), ShanhaiImageSize()]

/** 把 shanhai/static/ 里的图复制到网站 static/shanhai/；生成「那年今日」用的 days.json */
export const shanhaiEmitters = () => [ShanhaiStatic(), ShanhaiDays()]
