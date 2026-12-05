'use client'
// Same answer renderer as the desktop app (src/renderer/src/components/Markdown.tsx),
// so admins see AI answers exactly as the candidate saw them.
import { useState, type ReactNode } from 'react'
import hljs from 'highlight.js/lib/common'
import { Icon } from './Icon'

/**
 * Renderer for streamed answers. Supports the structured coding format:
 *   💬 **Question**: …   ⭐ **Answer**: …   🔑 **Key Steps**:   💻 **Code**:   💡 **Explanation**:
 * plus paragraphs, "- " / "1." lists, fenced code (also while still streaming), `inline code`,
 * **bold** and $math$ (e.g. $O(n \log n)$).
 */

const MATH_SYMBOLS: Record<string, string> = {
  '\\log': 'log', '\\times': '×', '\\cdot': '·', '\\le': '≤', '\\leq': '≤', '\\ge': '≥', '\\geq': '≥',
  '\\ne': '≠', '\\neq': '≠', '\\infty': '∞', '\\to': '→', '\\rightarrow': '→', '\\sqrt': '√', '\\lfloor': '⌊',
  '\\rfloor': '⌋', '\\lceil': '⌈', '\\rceil': '⌉', '\\in': '∈', '\\sum': 'Σ', '\\alpha': 'α', '\\beta': 'β'
}

function renderMath(src: string): ReactNode {
  let s = src.replace(/\\[a-zA-Z]+/g, (m) => MATH_SYMBOLS[m] ?? m.slice(1))
  s = s.replace(/[{}]/g, '')
  // x^2 / x^{n} → superscript
  const parts = s.split(/\^(\w+|\(.+?\))/g)
  return parts.map((p, i) => (i % 2 ? <sup key={i}>{p}</sup> : p))
}

function inline(text: string): ReactNode[] {
  // `code` | **bold** | $math$
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*|\$[^$\n]+\$)/g).map((part, i) => {
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`'))
      return (
        <code key={i} className="ic">
          {part.slice(1, -1)}
        </code>
      )
    if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) return <strong key={i}>{inline(part.slice(2, -2))}</strong>
    if (part.length > 2 && part.startsWith('$') && part.endsWith('$'))
      return (
        <span key={i} className="math">
          {renderMath(part.slice(1, -1))}
        </span>
      )
    return part
  })
}

const LANG_ALIASES: Record<string, string> = {
  js: 'javascript', ts: 'typescript', py: 'python', 'c++': 'cpp', cs: 'csharp', 'c#': 'csharp',
  golang: 'go', sh: 'bash', kt: 'kotlin', rb: 'ruby', rs: 'rust', jsx: 'javascript', tsx: 'typescript'
}

function CodeBlock({ lang, code, streaming }: { lang: string; code: string; streaming: boolean }) {
  const [copied, setCopied] = useState(false)
  const language = LANG_ALIASES[lang.toLowerCase()] ?? lang.toLowerCase()
  let html: string
  try {
    html = hljs.getLanguage(language)
      ? hljs.highlight(code, { language, ignoreIllegals: true }).value
      : hljs.highlightAuto(code).value
  } catch {
    html = code.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
  }
  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }
  return (
    <div className="code-block">
      <div className="code-head">
        <span>{lang || 'code'}</span>
        <button type="button" className={`code-copy ${copied ? 'done' : ''}`} title={streaming ? 'Copy code (still being written)' : 'Copy code'} onClick={copy}>
          {copied ? '✓' : <Icon name="copy" size={13} />}
          {copied && <span>Copied</span>}
        </button>
      </div>
      <pre>
        <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} />
      </pre>
    </div>
  )
}

// "💬 **Question**: text" — optional emoji, bold label, optional colon, optional text after
const SECTION = /^\s*((?:\p{Extended_Pictographic}|\p{Emoji_Presentation})️?)\s*\*\*([^*]+?):?\*\*:?\s*(.*)$/u

/** True when the answer starts with its own "💬 **Question**: …" line. */
export function startsWithQuestion(text: string): boolean {
  const first = text.split('\n').find((l) => l.trim())
  const m = first?.match(SECTION)
  return !!m && /question/i.test(m[2] ?? '')
}

export function Markdown({ text, caret }: { text: string; caret?: boolean }) {
  const blocks: ReactNode[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  const key = (): string => `b${blocks.length}`
  const flush = (): void => {
    if (!list) return
    const items = list.items.map((l, i) => <li key={i}>{inline(l)}</li>)
    blocks.push(list.ordered ? <ol key={key()}>{items}</ol> : <ul key={key()}>{items}</ul>)
    list = null
  }

  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ''

    // fenced code block (may be unclosed while streaming)
    const fence = line.match(/^\s*```\s*([\w+#.-]*)\s*$/)
    if (fence) {
      flush()
      const body: string[] = []
      let closed = false
      for (i = i + 1; i < lines.length; i++) {
        if (/^\s*```\s*$/.test(lines[i] ?? '')) {
          closed = true
          break
        }
        body.push(lines[i] ?? '')
      }
      blocks.push(<CodeBlock key={key()} lang={fence[1] ?? ''} code={body.join('\n')} streaming={!closed} />)
      continue
    }

    const sec = line.match(SECTION)
    if (sec) {
      flush()
      blocks.push(
        <div key={key()} className="sec">
          <span className="sec-icon">{sec[1]}</span>
          <strong>{sec[2]}</strong>
          {sec[3] ? <>: {inline(sec[3])}</> : ':'}
        </div>
      )
      continue
    }

    const ul = line.match(/^\s*[-•*]\s+(.*)$/)
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/)
    if (ul || ol) {
      const ordered = !!ol
      if (list && list.ordered !== ordered) flush()
      list ??= { ordered, items: [] }
      list.items.push((ul ?? ol)![1] ?? '')
      continue
    }

    flush()
    if (/^\s*#{1,4}\s+/.test(line)) blocks.push(<div key={key()} className="sec"><strong>{inline(line.replace(/^\s*#+\s+/, ''))}</strong></div>)
    else if (line.trim()) blocks.push(<p key={key()}>{inline(line)}</p>)
  }
  flush()

  return (
    <div className="md">
      {blocks}
      {caret && <span className="caret" />}
    </div>
  )
}
