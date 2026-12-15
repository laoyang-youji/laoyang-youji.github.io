/**
 * 等高线水印（参考《明日方舟：终末地》的地形线：线密、细、带针脚虚线，成组同心环与鞍部）。
 *
 * 图本身由 scripts/topo.py 生成，放在 shanhai/static/：
 *   topo-light.svg / topo-dark.svg   亮色、暗色两套线色（同一片地形）
 *   data/topo-crops.json             首页“十年九卷”九张卡片各自裁切的位置
 *
 * 构建时由下面的 ShanhaiStatic 发射器复制到网站的 static/shanhai/，
 * custom.scss 用相对地址 url("static/shanhai/topo-*.svg") 引用：
 * 只下载一次、浏览器缓存，不会让样式表或每个页面的 HTML 变大。
 */
import fs from "fs"
import path from "path"
import type { QuartzEmitterPlugin } from "../quartz/plugins/types"
import type { FilePath } from "../quartz/util/path"
import crops from "./data/topo-crops.json"

/** 九张卷册卡片的裁切起点（画布 1800×900 上的像素坐标），由 scripts/topo.py 挑选 */
export const TOPO_CROPS = (crops as { crops: [number, number][] }).crops

// 和 Quartz 自带的 Static 发射器一样，相对于运行 quartz build 的目录（blog/）
const SRC_DIR = path.join("shanhai", "static")

export const ShanhaiStatic: QuartzEmitterPlugin = () => ({
  name: "ShanhaiStatic",
  async *emit({ argv }) {
    if (!fs.existsSync(SRC_DIR)) return
    const outDir = path.join(argv.output, "static", "shanhai")
    await fs.promises.mkdir(outDir, { recursive: true })
    for (const name of await fs.promises.readdir(SRC_DIR)) {
      const dest = path.join(outDir, name) as FilePath
      await fs.promises.copyFile(path.join(SRC_DIR, name), dest)
      yield dest
    }
  },
  // 预览时改正文不需要重新复制这几张图
  async *partialEmit() {},
})
