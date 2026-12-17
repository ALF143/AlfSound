export function AlfSoundLogo({ size = 32 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 1024 1024"
      width={size}
      height={size}
      aria-hidden="true"
      className="brand-logo"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="alf-band" x1="252" y1="250" x2="772" y2="620" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ff4d6d" />
          <stop offset="0.55" stopColor="#ff2558" />
          <stop offset="1" stopColor="#e0185a" />
        </linearGradient>
        <linearGradient id="alf-cup" x1="222" y1="520" x2="300" y2="692" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ff8a3d" />
          <stop offset="0.55" stopColor="#ff3b55" />
          <stop offset="1" stopColor="#ff1d6c" />
        </linearGradient>
        <linearGradient id="alf-bar" x1="0" y1="520" x2="0" y2="700" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ff8f3d" />
          <stop offset="1" stopColor="#ff2458" />
        </linearGradient>
        <linearGradient id="alf-a" x1="340" y1="362" x2="700" y2="800" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ff8040" />
          <stop offset="0.5" stopColor="#ff3355" />
          <stop offset="1" stopColor="#ff0a58" />
        </linearGradient>
        <linearGradient id="alf-wave" x1="336" y1="570" x2="692" y2="720" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ff5a3d" />
          <stop offset="0.5" stopColor="#ff2a58" />
          <stop offset="1" stopColor="#ff1466" />
        </linearGradient>
      </defs>

      {/* Headphone band: dark inner arc + pink outer arc */}
      <path
        d="M286 546C294 388 388 292 512 292C636 292 730 388 738 546"
        stroke="#3b1a45"
        strokeWidth="34"
        strokeLinecap="round"
      />
      <path
        d="M252 570C252 360 370 250 512 250C654 250 772 360 772 570"
        stroke="url(#alf-band)"
        strokeWidth="38"
        strokeLinecap="round"
      />

      {/* Sound bars (left, then mirrored right) */}
      <g fill="url(#alf-bar)">
        <rect x="108" y="588" width="18" height="54" rx="9" />
        <rect x="134" y="548" width="18" height="108" rx="9" />
        <rect x="162" y="521" width="20" height="152" rx="10" />
        <rect x="192" y="556" width="18" height="94" rx="9" />
      </g>
      <g fill="url(#alf-bar)" transform="translate(1024 0) scale(-1 1)">
        <rect x="108" y="588" width="18" height="54" rx="9" />
        <rect x="134" y="548" width="18" height="108" rx="9" />
        <rect x="162" y="521" width="20" height="152" rx="10" />
        <rect x="192" y="556" width="18" height="94" rx="9" />
      </g>

      {/* Ear cups: orange outer shell + dark purple cushion */}
      <rect x="222" y="520" width="70" height="172" rx="35" fill="url(#alf-cup)" />
      <rect x="284" y="500" width="42" height="198" rx="21" fill="#3b1a45" />
      <rect
        x="222"
        y="520"
        width="70"
        height="172"
        rx="35"
        fill="url(#alf-cup)"
        transform="translate(1024 0) scale(-1 1)"
      />
      <rect
        x="284"
        y="500"
        width="42"
        height="198"
        rx="21"
        fill="#3b1a45"
        transform="translate(1024 0) scale(-1 1)"
      />

      {/* Letter A */}
      <path
        d="M468 362L556 362L724 788L636 788L512 508L388 788L300 788Z"
        fill="url(#alf-a)"
      />

      {/* Waveform ribbon crossing the A */}
      <path
        d="M336 648C362 648 372 656 388 636C400 620 414 612 428 630C440 646 448 662 462 644C476 624 486 570 504 570C522 570 532 640 548 690C556 716 564 726 572 700C582 668 594 592 612 592C628 592 638 636 654 644C666 650 678 648 692 638"
        stroke="#08060c"
        strokeWidth="34"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M336 648C362 648 372 656 388 636C400 620 414 612 428 630C440 646 448 662 462 644C476 624 486 570 504 570C522 570 532 640 548 690C556 716 564 726 572 700C582 668 594 592 612 592C628 592 638 636 654 644C666 650 678 648 692 638"
        stroke="url(#alf-wave)"
        strokeWidth="20"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M336 648C362 648 372 656 388 636C400 620 414 612 428 630C440 646 448 662 462 644C476 624 486 570 504 570C522 570 532 640 548 690C556 716 564 726 572 700C582 668 594 592 612 592C628 592 638 636 654 644C666 650 678 648 692 638"
        stroke="#08060c"
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function YouTubeIcon({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="currentColor">
      <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31.3 31.3 0 0 0 0 12a31.3 31.3 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31.3 31.3 0 0 0 24 12a31.3 31.3 0 0 0-.5-5.8ZM9.6 15.6V8.4L15.8 12l-6.2 3.6Z" />
    </svg>
  );
}
