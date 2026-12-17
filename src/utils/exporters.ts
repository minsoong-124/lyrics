import {
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';
import { jsPDF } from 'jspdf';
import type {
  BreathLevel,
  DisplaySettings,
  LyricLine,
  SongLyricsResult,
  SpacingMode,
} from '../types/lyrics';

function sanitizeFilename(name: string): string {
  return name
    .replace(/[<>:"/\\|?*]+/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 70) || 'lyrics_sheet';
}

function getMidLineGap(spacing: SpacingMode, showBreathMarks: boolean): string {
  const spacer =
    spacing === 'extra' ? '          ' : spacing === 'wide' ? '       ' : '    ';
  return showBreathMarks ? `${spacer}∨${spacer}` : spacer;
}

function getExtraBlankLinesAfter(breath: BreathLevel, spacing: SpacingMode): number {
  const multiplier = spacing === 'extra' ? 2 : spacing === 'wide' ? 1 : 0;
  switch (breath) {
    case 'none':
      return 0;
    case 'short':
      return 1 + (spacing === 'extra' ? 1 : 0);
    case 'long':
      return 2 + multiplier;
    case 'stanza':
      return 3 + multiplier;
    default:
      return 1;
  }
}

function joinPhrases(
  line: LyricLine,
  field: 'original' | 'pronunciation' | 'korean',
  settings: DisplaySettings
): string {
  const gap = getMidLineGap(settings.spacingMode, settings.showBreathMarks);
  return line.phrases
    .map((phrase, idx) => {
      const value = phrase[field] || '';
      const hasNext = idx < line.phrases.length - 1;
      if (!hasNext) return value;
      return phrase.breathAfter ? `${value}${gap}` : `${value} `;
    })
    .join('')
    .trim();
}

function shouldShowOriginal(settings: DisplaySettings): boolean {
  return settings.layerMode !== 'pronunciation_only';
}

function shouldShowPronunciation(settings: DisplaySettings): boolean {
  return (
    settings.layerMode === 'all' ||
    settings.layerMode === 'original_pronunciation' ||
    settings.layerMode === 'pronunciation_only'
  );
}

function shouldShowKorean(settings: DisplaySettings): boolean {
  return settings.layerMode === 'all' || settings.layerMode === 'original_korean';
}

export function formatLyricsAsPlainText(
  song: SongLyricsResult,
  settings: DisplaySettings
): string {
  const lines: string[] = [];

  lines.push(`${song.title} — ${song.artist}`);
  lines.push(`원어: ${song.originalLanguage} · ${song.sourceUrl || song.youtubeUrl}`);
  if (song.summaryNote) {
    lines.push(`참고: ${song.summaryNote}`);
  }
  lines.push('========================================');
  lines.push('');

  for (const section of song.sections) {
    lines.push(`[${section.name}]`);
    lines.push('');

    for (const line of section.lines) {
      const prefix =
        settings.showTimestamps && line.timestamp ? `[${line.timestamp}] ` : '';

      if (shouldShowOriginal(settings)) {
        const orig = joinPhrases(line, 'original', settings);
        if (orig) lines.push(`${prefix}${orig}`);
      }

      if (shouldShowPronunciation(settings)) {
        const pron = joinPhrases(line, 'pronunciation', settings);
        if (pron) {
          const pronPrefix = !shouldShowOriginal(settings) ? prefix : '';
          lines.push(`${pronPrefix}${pron}`);
        }
      }

      if (shouldShowKorean(settings)) {
        const kor = joinPhrases(line, 'korean', settings);
        if (kor) lines.push(`${kor}`);
      }

      if (settings.showBreathMarks && (line.breathAfter === 'long' || line.breathAfter === 'stanza')) {
        lines.push(`   (숨${line.breathNote ? ` · ${line.breathNote}` : ''})`);
      }

      const blankCount = getExtraBlankLinesAfter(line.breathAfter, settings.spacingMode);
      for (let i = 0; i < blankCount; i += 1) {
        lines.push('');
      }
    }

    lines.push('');
    lines.push('');
  }

  return lines.join('\n').replace(/\n{6,}/g, '\n\n\n\n\n').trim() + '\n';
}

export function formatLyricsAsMarkdown(
  song: SongLyricsResult,
  settings: DisplaySettings
): string {
  const lines: string[] = [];

  lines.push(`# ${song.title}`);
  lines.push(`**아티스트:** ${song.artist} · **언어:** ${song.originalLanguage}`);
  lines.push(`**영상 링크:** ${song.sourceUrl || song.youtubeUrl}`);
  if (song.summaryNote) {
    lines.push(`> ${song.summaryNote}`);
  }
  lines.push('');
  lines.push('---');
  lines.push('');

  const mdGap =
    settings.spacingMode === 'extra'
      ? '&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;'
      : settings.spacingMode === 'wide'
      ? '&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;'
      : '&nbsp;&nbsp;&nbsp;&nbsp;';

  for (const section of song.sections) {
    lines.push(`## ${section.name}`);
    lines.push('');

    for (const line of section.lines) {
      const joinMd = (field: 'original' | 'pronunciation' | 'korean') =>
        line.phrases
          .map((p, idx) => {
            const text = p[field] || '';
            if (idx === line.phrases.length - 1) return text;
            if (!p.breathAfter) return `${text} `;
            return settings.showBreathMarks ? `${text}${mdGap}∨${mdGap}` : `${text}${mdGap}`;
          })
          .join('')
          .trim();

      const timeTag =
        settings.showTimestamps && line.timestamp ? `\`${line.timestamp}\` ` : '';

      if (shouldShowOriginal(settings)) {
        const orig = joinMd('original');
        if (orig) lines.push(`${timeTag}**${orig}**  `);
      }

      if (shouldShowPronunciation(settings)) {
        const pron = joinMd('pronunciation');
        if (pron) {
          const prefix = !shouldShowOriginal(settings) ? timeTag : '';
          lines.push(`${prefix}${pron}  `);
        }
      }

      if (shouldShowKorean(settings)) {
        const kor = joinMd('korean');
        if (kor) lines.push(`*${kor}*  `);
      }

      if (settings.showBreathMarks && (line.breathAfter === 'long' || line.breathAfter === 'stanza')) {
        lines.push(`<sub>(숨${line.breathNote ? ` · ${line.breathNote}` : ''})</sub>`);
      }

      const blankCount = getExtraBlankLinesAfter(line.breathAfter, settings.spacingMode);
      for (let i = 0; i < Math.max(1, blankCount); i += 1) {
        lines.push('');
        if (i >= 1) {
          lines.push('<br/>');
          lines.push('');
        }
      }
    }

    lines.push('---');
    lines.push('');
  }

  return lines.join('\n');
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadLyricsAsTxt(song: SongLyricsResult, settings: DisplaySettings) {
  const content = formatLyricsAsPlainText(song, settings);
  const blob = new Blob(['\uFEFF' + content], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(blob, `${sanitizeFilename(song.title)}_가사집.txt`);
}

export function downloadLyricsAsMarkdown(song: SongLyricsResult, settings: DisplaySettings) {
  const content = formatLyricsAsMarkdown(song, settings);
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  triggerBlobDownload(blob, `${sanitizeFilename(song.title)}_가사집.md`);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function downloadLyricsAsHtml(song: SongLyricsResult, settings: DisplaySettings) {
  const gapPx =
    settings.spacingMode === 'extra' ? 56 : settings.spacingMode === 'wide' ? 40 : 24;
  const lineSpacingMultiplier =
    settings.spacingMode === 'extra' ? 1.55 : settings.spacingMode === 'wide' ? 1.15 : 0.8;

  const getLineMarginBottom = (breath: BreathLevel) => {
    const base =
      breath === 'stanza' ? 46 : breath === 'long' ? 32 : breath === 'short' ? 16 : 8;
    return Math.round(base * lineSpacingMultiplier);
  };

  const sectionsHtml = song.sections
    .map((section) => {
      const linesHtml = section.lines
        .map((line) => {
          const chunksHtml = line.phrases
            .map((phrase, idx) => {
              const hasGapAfter = phrase.breathAfter && idx < line.phrases.length - 1;
              return `
                <div class="phrase-block" style="${hasGapAfter ? `margin-right: ${gapPx}px;` : 'margin-right: 8px;'}">
                  ${shouldShowOriginal(settings) ? `<div class="orig">${escapeHtml(phrase.original)}</div>` : ''}
                  ${shouldShowPronunciation(settings) ? `<div class="pron">${escapeHtml(phrase.pronunciation)}</div>` : ''}
                  ${shouldShowKorean(settings) ? `<div class="kor">${escapeHtml(phrase.korean)}</div>` : ''}
                </div>
                ${
                  hasGapAfter && settings.showBreathMarks
                    ? `<div class="breath-mark" style="margin-right: ${Math.round(gapPx * 0.6)}px;">∨</div>`
                    : ''
                }
              `;
            })
            .join('');

          const breathBadge =
            settings.showBreathMarks && (line.breathAfter === 'long' || line.breathAfter === 'stanza')
              ? `<div class="line-breath">숨 쉬는 구간${line.breathNote ? ` · ${escapeHtml(line.breathNote)}` : ''}</div>`
              : '';

          return `
            <div class="lyric-line" style="margin-bottom: ${getLineMarginBottom(line.breathAfter)}px;">
              ${settings.showTimestamps && line.timestamp ? `<div class="ts">${escapeHtml(line.timestamp)}</div>` : ''}
              <div class="phrases-row">${chunksHtml}</div>
              ${breathBadge}
            </div>
          `;
        })
        .join('');

      return `
        <section class="section">
          <h2>${escapeHtml(section.name)}</h2>
          ${linesHtml}
        </section>
      `;
    })
    .join('');

  const html = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(song.title)} — ${escapeHtml(song.artist)}</title>
  <style>
    body {
      font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', 'IBM Plex Sans KR', sans-serif;
      max-width: 820px;
      margin: 48px auto;
      padding: 0 24px;
      color: #18181b;
      background: #ffffff;
      line-height: 1.55;
    }
    header {
      border-bottom: 2px solid #18181b;
      padding-bottom: 18px;
      margin-bottom: 36px;
    }
    h1 {
      font-size: 28px;
      margin: 0 0 8px 0;
    }
    .meta {
      font-size: 14px;
      color: #52525b;
    }
    .note {
      margin-top: 10px;
      font-size: 13px;
      color: #3f3f46;
      background: #f4f4f5;
      padding: 10px 14px;
      border-radius: 6px;
    }
    .section {
      margin-bottom: 44px;
    }
    h2 {
      font-size: 13px;
      letter-spacing: 0.04em;
      color: #2563eb;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 6px;
      margin: 0 0 20px 0;
    }
    .lyric-line {
      break-inside: avoid;
    }
    .ts {
      font-family: monospace;
      font-size: 11px;
      color: #71717a;
      margin-bottom: 4px;
    }
    .phrases-row {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      row-gap: 12px;
    }
    .phrase-block {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .orig {
      font-size: 17px;
      font-weight: 600;
      color: #18181b;
    }
    .pron {
      font-size: 14px;
      font-weight: 500;
      color: #1d4ed8;
    }
    .kor {
      font-size: 13px;
      color: #52525b;
    }
    .breath-mark {
      font-size: 13px;
      color: #2563eb;
      padding-top: 4px;
    }
    .line-breath {
      margin-top: 8px;
      font-size: 11px;
      color: #a1a1aa;
    }
  </style>
</head>
<body>
  <header>
    <h1>${escapeHtml(song.title)}</h1>
    <div class="meta">${escapeHtml(song.artist)} · ${escapeHtml(song.originalLanguage)} · ${escapeHtml(song.sourceUrl || song.youtubeUrl)}</div>
    ${song.summaryNote ? `<div class="note">${escapeHtml(song.summaryNote)}</div>` : ''}
  </header>
  ${sectionsHtml}
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerBlobDownload(blob, `${sanitizeFilename(song.title)}_가사집.html`);
}

export async function downloadLyricsAsDocx(
  song: SongLyricsResult,
  settings: DisplaySettings
) {
  const children: Paragraph[] = [];

  children.push(
    new Paragraph({
      text: song.title,
      heading: HeadingLevel.TITLE,
      spacing: { after: 80 },
    })
  );

  children.push(
    new Paragraph({
      children: [
        new TextRun({
          text: `${song.artist}  ·  ${song.originalLanguage}  ·  ${song.sourceUrl || song.youtubeUrl}`,
          color: '52525B',
          size: 20,
        }),
      ],
      spacing: { after: song.summaryNote ? 120 : 280 },
      border: {
        bottom: {
          color: 'D4D4D8',
          space: 8,
          style: BorderStyle.SINGLE,
          size: 6,
        },
      },
    })
  );

  if (song.summaryNote) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: song.summaryNote,
            italics: true,
            color: '3F3F46',
            size: 20,
          }),
        ],
        spacing: { after: 320 },
      })
    );
  }

  const spacingScale =
    settings.spacingMode === 'extra' ? 1.55 : settings.spacingMode === 'wide' ? 1.15 : 0.75;

  for (const section of song.sections) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: `[ ${section.name} ]`,
            bold: true,
            color: '2563EB',
            size: 22,
          }),
        ],
        spacing: { before: 320, after: 180 },
      })
    );

    for (const line of section.lines) {
      const timeLabel =
        settings.showTimestamps && line.timestamp ? `[${line.timestamp}] ` : '';

      if (shouldShowOriginal(settings)) {
        const origText = joinPhrases(line, 'original', settings);
        if (origText) {
          children.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: `${timeLabel}${origText}`,
                  bold: true,
                  size: 24,
                  color: '18181B',
                }),
              ],
              spacing: { after: 50 },
            })
          );
        }
      }

      if (shouldShowPronunciation(settings)) {
        const pronText = joinPhrases(line, 'pronunciation', settings);
        if (pronText) {
          const prefix = !shouldShowOriginal(settings) ? timeLabel : '';
          children.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: `${prefix}${pronText}`,
                  size: 21,
                  color: '1D4ED8',
                }),
              ],
              spacing: { after: 50 },
            })
          );
        }
      }

      if (shouldShowKorean(settings)) {
        const korText = joinPhrases(line, 'korean', settings);
        if (korText) {
          children.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: korText,
                  size: 20,
                  color: '52525B',
                }),
              ],
              spacing: { after: 60 },
            })
          );
        }
      }

      if (settings.showBreathMarks && (line.breathAfter === 'long' || line.breathAfter === 'stanza')) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `(숨 쉬는 구간${line.breathNote ? ` · ${line.breathNote}` : ''})`,
                size: 17,
                color: 'A1A1AA',
                italics: true,
              }),
            ],
            spacing: { after: 40 },
          })
        );
      }

      const rawBreathGapTwips =
        line.breathAfter === 'stanza'
          ? 540
          : line.breathAfter === 'long'
          ? 380
          : line.breathAfter === 'short'
          ? 180
          : 80;

      const finalAfterTwips = Math.round(rawBreathGapTwips * spacingScale);
      children.push(
        new Paragraph({
          text: '',
          spacing: { after: finalAfterTwips },
        })
      );
    }

    children.push(
      new Paragraph({
        text: '',
        spacing: { after: 240 },
      })
    );
  }

  const doc = new Document({
    sections: [
      {
        properties: {},
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerBlobDownload(blob, `${sanitizeFilename(song.title)}_가사집.docx`);
}

function wrapTextToLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  if (!text) return [];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (ctx.measureText(word).width <= maxWidth) {
        current = word;
      } else {
        let charAcc = '';
        for (const ch of word) {
          if (ctx.measureText(charAcc + ch).width > maxWidth && charAcc) {
            lines.push(charAcc);
            charAcc = ch;
          } else {
            charAcc += ch;
          }
        }
        current = charAcc;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function downloadLyricsAsPdf(
  song: SongLyricsResult,
  settings: DisplaySettings
) {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const PAGE_W = 794;
  const PAGE_H = 1123;
  const SCALE = 2;
  const MARGIN_X = 54;
  const MARGIN_TOP = 54;
  const MARGIN_BOTTOM = 62;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const FONT_FAMILY =
    "'IBM Plex Sans KR', 'Apple SD Gothic Neo', 'Malgun Gothic', 'Hiragino Sans', 'Noto Sans KR', sans-serif";

  const pages: HTMLCanvasElement[] = [];

  const createPageCanvas = () => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(PAGE_W * SCALE);
    canvas.height = Math.round(PAGE_H * SCALE);
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('PDF 렌더링 컨텍스트를 생성하지 못했습니다.');
    }
    context.scale(SCALE, SCALE);
    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, PAGE_W, PAGE_H);
    context.textBaseline = 'top';
    pages.push(canvas);
    return context;
  };

  let ctx = createPageCanvas();
  let cursorY = MARGIN_TOP;

  const ensureSpace = (neededHeight: number) => {
    if (cursorY > MARGIN_TOP && cursorY + neededHeight > PAGE_H - MARGIN_BOTTOM) {
      ctx = createPageCanvas();
      cursorY = MARGIN_TOP;
    }
  };

  // Document Header on Page 1
  ctx.font = `700 24px ${FONT_FAMILY}`;
  ctx.fillStyle = '#18181B';
  const titleLines = wrapTextToLines(ctx, song.title, CONTENT_W);
  for (const tLine of titleLines) {
    ctx.fillText(tLine, MARGIN_X, cursorY);
    cursorY += 32;
  }

  cursorY += 4;
  ctx.font = `400 12px ${FONT_FAMILY}`;
  ctx.fillStyle = '#52525B';
  const metaText = `${song.artist}  ·  ${song.originalLanguage}  ·  ${
    song.sourceUrl || song.youtubeUrl
  }`;
  for (const mLine of wrapTextToLines(ctx, metaText, CONTENT_W)) {
    ctx.fillText(mLine, MARGIN_X, cursorY);
    cursorY += 18;
  }

  if (song.summaryNote) {
    cursorY += 6;
    ctx.font = `400 12px ${FONT_FAMILY}`;
    ctx.fillStyle = '#3F3F46';
    for (const sLine of wrapTextToLines(ctx, song.summaryNote, CONTENT_W)) {
      ctx.fillText(sLine, MARGIN_X, cursorY);
      cursorY += 18;
    }
  }

  cursorY += 10;
  ctx.strokeStyle = '#18181B';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(MARGIN_X, cursorY);
  ctx.lineTo(PAGE_W - MARGIN_X, cursorY);
  ctx.stroke();
  cursorY += 26;

  const showOrig = shouldShowOriginal(settings);
  const showPron = shouldShowPronunciation(settings);
  const showKor = shouldShowKorean(settings);

  const gapPx =
    settings.spacingMode === 'extra' ? 54 : settings.spacingMode === 'wide' ? 38 : 22;
  const lineSpacingScale =
    settings.spacingMode === 'extra' ? 1.55 : settings.spacingMode === 'wide' ? 1.15 : 0.8;

  const getLineAfterSpace = (breath: BreathLevel) => {
    const base =
      breath === 'stanza' ? 42 : breath === 'long' ? 28 : breath === 'short' ? 14 : 6;
    return Math.round(base * lineSpacingScale);
  };

  interface MeasuredPhrase {
    origLines: string[];
    pronLines: string[];
    korLines: string[];
    width: number;
    height: number;
    gapAfter: number;
    showMarkAfter: boolean;
  }

  for (const section of song.sections) {
    ensureSpace(56);
    ctx.font = `700 12px ${FONT_FAMILY}`;
    ctx.fillStyle = '#2563EB';
    ctx.fillText(section.name, MARGIN_X, cursorY);
    const labelW = ctx.measureText(section.name).width;

    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(MARGIN_X + labelW + 12, cursorY + 7);
    ctx.lineTo(PAGE_W - MARGIN_X, cursorY + 7);
    ctx.stroke();
    cursorY += 28;

    for (const line of section.lines) {
      const measuredPhrases: MeasuredPhrase[] = line.phrases.map((phrase, idx) => {
        const hasMidBreath = phrase.breathAfter && idx < line.phrases.length - 1;

        let origLines: string[] = [];
        let origMaxW = 0;
        if (showOrig && phrase.original) {
          ctx.font = `600 16px ${FONT_FAMILY}`;
          origLines = wrapTextToLines(ctx, phrase.original, CONTENT_W);
          origMaxW = origLines.reduce(
            (max, l) => Math.max(max, ctx.measureText(l).width),
            0
          );
        }

        let pronLines: string[] = [];
        let pronMaxW = 0;
        if (showPron && phrase.pronunciation) {
          ctx.font = `500 13.5px ${FONT_FAMILY}`;
          pronLines = wrapTextToLines(ctx, phrase.pronunciation, CONTENT_W);
          pronMaxW = pronLines.reduce(
            (max, l) => Math.max(max, ctx.measureText(l).width),
            0
          );
        }

        let korLines: string[] = [];
        let korMaxW = 0;
        if (showKor && phrase.korean) {
          ctx.font = `400 12.5px ${FONT_FAMILY}`;
          korLines = wrapTextToLines(ctx, phrase.korean, CONTENT_W);
          korMaxW = korLines.reduce(
            (max, l) => Math.max(max, ctx.measureText(l).width),
            0
          );
        }

        const blockW = Math.min(CONTENT_W, Math.max(origMaxW, pronMaxW, korMaxW, 20));
        const blockH =
          origLines.length * 22 +
          pronLines.length * 19 +
          korLines.length * 18 +
          (showOrig && showPron ? 3 : 0) +
          (showKor && (showOrig || showPron) ? 3 : 0);

        return {
          origLines,
          pronLines,
          korLines,
          width: blockW,
          height: blockH,
          gapAfter: idx === line.phrases.length - 1 ? 0 : hasMidBreath ? gapPx : 10,
          showMarkAfter: Boolean(hasMidBreath && settings.showBreathMarks),
        };
      });

      // Group phrases into wrapped horizontal rows within CONTENT_W
      const rows: Array<{ items: MeasuredPhrase[]; rowHeight: number }> = [];
      let currentRow: MeasuredPhrase[] = [];
      let currentRowW = 0;
      let currentRowH = 0;

      for (const item of measuredPhrases) {
        const markExtra = item.showMarkAfter ? 24 : 0;
        if (currentRow.length > 0 && currentRowW + item.width > CONTENT_W) {
          rows.push({ items: currentRow, rowHeight: currentRowH });
          currentRow = [item];
          currentRowW = item.width + item.gapAfter + markExtra;
          currentRowH = item.height;
        } else {
          currentRow.push(item);
          currentRowW += item.width + item.gapAfter + markExtra;
          currentRowH = Math.max(currentRowH, item.height);
        }
      }
      if (currentRow.length > 0) {
        rows.push({ items: currentRow, rowHeight: currentRowH });
      }

      const showTimestamp = Boolean(settings.showTimestamps && line.timestamp);
      const isMajorBreath =
        line.breathAfter === 'long' || line.breathAfter === 'stanza';
      const showBreathFooter = Boolean(settings.showBreathMarks && isMajorBreath);

      const rowsTotalH =
        rows.reduce((sum, r) => sum + r.rowHeight, 0) +
        Math.max(0, rows.length - 1) * 14;
      const totalLineContentH =
        (showTimestamp ? 16 : 0) + rowsTotalH + (showBreathFooter ? 18 : 0);

      ensureSpace(totalLineContentH + 6);

      if (showTimestamp && line.timestamp) {
        ctx.font = `400 10.5px ${FONT_FAMILY}`;
        ctx.fillStyle = '#A1A1AA';
        ctx.fillText(line.timestamp, MARGIN_X, cursorY);
        cursorY += 16;
      }

      for (let rIdx = 0; rIdx < rows.length; rIdx += 1) {
        const row = rows[rIdx];
        let x = MARGIN_X;

        for (const item of row.items) {
          let y = cursorY;

          if (item.origLines.length > 0) {
            ctx.font = `600 16px ${FONT_FAMILY}`;
            ctx.fillStyle = '#18181B';
            for (const ol of item.origLines) {
              ctx.fillText(ol, x, y);
              y += 22;
            }
          }

          if (item.pronLines.length > 0) {
            if (item.origLines.length > 0) y += 3;
            ctx.font = `500 13.5px ${FONT_FAMILY}`;
            ctx.fillStyle = '#1D4ED8';
            for (const pl of item.pronLines) {
              ctx.fillText(pl, x, y);
              y += 19;
            }
          }

          if (item.korLines.length > 0) {
            if (item.origLines.length > 0 || item.pronLines.length > 0) y += 3;
            ctx.font = `400 12.5px ${FONT_FAMILY}`;
            ctx.fillStyle = '#52525B';
            for (const kl of item.korLines) {
              ctx.fillText(kl, x, y);
              y += 18;
            }
          }

          x += item.width;
          if (item.showMarkAfter) {
            ctx.font = `600 12px ${FONT_FAMILY}`;
            ctx.fillStyle = '#2563EB';
            const markOffset = Math.max(10, Math.round(item.gapAfter * 0.35));
            ctx.fillText('∨', x + markOffset, cursorY + 4);
            x += item.gapAfter + 18;
          } else {
            x += item.gapAfter;
          }
        }

        cursorY += row.rowHeight + (rIdx < rows.length - 1 ? 14 : 0);
      }

      if (showBreathFooter) {
        cursorY += 4;
        ctx.font = `400 10.5px ${FONT_FAMILY}`;
        ctx.fillStyle = '#A1A1AA';
        ctx.fillText(
          `— 숨 쉬는 구간${line.breathNote ? ` · ${line.breathNote}` : ''}`,
          MARGIN_X,
          cursorY
        );
        cursorY += 14;
      }

      cursorY += getLineAfterSpace(line.breathAfter);
    }

    cursorY += 20;
  }

  // Draw page numbers and assemble PDF
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  pages.forEach((canvas, idx) => {
    const pageCtx = canvas.getContext('2d');
    if (pageCtx) {
      pageCtx.font = `400 10.5px ${FONT_FAMILY}`;
      pageCtx.fillStyle = '#A1A1AA';
      pageCtx.fillText(song.title, MARGIN_X, PAGE_H - 34);
      const pageLabel = `${idx + 1} / ${pages.length}`;
      const labelW = pageCtx.measureText(pageLabel).width;
      pageCtx.fillText(pageLabel, PAGE_W - MARGIN_X - labelW, PAGE_H - 34);
    }

    if (idx > 0) {
      pdf.addPage('a4', 'portrait');
    }
    const imgData = canvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
    canvas.width = 0;
    canvas.height = 0;
  });

  pdf.save(`${sanitizeFilename(song.title)}_가사집.pdf`);
}
