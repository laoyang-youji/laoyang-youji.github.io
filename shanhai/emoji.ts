/**
 * 表情符号用系统彩色字体显示
 *
 * 朋友圈原文里有大量表情（😁😜✅❤️🌞…）。思源宋体网页字体里恰好也收了一部分表情的“黑白字形”，
 * 甚至是方框，直接用宋体会显示成黑白或方块。这里在构建时把正文里的表情包进 <span class="sh-emoji">，
 * custom.scss 再给它指定苹果 / Windows / 安卓各自的彩色表情字体。
 *
 * 只改生成的网页，不改 content/ 里的 Markdown 原文。
 * 以 Quartz 5 transformer 插件的形式在 quartz.ts 里注册（TS override），不改 quartz/ 下的源码。
 */
import { visit, SKIP } from "unist-util-visit"
import type { Root, Element, Text, ElementContent } from "hast"

// 表情序列：带肤色、变体选择符、零宽连接（👨‍👩‍👧）的组合，以及国旗（两个区域指示符）
const EMOJI =
  /(?:[\u{1F1E6}-\u{1F1FF}]{2})|(?:\p{Extended_Pictographic}(?:\u{FE0F}|[\u{1F3FB}-\u{1F3FF}])?(?:\u{200D}\p{Extended_Pictographic}(?:\u{FE0F}|[\u{1F3FB}-\u{1F3FF}])?)*)/gu

// 这些字符默认是普通文字（© ® ™ ↔ ▶ 等），只有后面跟了 U+FE0F 才当表情处理
const TEXT_DEFAULT =
  /^[\u{00A9}\u{00AE}\u{203C}\u{2049}\u{2122}\u{2139}\u{2194}-\u{2199}\u{21A9}\u{21AA}\u{24C2}\u{25AA}\u{25AB}\u{25B6}\u{25C0}\u{25FB}-\u{25FE}\u{2934}\u{2935}\u{3030}\u{303D}\u{3297}\u{3299}]$/u

const SKIP_TAGS = new Set(["code", "pre", "script", "style", "svg", "math", "textarea"])

function splitText(value: string): ElementContent[] | null {
  EMOJI.lastIndex = 0
  if (!EMOJI.test(value)) return null
  EMOJI.lastIndex = 0
  const out: ElementContent[] = []
  let last = 0
  for (const m of value.matchAll(EMOJI)) {
    const s = m[0]
    if (TEXT_DEFAULT.test(s)) continue
    if (m.index! > last) out.push({ type: "text", value: value.slice(last, m.index) })
    out.push({
      type: "element",
      tagName: "span",
      properties: { className: ["sh-emoji"] },
      children: [{ type: "text", value: s }],
    })
    last = m.index! + s.length
  }
  if (out.length === 0) return null
  if (last < value.length) out.push({ type: "text", value: value.slice(last) })
  return out
}

function rehypeEmojiSpan() {
  return (tree: Root) => {
    visit(tree, (node, index, parent) => {
      if (node.type === "element") {
        const el = node as Element
        if (SKIP_TAGS.has(el.tagName)) return SKIP
        const cls = el.properties?.className
        if (Array.isArray(cls) && cls.includes("sh-emoji")) return SKIP
        return
      }
      if (node.type !== "text" || !parent || index === undefined) return
      const parts = splitText((node as Text).value)
      if (!parts) return
      ;(parent as Element).children.splice(index, 1, ...parts)
      return [SKIP, index + parts.length]
    })
  }
}

export const ShanhaiEmoji = () => ({
  name: "ShanhaiEmoji",
  htmlPlugins() {
    return [rehypeEmojiSpan]
  },
})
