import React, { useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  BreathLevel,
  DisplaySettings,
  LayerMode,
  SongLyricsResult,
  SpacingMode,
} from '../types/lyrics';

interface LyricSheetProps {
  song: SongLyricsResult;
  settings: DisplaySettings;
  onChangeSettings: (next: DisplaySettings) => void;
  onResetSettings: () => void;
}

const LAYER_OPTIONS: Array<{ value: LayerMode; label: string }> = [
  { value: 'all', label: '전체 (원어·발음·해석)' },
  { value: 'original_pronunciation', label: '원어 + 발음' },
  { value: 'original_korean', label: '원어 + 해석' },
  { value: 'pronunciation_only', label: '발음 집중' },
];

const SPACING_OPTIONS: Array<{ value: SpacingMode; label: string }> = [
  { value: 'normal', label: '보통' },
  { value: 'wide', label: '넓게' },
  { value: 'extra', label: '아주 넓게' },
];

function getHorizontalBreathGapClass(spacing: SpacingMode): string {
  switch (spacing) {
    case 'extra':
      return 'mr-12 sm:mr-16';
    case 'wide':
      return 'mr-8 sm:mr-12';
    case 'normal':
    default:
      return 'mr-5 sm:mr-7';
  }
}

function getLineBottomSpaceClass(breath: BreathLevel, spacing: SpacingMode): string {
  if (spacing === 'extra') {
    switch (breath) {
      case 'none':
        return 'mb-4';
      case 'short':
        return 'mb-10';
      case 'long':
        return 'mb-16';
      case 'stanza':
        return 'mb-24';
    }
  }
  if (spacing === 'wide') {
    switch (breath) {
      case 'none':
        return 'mb-3';
      case 'short':
        return 'mb-7';
      case 'long':
        return 'mb-12';
      case 'stanza':
        return 'mb-16';
    }
  }
  switch (breath) {
    case 'none':
      return 'mb-2';
    case 'short':
      return 'mb-5';
    case 'long':
      return 'mb-8';
    case 'stanza':
      return 'mb-12';
  }
}

export const LyricSheet: React.FC<LyricSheetProps> = ({
  song,
  settings,
  onChangeSettings,
  onResetSettings,
}) => {
  const isDefaultSettings =
    settings.layerMode === 'all' &&
    settings.spacingMode === 'wide' &&
    settings.showBreathMarks &&
    !settings.showTimestamps;
  const showOriginal = settings.layerMode !== 'pronunciation_only';
  const showPronunciation =
    settings.layerMode === 'all' ||
    settings.layerMode === 'original_pronunciation' ||
    settings.layerMode === 'pronunciation_only';
  const showKorean =
    settings.layerMode === 'all' || settings.layerMode === 'original_korean';

  const horizontalGapClass = getHorizontalBreathGapClass(settings.spacingMode);
  const totalLines = useMemo(
    () => song.sections.reduce((acc, s) => acc + s.lines.length, 0),
    [song.sections]
  );

  return (
    <div id="lyric-sheet" className="flex-1 min-w-0">
      {/* Workspace Toolbar */}
      <div className="no-print mb-5 bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {LAYER_OPTIONS.map((opt) => {
              const active = settings.layerMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    onChangeSettings({ ...settings, layerMode: opt.value })
                  }
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#2563EB] text-white shadow-xs'
                      : 'text-slate-600 hover:text-[#1D4ED8] hover:bg-blue-50/80'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
              숨 간격
            </span>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {SPACING_OPTIONS.map((opt) => {
                const active = settings.spacingMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      onChangeSettings({ ...settings, spacingMode: opt.value })
                    }
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#2563EB] text-white shadow-xs'
                        : 'text-slate-600 hover:text-[#1D4ED8] hover:bg-blue-50/80'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-5">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={settings.showBreathMarks}
                onChange={(e) =>
                  onChangeSettings({
                    ...settings,
                    showBreathMarks: e.target.checked,
                  })
                }
                className="accent-[#2563EB] w-4 h-4 rounded cursor-pointer"
              />
              <span>호흡 기호(∨) 및 숨 고르기 표시</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={settings.showTimestamps}
                onChange={(e) =>
                  onChangeSettings({
                    ...settings,
                    showTimestamps: e.target.checked,
                  })
                }
                className="accent-[#2563EB] w-4 h-4 rounded cursor-pointer"
              />
              <span>타임스탬프 표시</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 bg-slate-900 rounded-xs inline-block" />
              원어
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 bg-[#2563EB] rounded-xs inline-block" />
              발음
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 bg-slate-400 rounded-xs inline-block" />
              해석
            </span>

            {!isDefaultSettings && (
              <button
                type="button"
                onClick={onResetSettings}
                className="ml-2 inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>보기 초기화</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Archival Lyric Sheet */}
      <article className="print-sheet bg-white border border-slate-200 rounded-xl p-6 sm:p-10">
        {/* Sheet Header */}
        <header className="pb-6 mb-8 border-b border-slate-200">
          <div className="text-xs text-slate-500 mb-2 flex flex-wrap items-center gap-2">
            <span>{song.originalLanguage}</span>
            <span aria-hidden="true">·</span>
            <span>{song.artist}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {totalLines}줄
            </span>
          </div>

          <h2 className="font-display text-xl sm:text-3xl font-bold tracking-tight text-slate-900 break-keep [text-wrap:balance]">
            {song.title}
          </h2>

          {song.summaryNote && (
            <p className="mt-3 text-sm text-slate-600 leading-relaxed max-w-2xl">
              {song.summaryNote}
            </p>
          )}
        </header>

        {/* Sections */}
        <div className="space-y-12">
          {song.sections.map((section, sIdx) => (
            <section key={`${section.name}-${sIdx}`}>
              <div className="flex items-center gap-3 mb-6">
                <h3 className="text-xs font-semibold tracking-wider text-[#2563EB] whitespace-nowrap">
                  {section.name}
                </h3>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <div>
                {section.lines.map((line) => {
                  const bottomSpaceClass = getLineBottomSpaceClass(
                    line.breathAfter,
                    settings.spacingMode
                  );
                  const isMajorBreath =
                    line.breathAfter === 'long' || line.breathAfter === 'stanza';

                  return (
                    <div
                      key={line.id}
                      className={`print-avoid-break ${bottomSpaceClass}`}
                    >
                      {settings.showTimestamps && line.timestamp && (
                        <div className="font-mono-tabular text-[11px] text-slate-400 mb-1.5">
                          {line.timestamp}
                        </div>
                      )}

                      <div className="flex flex-wrap items-start gap-y-5">
                        {line.phrases.map((phrase, pIdx) => {
                          const hasMidBreath =
                            phrase.breathAfter && pIdx < line.phrases.length - 1;

                          return (
                            <React.Fragment key={`${line.id}-p${pIdx}`}>
                              <div
                                className={`flex flex-col gap-1 ${
                                  hasMidBreath
                                    ? settings.showBreathMarks
                                      ? 'mr-3 sm:mr-4'
                                      : horizontalGapClass
                                    : 'mr-2'
                                }`}
                              >
                                {showOriginal && phrase.original && (
                                  <span className="text-[17px] sm:text-[19px] font-semibold text-slate-900 leading-snug">
                                    {phrase.original}
                                  </span>
                                )}
                                {showPronunciation && phrase.pronunciation && (
                                  <span className="text-[15px] font-medium text-[#1D4ED8] leading-snug">
                                    {phrase.pronunciation}
                                  </span>
                                )}
                                {showKorean && phrase.korean && (
                                  <span className="text-[13.5px] text-slate-500 leading-relaxed">
                                    {phrase.korean}
                                  </span>
                                )}
                              </div>

                              {hasMidBreath && settings.showBreathMarks && (
                                <span
                                  aria-label="숨 쉬는 간격"
                                  title="숨 쉬는 간격"
                                  className={`inline-flex items-center justify-center text-xs font-semibold text-[#2563EB] select-none pt-1 ${horizontalGapClass}`}
                                >
                                  ∨
                                </span>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </div>

                      {settings.showBreathMarks && isMajorBreath && (
                        <div className="mt-2.5 flex items-center gap-2 text-[11px] text-slate-400 select-none">
                          <span className="w-5 h-px bg-slate-200 inline-block" />
                          <span>
                            숨 쉬는 구간
                            {line.breathNote ? ` · ${line.breathNote}` : ''}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </article>
    </div>
  );
};
