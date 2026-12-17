import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  FileCode2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Printer,
} from 'lucide-react';
import { DisplaySettings, SongLyricsResult } from '../types/lyrics';
import {
  copyTextToClipboard,
  downloadLyricsAsDocx,
  downloadLyricsAsHtml,
  downloadLyricsAsMarkdown,
  downloadLyricsAsPdf,
  downloadLyricsAsTxt,
  formatLyricsAsMarkdown,
  formatLyricsAsPlainText,
} from '../utils/exporters';

interface ExportSidebarProps {
  song: SongLyricsResult;
  settings: DisplaySettings;
}

function getSafeExternalUrl(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export const ExportSidebar: React.FC<ExportSidebarProps> = ({
  song,
  settings,
}) => {
  const [copiedMode, setCopiedMode] = useState<'plain' | 'md' | null>(null);
  const [downloadingDocx, setDownloadingDocx] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setExportError(null);
  }, [song.id]);

  const totalPhrases = useMemo(
    () =>
      song.sections.reduce(
        (sum, sec) =>
          sum + sec.lines.reduce((lineSum, line) => lineSum + line.phrases.length, 0),
        0
      ),
    [song.sections]
  );

  const breathStops = useMemo(
    () =>
      song.sections.reduce(
        (sum, sec) =>
          sum +
          sec.lines.reduce((lineSum, line) => {
            const mid = line.phrases.filter(
              (p, i) => p.breathAfter && i < line.phrases.length - 1
            ).length;
            const end =
              line.breathAfter === 'long' || line.breathAfter === 'stanza' ? 1 : 0;
            return lineSum + mid + end;
          }, 0),
        0
      ),
    [song.sections]
  );

  const safeWatchUrl = getSafeExternalUrl(song.sourceUrl || song.youtubeUrl);

  const handleCopy = async (mode: 'plain' | 'md') => {
    setExportError(null);
    const content =
      mode === 'plain'
        ? formatLyricsAsPlainText(song, settings)
        : formatLyricsAsMarkdown(song, settings);
    const ok = await copyTextToClipboard(content);
    if (ok) {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      setCopiedMode(mode);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedMode(null);
        copyTimerRef.current = null;
      }, 2400);
    } else {
      setExportError('클립보드 복사에 실패했습니다. 브라우저 권한을 확인해 주세요.');
    }
  };

  const handleDownloadDocx = async () => {
    setExportError(null);
    setDownloadingDocx(true);
    try {
      await downloadLyricsAsDocx(song, settings);
    } catch {
      setExportError('Word 문서 생성 중 오류가 발생했습니다. 다시 시도해 주세요.');
    } finally {
      setDownloadingDocx(false);
    }
  };

  const handleDownloadPdf = async () => {
    setExportError(null);
    setDownloadingPdf(true);
    try {
      await downloadLyricsAsPdf(song, settings);
    } catch {
      setExportError('PDF 생성 중 오류가 발생했습니다. 다시 시도해 주세요.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <aside className="no-print w-full lg:w-[350px] shrink-0 space-y-5 lg:sticky lg:top-22 lg:self-start">
      {/* Media Player Card (YouTube or Niconico) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="aspect-video bg-slate-900 relative">
          <iframe
            key={`${song.platform || 'youtube'}-${song.videoId}`}
            className="w-full h-full"
            src={
              song.platform === 'nicovideo'
                ? `https://embed.nicovideo.jp/watch/${encodeURIComponent(song.videoId)}`
                : `https://www.youtube.com/embed/${encodeURIComponent(song.videoId)}`
            }
            title={`${song.title} player`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 mb-1">
            <span>{song.platform === 'nicovideo' ? '니코니코 동화' : 'YouTube'}</span>
            <span aria-hidden="true">·</span>
            <span>{song.originalLanguage}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">구절 {totalPhrases}개</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">호흡 {breathStops}곳</span>
          </div>
          <h3 className="font-semibold text-base text-slate-900 leading-snug truncate">
            {song.title}
          </h3>
          <p className="text-sm text-slate-600 mt-0.5 truncate">{song.artist}</p>
          {safeWatchUrl && (
            <a
              href={safeWatchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] transition-colors"
            >
              <span>
                {song.platform === 'nicovideo'
                  ? '니코니코 동화에서 열기'
                  : '유튜브에서 열기'}
              </span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Clipboard & External Document Export Panel */}
      <div
        id="export-panel"
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
      >
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            클립보드 복사 및 문서 저장
          </h3>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            현재 선택한 표기(원어·발음·해석)와 숨 쉬는 간격이 그대로 반영됩니다.
          </p>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={() => handleCopy('plain')}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            {copiedMode === 'plain' ? (
              <>
                <Check className="w-4 h-4" />
                <span>클립보드에 복사되었습니다</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                <span>클립보드에 복사</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleCopy('md')}
            className="w-full flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            {copiedMode === 'md' ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>마크다운 형식으로 복사됨</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>마크다운(Notion/Obsidian) 복사</span>
              </>
            )}
          </button>
        </div>

        <div className="pt-4 border-t border-slate-100">
          <div className="text-xs font-medium text-slate-500 mb-2.5">
            외부 문서 서식으로 저장
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-[#1D4ED8] bg-white border border-blue-200 hover:border-[#2563EB] hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>{downloadingPdf ? 'PDF 생성 중...' : 'PDF (.pdf)'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadDocx}
              disabled={downloadingDocx}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-[#1D4ED8] bg-white border border-blue-200 hover:border-[#2563EB] hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>{downloadingDocx ? 'Word 생성 중...' : 'Word (.docx)'}</span>
            </button>

            <button
              type="button"
              onClick={() => downloadLyricsAsHtml(song, settings)}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-[#1D4ED8] bg-white border border-blue-200 hover:border-[#2563EB] hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>웹 문서 (.html)</span>
            </button>

            <button
              type="button"
              onClick={() => downloadLyricsAsMarkdown(song, settings)}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-[#1D4ED8] bg-white border border-blue-200 hover:border-[#2563EB] hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>마크다운 (.md)</span>
            </button>

            <button
              type="button"
              onClick={() => downloadLyricsAsTxt(song, settings)}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-[#1D4ED8] bg-white border border-blue-200 hover:border-[#2563EB] hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>텍스트 (.txt)</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-[#1D4ED8] bg-blue-50/70 border border-blue-200 hover:border-[#2563EB] hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>바로 인쇄</span>
            </button>
          </div>
        </div>

        {exportError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2.5 text-xs text-red-900"
          >
            <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
            <span>{exportError}</span>
          </div>
        )}

        {song.sources && song.sources.length > 0 && (
          <div className="pt-4 border-t border-slate-100">
            <div className="text-xs font-medium text-slate-500 mb-2">
              참고 가사 출처
            </div>
            <ul className="space-y-1.5">
              {song.sources
                .map((src) => ({ ...src, safeUri: getSafeExternalUrl(src.uri) }))
                .filter((src): src is { title: string; uri: string; safeUri: string } => Boolean(src.safeUri))
                .slice(0, 4)
                .map((src, idx) => (
                  <li key={`${src.safeUri}-${idx}`}>
                    <a
                      href={src.safeUri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-slate-600 hover:text-[#2563EB] underline underline-offset-2 line-clamp-1"
                    >
                      {src.title}
                    </a>
                  </li>
                ))}
            </ul>
          </div>
        )}
      </div>
    </aside>
  );
};
