import type { QuartzComponent, QuartzComponentConstructor } from "../../quartz/components/types"

/**
 * 全站页脚：内容来源说明 + 献词 + Powered by Quartz（替换 Quartz 默认的 “Created with Quartz v5.5.0 © 2026”）。
 * 想改文字直接改下面三行即可。
 */
const SOURCE_NOTE = "内容整理自作者的微信朋友圈，按时间顺序编排；部分配图为作者所发视频的截帧。"
const DEDICATION = "谨以此站，献给带我认识世界的地理老师。"

const ShanhaiFooter: QuartzComponent = () => (
  <footer class="sh-footer">
    <p class="sh-footer-note">{SOURCE_NOTE}</p>
    <p class="sh-footer-dedication">
      <em>{DEDICATION}</em>
    </p>
    <p class="sh-footer-powered">
      <small>
        Powered by <a href="https://quartz.jzhao.xyz/">Quartz</a>
      </small>
    </p>
  </footer>
)

ShanhaiFooter.displayName = "ShanhaiFooter"

export default (() => ShanhaiFooter) satisfies QuartzComponentConstructor
