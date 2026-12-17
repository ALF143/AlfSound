import { Download, Heart, History, Home, Library, ListMusic, Search } from 'lucide-react';
import type { View } from '../types';
import { cx } from '../lib/format';
import { AlfSoundLogo } from './Brand';

type Props = {
  view: View;
  onNavigate: (view: View) => void;
  likedCount: number;
  recentCount: number;
  queueCount: number;
  downloadsCount: number;
  offline: boolean;
};

export function Sidebar({
  view,
  onNavigate,
  likedCount,
  recentCount,
  queueCount,
  downloadsCount,
  offline,
}: Props) {
  return (
    <aside className="sidebar panel">
      <button className="brand" onClick={() => onNavigate('home')} aria-label="AlfSound — home">
        <AlfSoundLogo size={32} />
        <span>AlfSound</span>
      </button>

      <nav className="side-nav" aria-label="Main">
        <button
          className={cx('side-link', view === 'home' && 'is-active')}
          onClick={() => onNavigate('home')}
          aria-current={view === 'home' ? 'page' : undefined}
        >
          <Home size={22} />
          <span>Home</span>
        </button>
        <button
          className={cx('side-link', view === 'search' && 'is-active')}
          onClick={() => onNavigate('search')}
          aria-current={view === 'search' ? 'page' : undefined}
        >
          <Search size={22} />
          <span>Search</span>
        </button>
      </nav>

      <div className="lib-header">
        <Library size={22} />
        <span>Your Library</span>
      </div>

      <div className="lib-list">
        <button
          className={cx('lib-item', view === 'downloads' && 'is-active')}
          onClick={() => onNavigate('downloads')}
        >
          <span className="lib-icon lib-icon-downloads">
            <Download size={18} />
          </span>
          <span className="lib-text">
            <strong>Downloads</strong>
            <small>
              {downloadsCount} {downloadsCount === 1 ? 'song' : 'songs'} offline
            </small>
          </span>
        </button>
        <button
          className={cx('lib-item', view === 'liked' && 'is-active')}
          onClick={() => onNavigate('liked')}
        >
          <span className="lib-icon lib-icon-liked">
            <Heart size={18} fill="currentColor" />
          </span>
          <span className="lib-text">
            <strong>Liked Songs</strong>
            <small>
              {likedCount} {likedCount === 1 ? 'song' : 'songs'}
            </small>
          </span>
        </button>
        <button
          className={cx('lib-item', view === 'recent' && 'is-active')}
          onClick={() => onNavigate('recent')}
        >
          <span className="lib-icon lib-icon-recent">
            <History size={18} />
          </span>
          <span className="lib-text">
            <strong>Recently Played</strong>
            <small>
              {recentCount} {recentCount === 1 ? 'track' : 'tracks'}
            </small>
          </span>
        </button>
        <button
          className={cx('lib-item', view === 'queue' && 'is-active')}
          onClick={() => onNavigate('queue')}
        >
          <span className="lib-icon lib-icon-queue">
            <ListMusic size={18} />
          </span>
          <span className="lib-text">
            <strong>Queue</strong>
            <small>
              {queueCount} {queueCount === 1 ? 'track' : 'tracks'}
            </small>
          </span>
        </button>
      </div>

      <div className="sidebar-tip">
        {offline ? (
          <>
            <strong>You&apos;re offline</strong>
            <p>Showing your downloaded songs only. Everything you saved plays without a connection.</p>
          </>
        ) : (
          <>
            <strong>Take your music offline</strong>
            <p>
              Download any song with the download button. It is stored on this device and keeps
              playing with no signal.
            </p>
          </>
        )}
      </div>
    </aside>
  );
}
