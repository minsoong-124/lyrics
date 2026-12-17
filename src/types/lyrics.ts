export type BreathLevel = 'none' | 'short' | 'long' | 'stanza';

export type MediaPlatform = 'youtube' | 'nicovideo';

export interface LyricPhrase {
  original: string;
  pronunciation: string;
  korean: string;
  breathAfter: boolean;
}

export interface LyricLine {
  id: string;
  timestamp?: string;
  phrases: LyricPhrase[];
  breathAfter: BreathLevel;
  breathNote?: string;
}

export interface LyricSection {
  name: string;
  lines: LyricLine[];
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface SongLyricsResult {
  id: string;
  platform?: MediaPlatform;
  videoId: string;
  sourceUrl?: string;
  youtubeUrl: string;
  title: string;
  artist: string;
  originalLanguage: string;
  isKoreanOriginal: boolean;
  thumbnailUrl: string;
  summaryNote?: string;
  sections: LyricSection[];
  sources?: GroundingSource[];
  analyzedAt: string;
}

export interface SongLinkItem {
  label: string;
  platform: 'youtube' | 'nicovideo' | 'web';
  url: string;
  isDirectWatch?: boolean;
}

export interface SongMatchItem {
  title: string;
  artist: string;
  originalLanguage: string;
  matchedLyric: string;
  matchedPronunciation?: string;
  matchedMeaning: string;
  confidenceNote: string;
  links: SongLinkItem[];
}

export interface FindSongResult {
  query: string;
  matches: SongMatchItem[];
  sources: GroundingSource[];
  searchedAt: string;
}

export type LayerMode =
  | 'all'
  | 'original_pronunciation'
  | 'original_korean'
  | 'pronunciation_only';

export type SpacingMode = 'normal' | 'wide' | 'extra';

export interface DisplaySettings {
  layerMode: LayerMode;
  spacingMode: SpacingMode;
  showBreathMarks: boolean;
  showTimestamps: boolean;
}
