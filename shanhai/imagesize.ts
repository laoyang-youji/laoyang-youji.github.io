/**
 * 正文照片写入真实宽高（width / height），浏览器在照片下载之前就能按比例留好位置。
 *
 * 照片都是懒加载的：以前没有宽高，没加载的照片高度是 0，读者从「那年今日」、目录或岁末盘点
 * 跳到某一篇时，上方的照片陆续加载、把页面撑开，目标标题就被顶到下面去了（实测偏差两千多像素）。
 * 有了宽高，相册网格、单张大图在加载前后的高度一样，跳转位置不会再漂移；也顺带让懒加载真正生效
 * （以前高度为 0 的照片都挤在屏幕附近，会被一次性全部下载）。
 *
 * 只读照片文件头（不解码整张图），5000 多张图几秒内完成，结果缓存在内存里，预览时改正文不会重读。
 * 只改生成的网页，不改 content/ 里的 Markdown 和照片。手机拍的照片带 EXIF 旋转信息的，也会按显示方向换算宽高。
 */
import fs from "fs"
import path from "path"
import { visit } from "unist-util-visit"
import type { Root, Element } from "hast"

const IMAGE = /\.(jpe?g|png|webp|gif)$/i
/** 单张大图的最大显示高度，和 custom.scss 第 8 节里的 max-height 保持一致 */
const SINGLE_MAX_H = 560

let fileIndex: Map<string, string> | undefined
let indexedAt = 0
const sizeCache = new Map<string, [number, number] | null>()

/** content/ 下所有照片：文件名 → 完整路径（照片命名为 2019-05-138.jpg，全站唯一） */
function indexImages(dir: string) {
  const map = new Map<string, string>()
  const walk = (d: string) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      if (ent.name.startsWith(".")) continue
      const p = path.join(d, ent.name)
      if (ent.isDirectory()) walk(p)
      else if (IMAGE.test(ent.name) && !map.has(ent.name)) map.set(ent.name, p)
    }
  }
  if (fs.existsSync(dir)) walk(dir)
  return map
}

function readHead(file: string, bytes: number): Buffer {
  const fd = fs.openSync(file, "r")
  try {
    const buf = Buffer.alloc(bytes)
    const n = fs.readSync(fd, buf, 0, bytes, 0)
    return buf.subarray(0, n)
  } finally {
    fs.closeSync(fd)
  }
}

/** EXIF 里的方向（1–8）；5–8 表示照片要转 90°，显示时宽高互换 */
function exifOrientation(b: Buffer, start: number, end: number): number {
  if (b.toString("latin1", start, start + 6) !== "Exif\0\0") return 1
  const t = start + 6
  const le = b.toString("latin1", t, t + 2) === "II"
  const u16 = (o: number) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o))
  const u32 = (o: number) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o))
  if (t + 8 > end) return 1
  const ifd = t + u32(t + 4)
  if (ifd + 2 > end) return 1
  const count = u16(ifd)
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + i * 12
    if (e + 12 > end) break
    if (u16(e) === 0x0112) return u16(e + 8)
  }
  return 1
}

function jpegSize(b: Buffer): [number, number] | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null
  let i = 2
  let orientation = 1
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) {
      i++
      continue
    }
    const marker = b[i + 1]
    if (marker === 0xff) {
      i++
      continue
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2
      continue
    }
    const len = b.readUInt16BE(i + 2)
    if (marker === 0xe1) orientation = exifOrientation(b, i + 4, Math.min(b.length, i + 2 + len))
    // SOF0–SOF15（不含 DHT C4、JPG C8、DAC CC）
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (i + 9 > b.length) return null
      const h = b.readUInt16BE(i + 5)
      const w = b.readUInt16BE(i + 7)
      if (!w || !h) return null
      return orientation >= 5 && orientation <= 8 ? [h, w] : [w, h]
    }
    i += 2 + len
  }
  return null
}

function pngSize(b: Buffer): [number, number] | null {
  if (b.length < 24 || b.toString("latin1", 1, 4) !== "PNG") return null
  return [b.readUInt32BE(16), b.readUInt32BE(20)]
}

export function imageSize(file: string): [number, number] | null {
  if (sizeCache.has(file)) return sizeCache.get(file)!
  let size: [number, number] | null = null
  try {
    let head = readHead(file, 128 * 1024)
    size = pngSize(head) ?? jpegSize(head)
    // 极少数照片的 EXIF 缩略图很大，尺寸信息在更后面：整张读进来再找
    if (!size && head[0] === 0xff) size = jpegSize(fs.readFileSync(file))
  } catch {
    size = null
  }
  sizeCache.set(file, size)
  return size
}

function rehypeImageSize(contentDir: string) {
  return () => (tree: Root) => {
    if (!fileIndex) {
      fileIndex = indexImages(contentDir)
      indexedAt = Date.now()
    }
    visit(tree, "element", (node: Element) => {
      if (node.tagName !== "img") return
      const props = (node.properties ??= {})
      if (props.width || props.height) return
      const src = String(props.src ?? "")
      if (!src || /^(?:[a-z]+:)?\/\//i.test(src) || src.startsWith("data:")) return
      let name = src.split(/[?#]/)[0].split("/").pop() ?? ""
      try {
        name = decodeURIComponent(name)
      } catch {}
      let file = fileIndex!.get(name)
      // 预览时新加的照片：最多每 5 秒重新扫描一次文件夹
      if (!file && IMAGE.test(name) && Date.now() - indexedAt > 5000) {
        fileIndex = indexImages(contentDir)
        indexedAt = Date.now()
        file = fileIndex.get(name)
      }
      const size = file ? imageSize(file) : null
      if (!size) return
      const [w, h] = size
      props.width = w
      props.height = h
      // 单独成段的大图用的显示宽度 = min(原图宽, 最大高度 × 宽高比)，提前写好，不必等照片下载完再算
      // （custom.scss 第 8 节只在“一段里只有这一张图”时用它；相册网格里的照片按列宽排）
      const shown = Math.round(Math.min(w, (SINGLE_MAX_H * w) / h))
      props.style = `${props.style ? String(props.style) + ";" : ""}--sh-img-w:${shown}px`
    })
  }
}

export const ShanhaiImageSize = () => ({
  name: "ShanhaiImageSize",
  htmlPlugins(ctx: { argv: { directory: string } }) {
    return [rehypeImageSize(ctx.argv.directory)]
  },
})
