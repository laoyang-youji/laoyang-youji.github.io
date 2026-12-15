import type { QuartzComponent, QuartzComponentProps } from "../../quartz/components/types"
import { concatenateResources } from "../../quartz/util/resources"
// @ts-ignore
import fontSizeScript from "../scripts/fontsize.inline"
// @ts-ignore
import lightboxScript from "../scripts/lightbox.inline"
// @ts-ignore
import searchScript from "../scripts/search.inline"
// @ts-ignore
import wanderScript from "../scripts/wander.inline"
// @ts-ignore
import anchorScript from "../scripts/anchor.inline"

/**
 * 思源宋体（Noto Serif SC）从国内可访问的 Google Fonts 镜像异步加载：
 * - 由脚本插入 <link>，不阻塞首屏渲染；字体 CSS 自带 font-display: swap，下载完成前先用本机宋体；
 * - 打不开（断网 / 镜像故障）时页面照常显示本机宋体，不会卡住；
 * - Google 的 CSS 按 unicode-range 把字库切成一百多个小文件，浏览器只下载当前页面用到的字。
 * 想换镜像（例如以后改成自托管），只改这一行即可。
 */
export const WEBFONT_CSS = "https://fonts.loli.net/css2?family=Noto+Serif+SC:wght@400;500;600;700&display=swap"
const WEBFONT_ORIGIN = "https://gstatic.loli.net"

/**
 * 在 <head> 里最先执行（beforeDOMLoaded，早于页面绘制）：
 * 1. 恢复读者上次选的字号，避免先小后大地跳一下；
 * 2. 第一次来访默认浅色模式（即使手机系统是深色）；读者切换过的选择会被记住；
 * 3. 插入字体样式表。带 data-persist，Quartz 无刷新跳转时不会被移除。
 */
const headScript = `(function(){var d=document.documentElement;try{if(localStorage.getItem("sh-font")==="large")d.setAttribute("data-sh-font","large");if(!localStorage.getItem("theme")){localStorage.setItem("theme","light");d.setAttribute("saved-theme","light")}}catch(e){}
if(!document.getElementById("sh-webfont")){var h=document.head,p=document.createElement("link");p.rel="preconnect";p.href=${JSON.stringify(WEBFONT_ORIGIN)};p.crossOrigin="anonymous";p.setAttribute("data-persist","");h.appendChild(p);var l=document.createElement("link");l.id="sh-webfont";l.rel="stylesheet";l.href=${JSON.stringify(WEBFONT_CSS)};l.setAttribute("data-persist","");h.appendChild(l)}})();`

/**
 * 左栏工具条：原来的 搜索 / 暗色模式 / 阅读模式 + 新增的 A+ / A− 字号按钮。
 * 全站通用的脚本（字号、灯箱、搜索结果精简、随老杨去远方 / 那年今日、跳转锚点校准）也挂在这里，保证每种页面都会加载。
 */
export function withShanhaiToolbar(Toolbar?: QuartzComponent): QuartzComponent {
  const ShanhaiToolbar: QuartzComponent = (props: QuartzComponentProps) => (
    <div class="sh-toolbar">
      {Toolbar && <Toolbar {...props} />}
      <button
        type="button"
        class="sh-font-toggle"
        aria-pressed="false"
        aria-label="放大正文字号"
        title="放大正文字号"
      >
        A+
      </button>
    </div>
  )
  ShanhaiToolbar.displayName = "ShanhaiToolbar"
  ShanhaiToolbar.css = Toolbar?.css
  ShanhaiToolbar.beforeDOMLoaded = concatenateResources(Toolbar?.beforeDOMLoaded, headScript)
  ShanhaiToolbar.afterDOMLoaded = concatenateResources(
    Toolbar?.afterDOMLoaded,
    fontSizeScript,
    lightboxScript,
    searchScript,
    wanderScript,
    anchorScript,
  )
  return ShanhaiToolbar
}
