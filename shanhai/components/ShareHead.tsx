import fs from "fs"
import path from "path"
import HeadConstructor from "../../quartz/components/Head"
import type { QuartzComponent, QuartzComponentProps } from "../../quartz/components/types"
import { volumeKey, volumeOf } from "../lib"

/**
 * 包一层 Quartz 自带的 <head>，只改三件事（不动 quartz/ 源码）：
 * 1. 首页浏览器标题：frontmatter 的 htmlTitle（“行者无疆｜老杨游记”），
 *    避免出现“老杨游记 · 老杨游记”；其他页面保持“第九程 · 大理 · 老杨游记”。
 * 2. 分享图：不再用 Quartz 的默认标志图。
 *    首页 → share-home.jpg；年度页 → 所在卷的 share-<卷>.jpg；每一程 → 本程的第一张照片。
 *    图由 scripts/share_images.py 生成，放在 shanhai/static/（网站 static/shanhai/）。
 * 3. 补上 QQ / 部分国内应用读取的 itemprop 信息。
 *
 * 注意：分享图必须是带域名的完整地址，baseUrl 改成正式域名后重新 build 才对。
 */
const BaseHead = HeadConstructor()

type VNode = { type?: unknown; props?: Record<string, any> }

/** 本程页面里第一张照片（![[xxx.jpg]]），用作这一程的分享图 */
const firstImageCache = new Map<string, string | null>()
function firstImageOf(filePath?: string): string | null {
  if (!filePath) return null
  if (firstImageCache.has(filePath)) return firstImageCache.get(filePath)!
  let found: string | null = null
  try {
    const raw = fs.readFileSync(path.resolve(filePath), "utf-8")
    const m = raw.match(/!\[\[([^\]|#]+\.(?:jpe?g|png|webp))/i)
    if (m) found = m[1].trim()
  } catch {
    found = null
  }
  firstImageCache.set(filePath, found)
  return found
}

function shareImageFor(slug: string, filePath?: string): { path: string; generated: boolean } {
  const vkey = (y: number) => {
    const v = volumeOf(y)
    return v ? volumeKey(v) : null
  }
  if (slug === "index") return { path: "static/shanhai/share-home.jpg", generated: true }
  const yi = slug.match(/^(\d{4})\/index$/)
  if (yi) {
    const k = vkey(Number(yi[1]))
    if (k) return { path: `static/shanhai/share-${k}.jpg`, generated: true }
  }
  const trip = slug.match(/^(\d{4})\//)
  if (trip) {
    const img = firstImageOf(filePath)
    if (img && /^\d{4}-/.test(img)) return { path: `${img.slice(0, 4)}/assets/${img}`, generated: false }
    const k = vkey(Number(trip[1]))
    if (k) return { path: `static/shanhai/share-${k}.jpg`, generated: true }
  }
  return { path: "static/shanhai/share-home.jpg", generated: true }
}

function walk(node: any, fn: (n: VNode) => VNode | null): any {
  if (Array.isArray(node)) return node.map((c) => walk(c, fn))
  if (!node || typeof node !== "object") return node
  const replaced = fn(node)
  if (replaced !== node) return replaced
  if (node.props && "children" in node.props) {
    node.props = { ...node.props, children: walk(node.props.children, fn) }
  }
  return node
}

const ShareHead: QuartzComponent = (props: QuartzComponentProps) => {
  const vnode = BaseHead(props) as unknown as VNode
  const { cfg, fileData } = props
  const slug = String(fileData.slug ?? "")
  const fm = (fileData.frontmatter ?? {}) as Record<string, unknown>
  const customTitle = typeof fm.htmlTitle === "string" && fm.htmlTitle.trim() ? fm.htmlTitle.trim() : null

  const base = `https://${cfg.baseUrl ?? "example.com"}`.replace(/\/$/, "")
  const img = shareImageFor(slug, fileData.filePath as string | undefined)
  const imgUrl = `${base}/${encodeURI(img.path)}`

  let title: string | null = null
  let description = ""
  const out = walk(vnode, (n) => {
    if (n.type === "title") {
      if (customTitle) return { ...n, props: { ...n.props, children: customTitle } }
      title = String(Array.isArray(n.props?.children) ? n.props!.children.join("") : n.props?.children ?? "")
      return n
    }
    if (n.type !== "meta" || !n.props) return n
    const key = n.props.property ?? n.props.name
    if (key === "description") description = String(n.props.content ?? "")
    if (customTitle && (key === "og:title" || key === "twitter:title")) {
      return { ...n, props: { ...n.props, content: customTitle } }
    }
    if (key === "og:image" || key === "og:image:url" || key === "twitter:image") {
      return { ...n, props: { ...n.props, content: imgUrl } }
    }
    if (key === "og:image:type") return { ...n, props: { ...n.props, content: "image/jpeg" } }
    return n
  }) as VNode

  const finalTitle = customTitle ?? title ?? cfg.pageTitle
  const extra = [
    <meta itemProp="name" content={finalTitle} />,
    <meta itemProp="description" content={description} />,
    <meta itemProp="image" content={imgUrl} />,
    ...(img.generated
      ? [<meta property="og:image:width" content="1200" />, <meta property="og:image:height" content="630" />]
      : []),
  ]
  const children = out.props?.children
  out.props = { ...out.props, children: [...(Array.isArray(children) ? children : [children]), ...extra] }
  return out as any
}

ShareHead.displayName = "ShanhaiShareHead"

export default ShareHead
