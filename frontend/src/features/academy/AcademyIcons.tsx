export function ShieldCheckIcon({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 2.5L4.5 5.8v5.9c0 4.8 3.2 9.1 7.5 10.3 4.3-1.2 7.5-5.5 7.5-10.3V5.8L12 2.5z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M9 12.2l2.1 2.1 4.2-4.4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function HomeIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5.5v-6h-5v6H4a1 1 0 01-1-1v-9.5z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PhoneShieldIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M6.6 3.5h2.9a1 1 0 01.98.8l.55 2.75a1 1 0 01-.28.92l-1.5 1.5a13.5 13.5 0 005.28 5.28l1.5-1.5a1 1 0 01.92-.28l2.75.55a1 1 0 01.8.98v2.9a1.5 1.5 0 01-1.64 1.5A16.5 16.5 0 013.5 5.14 1.5 1.5 0 015 3.5h1.6z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ChatSmsIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M4 5.5A2.5 2.5 0 016.5 3h11A2.5 2.5 0 0120 5.5v8A2.5 2.5 0 0117.5 16H9l-4.5 4v-4H6.5A2.5 2.5 0 014 13.5v-8z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M8 8.5h8M8 11.5h5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function GradCapIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 4L2 9l10 5 10-5-10-5z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M6 11.5v4.8c0 1.4 2.7 2.7 6 2.7s6-1.3 6-2.7v-4.8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BookCompassIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M4 5.5A2.5 2.5 0 016.5 3H12v17H6.5A2.5 2.5 0 004 22V5.5zM20 5.5A2.5 2.5 0 0017.5 3H12v17h5.5a2.5 2.5 0 012.5 2V5.5z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ScaleLawIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 3v17M6 20h12M4 7h16M6 7l-2.5 5.5a3 3 0 005 0L6 7zm12 0l-2.5 5.5a3 3 0 005 0L18 7z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ChartHistoryIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M4 19V5M4 19h16M8 15l3.5-4 3 2.5L19 8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function MicWaveIcon({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
      <path
        d="M5.5 11.5a6.5 6.5 0 0013 0M12 18v3m-3.5 0h7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ArrowRightCircle({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full bg-teal-50 text-teal-700 transition group-hover:bg-teal-600 group-hover:text-white ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
        <path
          d="M4.5 10h11m0 0l-4-4m4 4l-4 4"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export function AcademyHeroIllustration({ className = 'w-56 h-36' }: { className?: string }) {
  return (
    <svg viewBox="0 0 260 170" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="tvWaveGrad" x1="0" y1="0" x2="260" y2="170" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#99F6E4" stopOpacity="0.65" />
          <stop offset="100%" stopColor="#0D9488" stopOpacity="0.25" />
        </linearGradient>
      </defs>
      {/* Decorative soft teal waves */}
      <path
        d="M18 138C60 95 110 155 162 110C205 73 228 96 254 66V170H18V138Z"
        fill="url(#tvWaveGrad)"
      />
      {/* Alert triangle */}
      <path
        d="M65 50L97 108H33L65 50Z"
        fill="#FEF3C7"
        stroke="#D97706"
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
      <path d="M65 71V86" stroke="#B45309" strokeWidth="4" strokeLinecap="round" />
      <circle cx="65" cy="96" r="2.6" fill="#B45309" />
      {/* Scammer silhouette + phone shield */}
      <circle cx="176" cy="58" r="21" fill="#0F172A" />
      <path
        d="M140 124C140 100 156 84 176 84C196 84 212 100 212 124"
        fill="#1E293B"
      />
      {/* Glowing TrustVoice phone shield */}
      <rect x="130" y="76" width="44" height="72" rx="9" fill="#FFFFFF" stroke="#0F766E" strokeWidth="3" />
      <rect x="137" y="85" width="30" height="44" rx="4" fill="#CCFBF1" />
      <path
        d="M152 94L141 99V108C141 115.5 145.8 122 152 124C158.2 122 163 115.5 163 108V99L152 94Z"
        fill="#0D9488"
      />
      <path
        d="M147.5 108.5L150.5 111.5L157 105"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
