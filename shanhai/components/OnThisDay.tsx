import type {
  QuartzComponent,
  QuartzComponentConstructor,
  QuartzComponentProps,
} from "../../quartz/components/types"
import { FullSlug, pathToRoot } from "../../quartz/util/path"
import { isHome, randomTripProps } from "../lib"

/**
 * 首页 · 那年今日
 *
 * 构建时并不知道读者哪天打开网页，所以这里只输出一个空架子，
 * 由 scripts/wander.inline.ts 在浏览器里按当天日期，从 static/shanhai/days.json 挑出往年同日
 * （没有就找前后几天）的游记，每个年份一条，最多六条；‹ › 可以往前往后换一天。
 * days.json 由 shanhai/onthisday.ts 在构建时自动生成，不需要手工维护。
 */
const OnThisDay: QuartzComponent = ({ fileData, allFiles }: QuartzComponentProps) => {
  const slug = fileData.slug as string
  if (!isHome(slug)) return null
  const root = pathToRoot(slug as FullSlug)
  const random = randomTripProps(slug, allFiles)
  return (
    <section
      class="sh-section sh-otd is-loading"
      id="sh-otd"
      aria-labelledby="sh-otd-title"
      data-root={root}
      data-src={`${root}/static/shanhai/days.json`}
    >
      <div class="sh-section-head">
        <h2 class="sh-section-title" id="sh-otd-title">
          那年今日
        </h2>
        <div class="sh-otd-nav" role="group" aria-label="换一天">
          <button type="button" class="sh-otd-step" data-step="-1" aria-label="前一天" title="前一天">
            ‹
          </button>
          <span class="sh-otd-date" aria-live="polite">
            今天
          </span>
          <button type="button" class="sh-otd-step" data-step="1" aria-label="后一天" title="后一天">
            ›
          </button>
          <button type="button" class="sh-otd-reset" hidden>
            回到今天
          </button>
        </div>
      </div>
      <p class="sh-otd-lead">正在翻找往年的今天……</p>
      <ol class="sh-otd-list" aria-live="polite"></ol>
      <div class="sh-otd-foot">
        <button type="button" class="sh-otd-more" hidden>
          再看更多 ▾
        </button>
        <a class="sh-random sh-otd-random" {...random}>
          随老杨去远方 · 随机翻开一程 →
        </a>
      </div>
    </section>
  )
}

OnThisDay.displayName = "ShanhaiOnThisDay"

export default (() => OnThisDay) satisfies QuartzComponentConstructor
