import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Music2,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { ExportSidebar } from './components/ExportSidebar';
import { AppPage, HeaderBar } from './components/HeaderBar';
import { LyricSheet } from './components/LyricSheet';
import { SongFinderPage } from './components/SongFinderPage';
import {
  DisplaySettings,
  FindSongResult,
  SongLyricsResult,
} from './types/lyrics';

const HISTORY_STORAGE_KEY = 'sumpio_recent_songs_v1';
const SETTINGS_STORAGE_KEY = 'sumpio_display_settings_v1';

const DEFAULT_SETTINGS: DisplaySettings = {
  layerMode: 'all',
  spacingMode: 'wide',
  showBreathMarks: true,
  showTimestamps: false,
};

const QUICK_SAMPLES = [
  {
    label: 'YouTube · YOASOBI — 夜に駆ける (일본어)',
    url: 'https://www.youtube.com/watch?v=x8VYWazR5mE',
  },
  {
    label: 'YouTube · Lady Gaga & Bruno Mars — Die With A Smile (영어)',
    url: 'https://www.youtube.com/watch?v=kPa7bsKwL-c',
  },
  {
    label: '니코니코 · 黒うさP — 千本桜 (sm15630734)',
    url: 'https://www.nicovideo.jp/watch/sm15630734',
  },
];

function getInitialPageFromHash(): AppPage {
  if (typeof window === 'undefined') return 'extract';
  return window.location.hash === '#find-song' ? 'find' : 'extract';
}

function loadSavedHistory(): SongLyricsResult[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function extractClientMediaKey(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/^(sm|nm|so)\d{1,12}$/i.test(trimmed)) {
    return `nicovideo:${trimmed.toLowerCase()}`;
  }
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return `youtube:${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.replace(/^(www\.|sp\.|m\.)/, '').toLowerCase();
    const parts = parsed.pathname.split('/').filter(Boolean);

    const watchIdPattern = /^(?:(?:sm|nm|so)\d{1,12}|\d{5,12})$/i;
    if (host === 'nico.ms' && parts[0] && watchIdPattern.test(parts[0])) {
      return `nicovideo:${parts[0].toLowerCase()}`;
    }
    if (host === 'nicovideo.jp' || host === 'embed.nicovideo.jp') {
      const watchIdx = parts.findIndex((p) => p === 'watch');
      const candidate = watchIdx !== -1 ? parts[watchIdx + 1] : parts.find((p) => /^(sm|nm|so)\d{1,12}$/i.test(p));
      if (candidate && watchIdPattern.test(candidate)) return `nicovideo:${candidate.toLowerCase()}`;
    }
    if (host === 'youtu.be' && parts[0] && /^[a-zA-Z0-9_-]{11}$/.test(parts[0])) {
      return `youtube:${parts[0]}`;
    }
    if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return `youtube:${v}`;
      if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0]) && /^[a-zA-Z0-9_-]{11}$/.test(parts[1])) {
        return `youtube:${parts[1]}`;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function loadSavedSettings(): DisplaySettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<DisplaySettings>;
    return {
      layerMode: parsed.layerMode ?? DEFAULT_SETTINGS.layerMode,
      spacingMode: parsed.spacingMode ?? DEFAULT_SETTINGS.spacingMode,
      showBreathMarks:
        typeof parsed.showBreathMarks === 'boolean'
          ? parsed.showBreathMarks
          : DEFAULT_SETTINGS.showBreathMarks,
      showTimestamps:
        typeof parsed.showTimestamps === 'boolean'
          ? parsed.showTimestamps
          : DEFAULT_SETTINGS.showTimestamps,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export default function App() {
  const [activePage, setActivePage] = useState<AppPage>(() =>
    getInitialPageFromHash()
  );
  const [mediaUrl, setMediaUrl] = useState('');
  const [currentSong, setCurrentSong] = useState<SongLyricsResult | null>(null);
  const [history, setHistory] = useState<SongLyricsResult[]>(() =>
    loadSavedHistory()
  );
  const [settings, setSettings] = useState<DisplaySettings>(() =>
    loadSavedSettings()
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finderQuery, setFinderQuery] = useState('');
  const [finderResult, setFinderResult] = useState<FindSongResult | null>(null);
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});

  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const syncPageFromUrl = () => {
      setActivePage(getInitialPageFromHash());
    };
    window.addEventListener('hashchange', syncPageFromUrl);
    window.addEventListener('popstate', syncPageFromUrl);
    return () => {
      window.removeEventListener('hashchange', syncPageFromUrl);
      window.removeEventListener('popstate', syncPageFromUrl);
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  const navigateToPage = (page: AppPage) => {
    setActivePage(page);
    const nextHash = page === 'find' ? '#find-song' : '#extract';
    if (window.location.hash !== nextHash) {
      window.history.pushState(null, '', nextHash);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const saveToHistory = (song: SongLyricsResult) => {
    setHistory((prev) => {
      const deduped = prev.filter(
        (item) =>
          !(
            item.videoId === song.videoId &&
            (item.platform || 'youtube') === (song.platform || 'youtube')
          )
      );
      const next = [song, ...deduped].slice(0, 8);
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const analyzeUrl = async (targetUrl: string, forceRefresh = false) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) {
      setError('유튜브 또는 니코니코 동화 링크를 먼저 입력해 주세요.');
      inputRef.current?.focus();
      return;
    }

    if (!forceRefresh) {
      const targetKey = extractClientMediaKey(trimmed);
      if (targetKey) {
        const cachedInHistory = history.find(
          (item) =>
            `${item.platform || 'youtube'}:${item.videoId.toLowerCase()}` === targetKey.toLowerCase() &&
            Array.isArray(item.sections) &&
            item.sections.length > 0
        );
        if (cachedInHistory) {
          abortRef.current?.abort();
          setLoading(false);
          setError(null);
          setCurrentSong(cachedInHistory);
          saveToHistory(cachedInHistory);
          return;
        }
      }
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 45000);

    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/analyze-lyrics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
        signal: controller.signal,
      });

      const rawText = await response.text();
      let data: (SongLyricsResult & { error?: string }) | null = null;
      try {
        data = rawText ? (JSON.parse(rawText) as SongLyricsResult & { error?: string }) : null;
      } catch {
        data = null;
      }

      if (!response.ok || !data) {
        throw new Error(data?.error || '가사를 분석하지 못했습니다. 잠시 후 다시 시도해 주세요.');
      }

      setCurrentSong(data);
      saveToHistory(data);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (timedOut) {
          setError('응답 시간이 초과되었습니다. 다시 시도 버튼을 눌러 주세요.');
        }
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : '네트워크 오류가 발생했습니다. 다시 시도해 주세요.'
      );
    } finally {
      window.clearTimeout(timeoutId);
      if (abortRef.current === controller) {
        setLoading(false);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void analyzeUrl(mediaUrl);
  };

  const handleSelectSample = (sampleUrl: string) => {
    setMediaUrl(sampleUrl);
    void analyzeUrl(sampleUrl);
  };

  const handleExtractFromFinder = (url: string) => {
    setMediaUrl(url);
    navigateToPage('extract');
    void analyzeUrl(url);
  };

  const handleSelectHistory = (song: SongLyricsResult) => {
    setCurrentSong(song);
    setMediaUrl(song.sourceUrl || song.youtubeUrl);
    setError(null);
    setTimeout(() => {
      document
        .getElementById('lyric-sheet')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const handleRemoveHistoryItem = (
    e: React.MouseEvent,
    song: SongLyricsResult
  ) => {
    e.stopPropagation();
    setHistory((prev) => {
      const next = prev.filter(
        (item) =>
          !(
            item.videoId === song.videoId &&
            (item.platform || 'youtube') === (song.platform || 'youtube')
          )
      );
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const handleClearHistory = () => {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  const handleResetExtractor = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setMediaUrl('');
    setCurrentSong(null);
    setError(null);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const focusInputSection = () => {
    if (activePage !== 'extract') {
      navigateToPage('extract');
    } else {
      document
        .getElementById('url-input')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    setTimeout(() => inputRef.current?.focus(), 200);
  };

  const jumpToSection = (id: string) => {
    document
      .getElementById(id)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div id="top" className="min-h-screen flex flex-col bg-white text-slate-900">
      <HeaderBar
        activePage={activePage}
        hasSong={Boolean(currentSong)}
        onNavigatePage={navigateToPage}
        onFocusExtractInput={focusInputSection}
        onJumpToSheet={() => jumpToSection('lyric-sheet')}
        onJumpToExport={() => jumpToSection('export-panel')}
      />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        {activePage === 'find' ? (
          <SongFinderPage
            query={finderQuery}
            result={finderResult}
            onChangeQuery={setFinderQuery}
            onChangeResult={setFinderResult}
            onExtractFromUrl={handleExtractFromFinder}
          />
        ) : (
          <>
            {/* Hero & Media URL Input (YouTube + Niconico) */}
            <section id="url-input" className="no-print mb-10">
              <div className="max-w-3xl">
                <p className="text-xs font-medium text-[#2563EB] mb-2 break-keep">
                  유튜브 · 니코니코 동화 가사 추출 스튜디오
                </p>
                <h1 className="font-display text-[21px] sm:text-4xl font-bold tracking-tight leading-[1.35] sm:leading-tight text-slate-900 break-keep [text-wrap:balance]">
                  <span className="inline-block">숨 쉬는 간격까지 정리된</span>{' '}
                  <span className="inline-block">나만의 가사 악보</span>
                </h1>
                <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed break-keep">
                  유튜브 또는 니코니코 동화 링크를 넣으면 원어 가사와 한국어 발음, 해석을 호흡 구간에 맞춰 넓은 간격으로 정리해 드립니다. 완성된 가사집은 복사하거나 PDF·Word·HTML·마크다운 문서로 저장할 수 있습니다.
                </p>
              </div>

              <form
                onSubmit={handleSubmit}
                className="mt-6 bg-white border border-slate-200 rounded-xl p-2 sm:p-2.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 focus-within:border-[#2563EB] transition-colors"
              >
                <div className="flex-1 flex items-center gap-2.5 px-3 min-w-0">
                  <Music2 className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    ref={inputRef}
                    type="text"
                    value={mediaUrl}
                    onChange={(e) => setMediaUrl(e.target.value)}
                    placeholder="유튜브(youtube.com, youtu.be) 또는 니코니코 동화(nicovideo.jp/watch/sm..., nico.ms) 링크를 붙여넣으세요"
                    aria-label="유튜브 또는 니코니코 동화 링크 입력"
                    className="w-full py-2 text-sm sm:text-[15px] text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none min-w-0"
                    disabled={loading}
                  />
                  {mediaUrl && !loading && (
                    <button
                      type="button"
                      onClick={() => {
                        setMediaUrl('');
                        setError(null);
                        inputRef.current?.focus();
                      }}
                      aria-label="입력 지우기"
                      className="p-1 text-slate-400 hover:text-[#2563EB] rounded cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {(mediaUrl || currentSong || error || loading) && (
                    <button
                      type="button"
                      onClick={handleResetExtractor}
                      className="px-4 py-2.5 text-sm font-medium text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>{loading ? '취소' : '초기화'}</span>
                    </button>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 sm:flex-initial px-5 py-2.5 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>{loading ? '가사 분석 중...' : '가사 정리하기'}</span>
                    {!loading && <ArrowRight className="w-4 h-4" />}
                  </button>
                </div>
              </form>

              {/* Quick Sample Tracks */}
              <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
                <span className="font-medium text-slate-700">예시 곡 바로 불러오기:</span>
                {QUICK_SAMPLES.map((sample) => (
                  <button
                    key={sample.url}
                    type="button"
                    disabled={loading}
                    onClick={() => handleSelectSample(sample.url)}
                    className="text-[#2563EB] hover:text-[#1D4ED8] underline underline-offset-4 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>

              {error && (
                <div
                  role="alert"
                  className="mt-5 bg-red-50 border border-red-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 text-sm text-red-900">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void analyzeUrl(mediaUrl, true)}
                    className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
                  >
                    다시 시도
                  </button>
                </div>
              )}
            </section>

            {/* Loading Skeleton */}
            {loading && (
              <section aria-live="polite" className="no-print mb-12">
                <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-10">
                  <div className="flex items-center justify-between gap-4 pb-6 mb-8 border-b border-slate-200">
                    <div>
                      <p className="text-sm font-medium text-slate-900">
                        영상의 음악을 분석해 가사와 발음, 숨 쉬는 간격을 정리하고 있습니다
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        보통 3~8초 정도 소요됩니다.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-8 animate-pulse">
                    {[1, 2, 3].map((block) => (
                      <div key={block} className="space-y-4">
                        <div className="h-3 w-20 bg-slate-200 rounded" />
                        <div className="flex flex-wrap gap-10">
                          <div className="space-y-2 w-56">
                            <div className="h-5 bg-slate-200 rounded w-full" />
                            <div className="h-4 bg-blue-100 rounded w-4/5" />
                            <div className="h-3.5 bg-slate-100 rounded w-5/6" />
                          </div>
                          <div className="space-y-2 w-48">
                            <div className="h-5 bg-slate-200 rounded w-full" />
                            <div className="h-4 bg-blue-100 rounded w-3/4" />
                            <div className="h-3.5 bg-slate-100 rounded w-4/5" />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* Main Workspace: Sidebar + Lyric Sheet */}
            {!loading && currentSong && (
              <section className="flex flex-col lg:flex-row items-start gap-8 mb-16">
                <ExportSidebar song={currentSong} settings={settings} />
                <LyricSheet
                  song={currentSong}
                  settings={settings}
                  onChangeSettings={setSettings}
                  onResetSettings={() => setSettings(DEFAULT_SETTINGS)}
                />
              </section>
            )}

            {/* Empty State Guide */}
            {!loading && !currentSong && (
              <section className="no-print mb-14 bg-white border border-slate-200 rounded-xl p-6 sm:p-10">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                  <div>
                    <div className="text-xs font-semibold text-[#2563EB] mb-2">
                      01. 유튜브 · 니코니코 지원
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 mb-2">
                      원어 · 발음 · 한국어 3단 정렬
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      유튜브와 니코니코 동화(sm...) 링크 모두 지원하며, 원어 가사 아래에 한국어 발음과 뜻을 나란히 배치합니다.
                    </p>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-[#2563EB] mb-2">
                      02. 숨 쉬는 부분 넓은 여백
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 mb-2">
                      호흡이 끊기는 지점을 크게 띄웁니다
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      한 소절 중간의 짧은 숨과 소절 사이의 긴 호흡을 구분해 가로·세로 여백을 넉넉히 띄워 시선이 자연스럽게 쉬어갑니다.
                    </p>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-[#2563EB] mb-2">
                      03. 클립보드 · 외부 문서 서식
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 mb-2">
                      원하는 서식으로 바로 내보내기
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      정리된 여백 그대로 클립보드에 복사하거나 Word(.docx), 웹 문서(.html), 마크다운(.md), 텍스트(.txt), PDF로 저장할 수 있습니다.
                    </p>
                  </div>
                </div>
              </section>
            )}

            {/* Recent History */}
            <section id="recent-history" className="no-print pt-8 border-t border-slate-200">
              <div className="flex items-center justify-between gap-4 mb-5">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-slate-500" />
                  <h2 className="text-base font-semibold text-slate-900">
                    최근 정리한 노래
                  </h2>
                  <span className="font-mono-tabular text-xs text-slate-500">
                    ({history.length})
                  </span>
                </div>

                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearHistory}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 rounded-md transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>기록 비우기</span>
                  </button>
                )}
              </div>

              {history.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">
                  아직 정리한 노래가 없습니다. 위 입력창에 유튜브나 니코니코 동화 링크를 넣으면 이곳에 보관되어 언제든 다시 열어볼 수 있습니다.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {history.map((item) => {
                    const isActive =
                      currentSong?.videoId === item.videoId &&
                      (currentSong?.platform || 'youtube') ===
                        (item.platform || 'youtube');
                    return (
                      <div
                        key={`${item.platform || 'youtube'}-${item.videoId}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectHistory(item)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelectHistory(item);
                          }
                        }}
                        className={`group text-left bg-white border rounded-xl overflow-hidden transition-colors cursor-pointer ${
                          isActive
                            ? 'border-[#2563EB]'
                            : 'border-slate-200 hover:border-[#2563EB]'
                        }`}
                      >
                        <div className="aspect-video bg-slate-100 relative overflow-hidden">
                          {item.thumbnailUrl && !failedThumbs[`${item.platform || 'youtube'}-${item.videoId}`] ? (
                            <img
                              src={item.thumbnailUrl}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedThumbs((prev) => ({
                                  ...prev,
                                  [`${item.platform || 'youtube'}-${item.videoId}`]: true,
                                }))
                              }
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center bg-slate-100 text-slate-400">
                              <Music2 className="w-6 h-6" />
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={(e) => handleRemoveHistoryItem(e, item)}
                            aria-label={`${item.title} 기록 삭제`}
                            className="absolute top-2 right-2 p-1.5 bg-[#1D4ED8]/85 hover:bg-[#1D4ED8] text-white rounded-md opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="p-3.5">
                          <div className="text-[11px] text-slate-500 mb-1 truncate">
                            {item.platform === 'nicovideo' ? '니코니코' : 'YouTube'} ·{' '}
                            {item.originalLanguage} · {item.sections.length}개 파트
                          </div>
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {item.title}
                          </div>
                          <div className="text-xs text-slate-600 truncate mt-0.5">
                            {item.artist}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <footer className="no-print border-t border-slate-200 py-6 px-4 sm:px-6 text-xs text-slate-500">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <span>숨표 가사집 · YouTube & 니코니코 동화 가사 정리 · 가사 기반 곡 찾기</span>
          <span>Word (.docx) · HTML · Markdown · TXT · PDF 지원</span>
        </div>
      </footer>
    </div>
  );
}
