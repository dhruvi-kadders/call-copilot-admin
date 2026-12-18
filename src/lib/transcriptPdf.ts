import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import type { SessionMessage, UsageSession } from './types'

/** Times in the PDF are shown in this zone (the admins work in India). */
const TIME_ZONE = 'Asia/Kolkata'
const ZONE_LABEL = 'IST'

const A4 = { w: 595.28, h: 841.89 }
const M = { x: 48, top: 54, bottom: 56 }
const INK = rgb(0.094, 0.094, 0.106)
const MUTED = rgb(0.443, 0.443, 0.478)
const LINE = rgb(0.894, 0.894, 0.906)
const BLUE = rgb(0.114, 0.306, 0.847)
const GREEN = rgb(0.082, 0.502, 0.239)
const NAVY = rgb(0.059, 0.09, 0.165)
const NAVY_TEXT = rgb(0.796, 0.835, 0.882)
const WHITE = rgb(1, 1, 1)
const GREY_CARD = rgb(0.961, 0.961, 0.965)
const GREEN_CARD = rgb(0.941, 0.992, 0.957)
const GREEN_LINE = rgb(0.733, 0.969, 0.816)

// The built-in PDF fonts only cover Western characters: map common others, drop the rest.
const REPLACE: Record<string, string> = {
  '\u20B9': 'Rs ', '\u2192': '->', '\u2190': '<-', '\u2264': '<=', '\u2265': '>=', '\u2260': '!=',
  '\u2212': '-', '\u00A0': ' ', '\u2009': ' ', '\u202F': ' ', '\u200B': '', '\u2713': 'v', '\u2714': 'v',
  '\u2717': 'x', '\u25CF': '\u2022', '\u25AA': '\u2022', '\u2023': '\u2022'
}

function sanitizer(font: PDFFont): (s: string) => string {
  const ok = new Map<string, boolean>()
  return (s) => {
    let out = ''
    for (const ch of s.replace(/\r/g, '').replace(/\t/g, '    ')) {
      if (ch === '\n') { out += ch; continue }
      const mapped = REPLACE[ch]
      if (mapped !== undefined) { out += mapped; continue }
      // Emoji (e.g. the answer's speech-bubble icon), joiners and variation selectors: leave out.
      if (ch.length > 1 || /\p{Extended_Pictographic}|[\u200D\uFE0E\uFE0F]/u.test(ch)) continue
      let good = ok.get(ch)
      if (good === undefined) {
        try { font.encodeText(ch); good = true } catch { good = false }
        ok.set(ch, good)
      }
      out += good ? ch : '?'
    }
    return out
  }
}

/** AI answers are Markdown: keep the words, drop the symbols. */
function plainMarkdown(t: string): string {
  return t
    .replace(/```[a-z0-9+-]*\n?/gi, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^(\s*)[-*]\s+/gm, '$1\u2022 ')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/\n{3,}/g, '\n\n')
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = []
  for (const para of text.split('\n')) {
    if (!para.trim()) { lines.push(''); continue }
    let line = ''
    for (const word of para.split(/ +/)) {
      const next = line ? `${line} ${word}` : word
      if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue }
      if (line) lines.push(line)
      // A single word wider than the line (a long URL): break it by characters.
      let w = word
      while (font.widthOfTextAtSize(w, size) > width) {
        let i = w.length - 1
        while (i > 1 && font.widthOfTextAtSize(w.slice(0, i), size) > width) i--
        lines.push(w.slice(0, i))
        w = w.slice(i)
      }
      line = w
    }
    lines.push(line)
  }
  return lines
}

function stamp(at: string, withDate: boolean): string {
  const n = Number(at)
  const d = new Date(Number.isFinite(n) && n > 1e11 ? n : at)
  if (Number.isNaN(d.getTime())) return ''
  const opts: Intl.DateTimeFormatOptions = withDate
    ? { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: TIME_ZONE }
    : { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true, timeZone: TIME_ZONE }
  return new Intl.DateTimeFormat('en-GB', opts).format(d)
}

/** A file name like "Kadders QCA - 16 Dec 2026.pdf". */
export function transcriptFileName(s: UsageSession): string {
  const title = (s.title || (s.kind === 'mock' ? 'Mock interview' : 'Live session')).replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
  const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TIME_ZONE }).format(new Date(s.started_at))
  return `${title || 'Transcript'} - ${day}.pdf`
}

/** A rounded rectangle whose top-left corner is (x, top). */
function card(page: PDFPage, x: number, top: number, w: number, h: number, fill: ReturnType<typeof rgb>, border?: ReturnType<typeof rgb>): void {
  const r = Math.min(6, h / 2)
  const path = `M ${r} 0 H ${w - r} Q ${w} 0 ${w} ${r} V ${h - r} Q ${w} ${h} ${w - r} ${h} H ${r} Q 0 ${h} 0 ${h - r} V ${r} Q 0 0 ${r} 0 Z`
  page.drawSvgPath(path, { x, y: top, color: fill, ...(border ? { borderColor: border, borderWidth: 0.8 } : {}) })
}

type Line = { text: string; font: PDFFont }
type Style = { indent: number; fill: ReturnType<typeof rgb>; border?: ReturnType<typeof rgb>; accent?: ReturnType<typeof rgb>; label: string; labelColor: ReturnType<typeof rgb> }

const PAD = 10
const LABEL_H = 15
const LINE_H = 14.5
const GAP = 8

/**
 * The session transcript as a PDF file, built on the server so the browser downloads it directly.
 * A header band with the session details, then one card per line: interviewer (white, blue edge),
 * candidate (grey, indented) and AI answers (green, live sessions only). Cards split across pages.
 */
export async function buildTranscriptPdf(s: UsageSession, candidate: string, msgs: SessionMessage[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const title = s.title || (s.kind === 'mock' ? 'Mock interview' : 'Live session')
  doc.setTitle(`${title} - transcript`)
  doc.setProducer('Call Copilot')
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const clean = sanitizer(regular)
  const cleanTitle = clean(title)
  const width = A4.w - M.x * 2
  const showAnswers = s.kind !== 'mock'
  const answers = msgs.filter((m) => m.type === 'answer').length

  let page!: PDFPage
  let y = 0
  const newPage = (first: boolean): void => {
    page = doc.addPage([A4.w, A4.h])
    y = A4.h - M.top
    if (first) return
    // Continuation pages: a slim running header.
    const t = wrap(cleanTitle, bold, 9, width - 90)[0] ?? ''
    page.drawText(t, { x: M.x, y: y + 8, size: 9, font: bold, color: INK })
    const r = 'Transcript'
    page.drawText(r, { x: A4.w - M.x - regular.widthOfTextAtSize(r, 9), y: y + 8, size: 9, font: regular, color: MUTED })
    page.drawLine({ start: { x: M.x, y: y + 1 }, end: { x: A4.w - M.x, y: y + 1 }, thickness: 0.8, color: LINE })
    y -= 14
  }
  newPage(true)

  // Header band
  const titleLines = wrap(cleanTitle, bold, 19, width - 36).slice(0, 2)
  const bandH = 30 + titleLines.length * 23 + 30
  const bandTop = A4.h - 36
  card(page, M.x, bandTop, width, bandH, NAVY)
  let by = bandTop - 26
  page.drawText('CALL COPILOT  \u00B7  SESSION TRANSCRIPT', { x: M.x + 18, y: by, size: 8, font: bold, color: rgb(0.525, 0.937, 0.675) })
  for (const l of titleLines) {
    by -= 23
    page.drawText(l, { x: M.x + 18, y: by, size: 19, font: bold, color: WHITE })
  }
  page.drawText(clean(`${candidate}  \u00B7  ${s.kind === 'mock' ? 'Mock interview' : 'Live session'}`), { x: M.x + 18, y: by - 18, size: 9.5, font: regular, color: NAVY_TEXT })
  y = bandTop - bandH - 14

  // Summary tiles
  const tiles: [string, string][] = [
    ['Started', stamp(s.started_at, true)],
    ['Ended', s.ended_at ? stamp(s.ended_at, true) : 'Still running'],
    ['Transcript lines', String(msgs.filter((m) => m.type === 'transcript').length)],
    showAnswers ? ['AI answers', String(answers)] : ['Times shown in', ZONE_LABEL]
  ]
  const tw = (width - 3 * 8) / 4
  tiles.forEach(([k, v], i) => {
    const x = M.x + i * (tw + 8)
    card(page, x, y, tw, 42, WHITE, LINE)
    page.drawText(k.toUpperCase(), { x: x + 10, y: y - 15, size: 7, font: bold, color: MUTED })
    const val = wrap(clean(v), bold, 10, tw - 20)[0] ?? ''
    page.drawText(val, { x: x + 10, y: y - 31, size: 10, font: bold, color: INK })
  })
  y -= 42 + 18
  page.drawText(showAnswers ? `Conversation  \u00B7  times in ${ZONE_LABEL}` : `Interview  \u00B7  times in ${ZONE_LABEL}`, { x: M.x, y: y - 9, size: 10, font: bold, color: INK })
  y -= 16
  page.drawLine({ start: { x: M.x, y }, end: { x: A4.w - M.x, y }, thickness: 0.8, color: LINE })
  y -= 12

  const rows = msgs.filter((m) => m.type === 'transcript' || showAnswers)
  if (!rows.length) {
    page.drawText('No transcript was saved for this session.', { x: M.x, y: y - 12, size: 11, font: regular, color: MUTED })
  }

  const drawBlock = (st: Style, time: string, lines: Line[]): void => {
    const x = M.x + st.indent
    const w = width - st.indent
    let rest = lines
    let cont = false
    while (true) {
      const room = y - M.bottom
      const fitLines = Math.floor((room - PAD * 2 - LABEL_H) / LINE_H)
      if (fitLines < Math.min(2, Math.max(rest.length, 1))) { newPage(false); continue }
      const chunk = rest.slice(0, fitLines)
      const h = PAD * 2 + LABEL_H + chunk.length * LINE_H - 2
      card(page, x, y, w, h, st.fill, st.border)
      if (st.accent) page.drawRectangle({ x, y: y - h + 6, width: 3, height: h - 12, color: st.accent })
      const tx = x + PAD + (st.accent ? 4 : 0)
      let ly = y - PAD - 8
      const label = cont ? `${st.label} (continued)` : st.label
      page.drawText(label.toUpperCase(), { x: tx, y: ly, size: 7.5, font: bold, color: st.labelColor })
      if (time && !cont) page.drawText(time, { x: x + w - PAD - regular.widthOfTextAtSize(time, 8), y: ly, size: 8, font: regular, color: MUTED })
      ly -= LABEL_H - 1
      for (const l of chunk) {
        if (l.text) page.drawText(l.text, { x: tx, y: ly - 3, size: 10.5, font: l.font, color: INK })
        ly -= LINE_H
      }
      y -= h + GAP
      rest = rest.slice(chunk.length)
      if (!rest.length) return
      cont = true
      newPage(false)
    }
  }

  for (const m of rows) {
    const isAnswer = m.type === 'answer'
    const you = m.speaker === 'you'
    const st: Style = isAnswer
      ? { indent: 0, fill: GREEN_CARD, border: GREEN_LINE, label: 'AI answer', labelColor: GREEN }
      : you
        ? { indent: 28, fill: GREY_CARD, label: 'Candidate', labelColor: GREEN }
        : { indent: 0, fill: WHITE, border: LINE, accent: BLUE, label: 'Interviewer', labelColor: BLUE }
    const textW = width - st.indent - PAD * 2 - (st.accent ? 4 : 0)
    const lines: Line[] = []
    if (isAnswer && m.question) for (const l of wrap(clean(m.question), bold, 10.5, textW)) lines.push({ text: l, font: bold })
    for (const l of wrap(clean(isAnswer ? plainMarkdown(m.text) : m.text), regular, 10.5, textW)) lines.push({ text: l, font: regular })
    // Drop trailing blank lines so cards end tight.
    while (lines.length > 1 && !lines[lines.length - 1]!.text) lines.pop()
    drawBlock(st, stamp(m.at, false), lines)
  }

  // Footer on every page
  const pages = doc.getPages()
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: M.x, y: 40 }, end: { x: A4.w - M.x, y: 40 }, thickness: 0.6, color: LINE })
    p.drawText('Call Copilot  \u00B7  Confidential', { x: M.x, y: 27, size: 8, font: regular, color: MUTED })
    const n = `Page ${i + 1} of ${pages.length}`
    p.drawText(n, { x: A4.w - M.x - regular.widthOfTextAtSize(n, 8), y: 27, size: 8, font: regular, color: MUTED })
  })
  return doc.save()
}
