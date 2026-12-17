import React from 'react';

export type AppPage = 'extract' | 'find';

interface HeaderBarProps {
  activePage: AppPage;
  hasSong: boolean;
  onNavigatePage: (page: AppPage) => void;
  onFocusExtractInput: () => void;
  onJumpToSheet: () => void;
  onJumpToExport: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  activePage,
  hasSong,
  onNavigatePage,
  onFocusExtractInput,
  onJumpToSheet,
  onJumpToExport,
}) => {
  return (
    <header className="no-print border-b border-slate-200 bg-white/95 backdrop-blur-sm sticky top-0 z-30">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3 sm:gap-8">
        <a
          href="#extract"
          onClick={(e) => {
            e.preventDefault();
            onNavigatePage('extract');
          }}
          className="font-display text-[17px] sm:text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          숨표 가사집
        </a>

        <nav
          aria-label="주요 메뉴"
          className="flex items-center gap-3.5 sm:gap-7 text-[13px] sm:text-sm font-medium text-slate-600"
        >
          <button
            type="button"
            onClick={() => onNavigatePage('extract')}
            aria-current={activePage === 'extract' ? 'page' : undefined}
            className={`py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activePage === 'extract'
                ? 'text-[#1D4ED8] border-[#2563EB] font-semibold'
                : 'border-transparent hover:text-[#2563EB] hover:underline underline-offset-4'
            }`}
          >
            가사 추출
          </button>

          <button
            type="button"
            onClick={() => onNavigatePage('find')}
            aria-current={activePage === 'find' ? 'page' : undefined}
            className={`py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activePage === 'find'
                ? 'text-[#1D4ED8] border-[#2563EB] font-semibold'
                : 'border-transparent hover:text-[#2563EB] hover:underline underline-offset-4'
            }`}
          >
            노래 찾기
          </button>

          {activePage === 'extract' && (
            <>
              <button
                type="button"
                onClick={onJumpToSheet}
                disabled={!hasSong}
                className="hidden md:inline-block hover:text-[#2563EB] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                가사 악보
              </button>
              <button
                type="button"
                onClick={onJumpToExport}
                disabled={!hasSong}
                className="hidden md:inline-block hover:text-[#2563EB] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                복사 · 저장
              </button>
            </>
          )}
        </nav>

        <div className="hidden sm:flex items-center shrink-0">
          {activePage === 'extract' ? (
            <button
              type="button"
              onClick={onFocusExtractInput}
              className="px-4 py-2 text-xs sm:text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              새 링크 입력
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigatePage('extract')}
              className="px-4 py-2 text-xs sm:text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              가사 추출로 이동
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
