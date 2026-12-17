export type Track = {
  id: string;
  videoId: string;
  /** Cleaned display title */
  title: string;
  /** Cleaned display artist */
  artist: string;
  thumbnail: string;
  /** Seconds (may be unknown until the player loads the video) */
  duration?: number;
  /** Original YouTube title / channel, used as fallback hints for lyric matching */
  rawTitle?: string;
  rawArtist?: string;
  /** Inline cover image (data URL) stored with an offline download */
  localThumbnail?: string;
};

export type SearchResult = {
  videoId: string;
  title: string;
  author: string;
  duration: number | null;
  durationText: string | null;
  thumbnail: string;
  views: string | null;
  published: string | null;
};

export type LyricLine = {
  time: number;
  text: string;
};

export type LyricsResult =
  | {
      status: 'synced';
      lines: LyricLine[];
      trackName: string;
      artistName: string;
      albumName?: string;
    }
  | {
      status: 'plain';
      text: string;
      trackName: string;
      artistName: string;
      albumName?: string;
    }
  | { status: 'instrumental'; trackName: string; artistName: string }
  | { status: 'none' };

export type LyricsState = LyricsResult | { status: 'idle' } | { status: 'loading' };

export type LyricCandidate = {
  id: number;
  trackName: string;
  artistName: string;
  albumName: string;
  duration: number;
  hasSynced: boolean;
  hasPlain: boolean;
  instrumental: boolean;
};

export type RepeatMode = 'off' | 'all' | 'one';

export type View = 'home' | 'search' | 'liked' | 'recent' | 'queue' | 'downloads';
