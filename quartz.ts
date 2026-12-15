import { loadQuartzConfig, loadQuartzLayout } from "./quartz/plugins/loader/config-loader"
import { prepareShanhai, shanhaiEmitters, shanhaiLayout, shanhaiTransformers } from "./shanhai"

// 山海地理志：游记目录倒序等需要 JS 回调的插件选项，要在 loadQuartzConfig() 之前登记
prepareShanhai()

const config = await loadQuartzConfig()
// 正文里的表情符号用系统彩色字体显示（只改生成的网页，不改 Markdown 原文）
config.plugins.transformers.push(...shanhaiTransformers())
// 等高线水印图（shanhai/static/ → 网站 static/shanhai/）
config.plugins.emitters.push(...shanhaiEmitters())
export default config

// 先按 quartz.config.yaml 生成默认布局，再接入 shanhai/ 里的自定义组件
// （首页 Hero / 足迹地图 / 十年九卷、标题卡片、右栏、A+/A− 字号、灯箱）
export const layout = await loadQuartzLayout(shanhaiLayout(await loadQuartzLayout()))
