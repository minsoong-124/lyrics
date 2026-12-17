import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  ExternalLink,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { FindSongResult, SongLinkItem } from '../types/lyrics';

interface SongFinderPageProps {
  query: string;
  result: FindSongResult | null;
  onChangeQuery: (next: string) => void;
  onChangeResult: (next: FindSongResult | null) => void;
  onExtractFromUrl: (url: string) => void;
}

const FINDER_HISTORY_KEY = 'sumpio_song_finder_history_v1';

const SAMPLE_LYRIC_QUERIES = [
  {
    label: '일본어 원어 가사',
    text: '沈むように溶けてゆくように 二人だけの空が広がる夜に',
  },
  {
    label: '한글 발음 표기',
    text: '유메나라바 도레호도 요캇타데쇼 이마데모 아나타노 코토오 유메니 미루',
  },
  {
    label: '영문 후리가나 (로마자)',
    text: 'shizumu youni tokete yuku youni futari dake no sora',
  },
  {
    label: '영어 가사 일부',
    text: "If the world was ending, I'd wanna be next to you",
  },
];

function loadFinderHistory(): FindSongResult[] {
  try {
    const raw = localStorage.getItem(FINDER_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getPlatformLabel(link: SongLinkItem): string {
  if (link.platform === 'youtube') return 'YouTube';
  if (link.platform === 'nicovideo') return '니코니코 동화';
  return '웹 링크';
}

function getSafeHttpUrl(rawUrl?: string): string | null {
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

export const SongFinderPage: React.FC<SongFinderPageProps> = ({
  query,
  result,
  onChangeQuery,
  onChangeResult,
  onExtractFromUrl,
}) => {
  const [history, setHistory] = useState<FindSongResult[]>(() =>
    loadFinderHistory()
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const saveHistory = (entry: FindSongResult) => {
    setHistory((prev) => {
      const deduped = prev.filter(
        (item) => item.query.toLowerCase() !== entry.query.toLowerCase()
      );
      const next = [entry, ...deduped].slice(0, 6);
      try {
        localStorage.setItem(FINDER_HISTORY_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota error
      }
      return next;
    });
  };

  const runSearch = async (targetQuery: string) => {
    const trimmed = targetQuery.trim();
    if (trimmed.length < 2) {
      setError('찾고 싶은 노래의 가사 구절을 2글자 이상 입력해 주세요.');
      textareaRef.current?.focus();
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 40000);

    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/find-song', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lyricsQuery: trimmed }),
        signal: controller.signal,
      });

      const rawText = await response.text();
      let data: (FindSongResult & { error?: string }) | null = null;
      try {
        data = rawText ? (JSON.parse(rawText) as FindSongResult & { error?: string }) : null;
      } catch {
        data = null;
      }

      if (!response.ok || !data) {
        throw new Error(data?.error || '가사로 노래를 찾지 못했습니다. 잠시 후 다시 시도해 주세요.');
      }

      onChangeResult(data);
      saveHistory(data);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (timedOut) {
          setError('검색 응답 시간이 초과되었습니다. 다시 검색을 눌러 주세요.');
        }
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : '검색 중 오류가 발생했습니다. 다시 시도해 주세요.'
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
    void runSearch(query);
  };

  const handleSampleClick = (text: string) => {
    onChangeQuery(text);
    void runSearch(text);
  };

  const handleClearHistory = () => {
    setHistory([]);
    try {
      localStorage.removeItem(FINDER_HISTORY_KEY);
    } catch {
      // Ignore
    }
  };

  const handleResetFinder = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    onChangeQuery('');
    onChangeResult(null);
    setError(null);
    setTimeout(() => textareaRef.current?.focus(), 50);
  };

  return (
    <div className="space-y-10">
      {/* Hero & Lyrics Search Form */}
      <section className="max-w-3xl">
        <p className="text-xs font-medium text-[#2563EB] mb-2 break-keep">
          가사 기반 노래 찾기
        </p>
        <h1 className="font-display text-[21px] sm:text-4xl font-bold tracking-tight leading-[1.35] sm:leading-tight text-slate-900 break-keep [text-wrap:balance]">
          <span className="inline-block">기억나는 가사로</span>{' '}
          <span className="inline-block">곡 제목과 링크 찾기</span>
        </h1>
        <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed break-keep">
          원어 가사는 물론 들리는 대로 적은 한국어 발음, 일본어 후리가나의 영문(로마자) 표기, 한국어 뜻만 입력해도 노래 제목과 아티스트, 유튜브·니코니코 동화 링크를 찾아드립니다. 찾은 링크는 바로 가사 추출 페이지로 보내 정리할 수 있습니다.
        </p>

        <form
          onSubmit={handleSubmit}
          className="mt-6 bg-white border border-slate-200 rounded-xl p-4 focus-within:border-[#2563EB] transition-colors"
        >
          <div className="flex items-start gap-3">
            <Search className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
            <textarea
              ref={textareaRef}
              rows={3}
              value={query}
              onChange={(e) => onChangeQuery(e.target.value)}
              placeholder="예: 沈むように溶けてゆくように / 유메나라바 도레호도 요캇타데쇼 / shizumu youni toketeyuku youni / If the world was ending"
              aria-label="찾고 싶은 노래의 가사 입력"
              disabled={loading}
              className="w-full text-sm sm:text-[15px] text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none resize-y leading-relaxed"
            />
            {query && !loading && (
              <button
                type="button"
                onClick={() => {
                  onChangeQuery('');
                  setError(null);
                  textareaRef.current?.focus();
                }}
                aria-label="입력 지우기"
                className="p-1 text-slate-400 hover:text-[#2563EB] rounded cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500">
              원어 · 한국어 발음 · 일본어 영문 후리가나(로마자) · 해석 모두 검색 가능합니다.
            </span>

            <div className="flex items-center gap-2 shrink-0">
              {(query || result || error || loading) && (
                <button
                  type="button"
                  onClick={handleResetFinder}
                  className="px-4 py-2.5 text-sm font-medium text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{loading ? '취소' : '초기화'}</span>
                </button>
              )}

              <button
                type="submit"
                disabled={loading}
                className="px-5 py-2.5 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>{loading ? '노래 찾는 중...' : '노래 제목·링크 찾기'}</span>
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </form>

        <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
          <span className="font-medium text-slate-700">예시 가사로 찾아보기:</span>
          {SAMPLE_LYRIC_QUERIES.map((sample) => (
            <button
              key={sample.label}
              type="button"
              disabled={loading}
              onClick={() => handleSampleClick(sample.text)}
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
              onClick={() => void runSearch(query)}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
            >
              다시 검색
            </button>
          </div>
        )}
      </section>

      {/* Loading Skeleton */}
      {loading && (
        <section aria-live="polite" className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-6 animate-pulse space-y-4">
            <div className="text-sm font-medium text-slate-700">
              입력한 가사와 일치하는 곡 정보와 감상 링크를 검색하고 있습니다...
            </div>
            <div className="h-6 w-64 bg-slate-200 rounded" />
            <div className="h-16 bg-slate-100 rounded-lg w-full" />
            <div className="flex gap-3">
              <div className="h-9 w-36 bg-blue-100 rounded-lg" />
              <div className="h-9 w-36 bg-slate-100 rounded-lg" />
            </div>
          </div>
        </section>
      )}

      {/* Search Results */}
      {!loading && result && (
        <section className="space-y-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-3">
            <h2 className="text-base font-semibold text-slate-900">
              검색 결과 ({result.matches.length}곡)
            </h2>
            <span className="text-xs text-slate-500 truncate max-w-md">
              검색 가사: “{result.query}”
            </span>
          </div>

          <div className="space-y-5">
            {result.matches.map((match, idx) => {
              const directExtractLink = match.links.find((l) => l.isDirectWatch);

              return (
                <article
                  key={`${match.title}-${idx}`}
                  className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 mb-1.5">
                        <span className="font-semibold text-[#2563EB]">
                          {idx === 0 ? '가장 유력한 곡' : `연관 곡 ${idx + 1}`}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{match.originalLanguage}</span>
                      </div>
                      <h3 className="font-display text-xl sm:text-2xl font-bold text-slate-900 break-keep">
                        {match.title}
                      </h3>
                      <p className="text-sm text-slate-600 mt-1">{match.artist}</p>
                    </div>

                    {directExtractLink && (
                      <button
                        type="button"
                        onClick={() => onExtractFromUrl(directExtractLink.url)}
                        className="px-4 py-2.5 text-xs sm:text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer self-start"
                      >
                        <span>이 곡 가사 정리하기</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {match.matchedLyric && (
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1.5">
                      <div className="text-xs font-medium text-slate-500">
                        일치하는 가사 구절
                      </div>
                      <p className="text-base font-semibold text-slate-900 leading-relaxed">
                        {match.matchedLyric}
                      </p>
                      {match.matchedPronunciation && (
                        <p className="text-sm font-medium text-[#1D4ED8] leading-relaxed">
                          {match.matchedPronunciation}
                        </p>
                      )}
                      {match.matchedMeaning && (
                        <p className="text-sm text-slate-600 leading-relaxed">
                          {match.matchedMeaning}
                        </p>
                      )}
                    </div>
                  )}

                  {match.confidenceNote && (
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                      {match.confidenceNote}
                    </p>
                  )}

                  {/* Links */}
                  <div className="pt-3 border-t border-slate-100">
                    <div className="text-xs font-medium text-slate-500 mb-2.5">
                      노래 감상 및 검색 링크
                    </div>
                    <div className="flex flex-wrap gap-2.5">
                      {match.links
                        .map((link) => ({ ...link, safeUrl: getSafeHttpUrl(link.url) }))
                        .filter((link): link is SongLinkItem & { safeUrl: string } => Boolean(link.safeUrl))
                        .map((link, lIdx) => (
                          <div
                            key={`${link.safeUrl}-${lIdx}`}
                            className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden bg-white"
                          >
                            <a
                              href={link.safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                            >
                              <span className="text-[#2563EB] font-semibold">
                                {getPlatformLabel(link)}
                              </span>
                              <span aria-hidden="true" className="text-slate-300">
                                ·
                              </span>
                              <span className="max-w-[200px] truncate">
                                {link.label}
                              </span>
                              <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                            </a>

                            {link.isDirectWatch && (
                              <button
                                type="button"
                                onClick={() => onExtractFromUrl(link.safeUrl)}
                                className="px-3 py-2 text-xs font-medium text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 border-l border-slate-200 transition-colors whitespace-nowrap cursor-pointer"
                              >
                                가사 추출
                              </button>
                            )}
                          </div>
                        ))}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Empty State */}
      {!loading && !result && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div>
              <div className="text-xs font-semibold text-[#2563EB] mb-2">
                01. 한글 발음 · 영문 후리가나 인식
              </div>
              <h3 className="text-base font-semibold text-slate-900 mb-1.5">
                정확한 철자나 한자를 몰라도 됩니다
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                일본어 한자를 모를 때 후리가나를 영문 로마자(예: shizumu youni)로 적거나, 외국어 가사를 들리는 대로 한글 발음(예: 유메나라바 도레호도)으로 입력해도 원어 가사로 복원해 곡을 찾습니다.
              </p>
            </div>
            <div>
              <div className="text-xs font-semibold text-[#2563EB] mb-2">
                02. 곡 제목 + 링크 즉시 확인
              </div>
              <h3 className="text-base font-semibold text-slate-900 mb-1.5">
                유튜브와 니코니코 동화 연결
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                곡 제목과 아티스트는 물론 실제 감상할 수 있는 유튜브·니코니코 동화 링크와 웹 출처를 한 화면에서 제공합니다.
              </p>
            </div>
            <div>
              <div className="text-xs font-semibold text-[#2563EB] mb-2">
                03. 가사 추출로 바로 연동
              </div>
              <h3 className="text-base font-semibold text-slate-900 mb-1.5">
                한 번의 클릭으로 호흡 가사집 완성
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                찾은 영상 링크 옆의 ‘가사 추출’ 버튼을 누르면 가사 추출 페이지로 이동해 전체 발음·해석·호흡 간격 가사집을 만들어 드립니다.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Recent Song Searches */}
      <section className="pt-8 border-t border-slate-200">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-slate-500" />
            <h2 className="text-base font-semibold text-slate-900">
              최근 찾은 노래 기록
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
          <p className="text-sm text-slate-500 py-2">
            아직 가사로 찾은 노래 기록이 없습니다.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {history.map((item, idx) => {
              const topMatch = item.matches[0];
              return (
                <button
                  key={`${item.query}-${idx}`}
                  type="button"
                  onClick={() => {
                    onChangeQuery(item.query);
                    onChangeResult(item);
                    setError(null);
                  }}
                  className="text-left bg-white border border-slate-200 hover:border-[#2563EB] rounded-xl p-4 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 text-[11px] text-[#2563EB] font-medium mb-1">
                    <Sparkles className="w-3 h-3" />
                    <span>{topMatch?.originalLanguage || '검색 기록'}</span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {topMatch ? `${topMatch.title} — ${topMatch.artist}` : item.query}
                  </div>
                  <div className="text-xs text-slate-500 truncate mt-1">
                    “{item.query}”
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
