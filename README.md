# AlfSound — YouTube Player with Real-Time Lyrics & Offline Downloads

A red-and-black music web app built with **React + TypeScript + Vite**. Paste any YouTube link (or search YouTube) and it:

- Streams online audio through the app's audio player, with the YouTube embed as a fallback
- Shows **real-time synced lyrics** that highlight, karaoke-fill and auto-scroll with playback
- Lets you like songs, browse your queue / recently played, shuffle, repeat, seek and control volume
- **Downloads songs for offline listening** (stored in IndexedDB on your device)
- Works **without a connection** via a service worker: the app shell loads offline, and when there is no signal only your downloaded songs are shown and playable

Likes, history, queue, player settings and lyrics choices are stored in `localStorage`; downloads live in IndexedDB. No account is required.

Playback lives in the top-level `App` component, so changing AlfSound views does not unmount the audio element. The queue, current track index, playhead, volume, shuffle and repeat settings are saved locally. After a reload, the queue and position are restored paused; press Play to resume because browsers require a user gesture before restarting audio. Media Session metadata and play, pause, previous, next and seek actions are exposed to supported browser and operating-system controls. Background playback works while the browser and device allow media playback; if the computer itself sleeps, the browser cannot keep audio running.

## Run it

```bash
npm install
npm run dev
```

Open the URL Vite prints (usually `http://localhost:5173`, or the next free port if that one is taken).
For a production build:

```bash
npm run build
npm run preview
```

To open the development server from a phone on the same Wi-Fi, run `npm run dev:mobile` and open
the network URL Vite prints. For iPhone Home Screen installation and system media controls, serve
AlfSound from an HTTPS site in Safari, then use **Share → Add to Home Screen**. The `/api/audio`
route must also be available on the host; a static-only host cannot stream online tracks.

> Use `npm run dev` or `npm run preview` rather than opening `dist/index.html` directly: the
> Search tab needs the small local `/api/search` endpoint that the Vite config provides.

## How it works

| Feature | Implementation |
| --- | --- |
| Playback from a YouTube link / search | The persistent root `<audio>` in `src/App.tsx` streams `/api/audio?id=…` and also plays downloaded blobs; the hidden official [YouTube IFrame Player API](https://developers.google.com/youtube/iframe_api_reference) is the fallback. Wire a different audio provider into `loadTrackIntoEngine` in `src/App.tsx`. Links are parsed in `src/lib/youtube.ts`; title + channel are read via YouTube oEmbed. |
| Offline downloads | Tapping the download button calls the local `/api/audio?id=…` endpoint (`vite.config.ts`, backed by `@distube/ytdl-core`), which streams the best audio-only format. The browser saves the audio blob, metadata and cover image in IndexedDB (`src/lib/offline.ts`). Downloaded songs play through a hidden `<audio>` element using a blob URL, so they work with no connection. |
| Offline app shell | `src/main.tsx` registers `/sw.js`. In production builds a small Vite plugin precaches the built HTML/JS/CSS (plus manifest and icon); in development a runtime-caching worker is served. When offline, the UI filters every view to downloaded songs only and shows an offline notice. |
| Search tab | `vite.config.ts` adds a tiny server middleware (`/api/search`) that fetches YouTube's public search page server-side and reduces it to `{ videoId, title, author, duration, thumbnail, ... }`. No API key required. |
| Real-time lyrics | [LRCLIB](https://lrclib.net) (`/api/search`) — a free, open, CORS-enabled lyrics database. The app guesses "Artist" / "Song" from the video title, scores candidates by title, artist, duration and synced availability, then parses the LRC timestamps (`src/lib/lyrics.ts`). |
| Sync display | The active line is computed from the player's `getCurrentTime()` (polled ~10×/s) and compared with the next line's timestamp to drive a karaoke-style text fill. The list auto-centers the active line and pauses auto-scroll while you browse manually. Click any lyric line to seek there. |
| Wrong / missing lyrics | Use **"Wrong lyrics? Search manually"** in the Now Playing panel to pick the right LRCLIB entry. Your choice is remembered per track. |
| Persistence | Liked songs, recently played, queue, current track, volume, shuffle/repeat mode and manual lyric matches are saved in `localStorage`. |

## Project structure

```
src/
  App.tsx                     app state, player wiring, queue logic, keyboard shortcuts
  components/
    Sidebar.tsx               navigation + library shortcuts
    HomeView.tsx              paste-a-link hero, trending, recently played, browse categories
    SearchView.tsx            debounced YouTube search with results list
    TrackListView.tsx         Liked Songs / Recently Played / Queue views
    NowPlaying.tsx            artwork + synced/plain lyrics + manual lyrics search
    PlayerBar.tsx             play/pause, prev/next, shuffle, repeat, seek, volume
    ProgressBar.tsx           reusable pointer + keyboard slider
    Artwork.tsx               thumbnail with graceful fallbacks + offline cover support
  hooks/useYouTubePlayer.ts   wrapper around the YouTube IFrame Player API
  lib/
    youtube.ts                URL parsing, title parsing, oEmbed, search client
    offline.ts                IndexedDB storage for downloaded songs + cover caching
    lyrics.ts                 LRCLIB matching, scoring, LRC parser
    storage.ts, format.ts     localStorage helpers, time formatting
  styles.css                  red-and-black AlfSound theme, responsive down to phones
```

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / pause |
| `←` / `→` | Seek back / forward 5 seconds |
| `M` | Mute / unmute |

(When a slider or input is focused, its own keys take over.)

## Notes & limitations

- **YouTube embed restrictions:** some videos disable playback outside YouTube (embedding disabled), are private, region-locked, or age-restricted. In those cases the app shows a toast explaining why and you can try another link. Music videos from official channels are usually embeddable.
- **Lyrics coverage:** LRCLIB is community-maintained. Some tracks only have plain (unsynced) lyrics or none at all; the panel handles all three states and offers manual search.
- **Search endpoint:** `/api/search` relies on YouTube's public search page structure, which can change or rate-limit. If it fails, the Home link-paste player and lyrics still work normally.
- **Preview caveat:** some search results are 30–60 s previews or lyric videos whose timing may differ slightly from the official release; if lyrics drift, click the correct line to re-align or pick another lyrics entry.
- **Offline downloads:** only download content you have the right to save. Downloads are stored locally on the device and are removed when you delete them in the Downloads view.
- **Offline mode:** the web app shell and downloaded songs work offline. Search, trending, lyrics lookup and streaming non-downloaded songs need a connection.
- This is a personal demo project, **not affiliated with YouTube or any music service**. Audio is played through YouTube's official embed; lyrics come from LRCLIB. Please respect YouTube's Terms of Service and copyright rules when using it.
