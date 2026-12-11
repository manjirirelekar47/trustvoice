export function FamilyPhoneIllustration({ className = 'h-40 w-52' }: { className?: string }) {
  return (
    <svg viewBox="0 0 260 190" fill="none" className={className} aria-hidden="true">
      {/* Soft warm light-teal aura */}
      <circle cx="132" cy="96" r="76" fill="#DFF7F4" />
      <path d="M40 166C68 142 195 142 224 166" stroke="#00A99D" strokeOpacity="0.25" strokeWidth="14" strokeLinecap="round" />

      {/* Grandfather figure (left) */}
      <circle cx="88" cy="70" r="24" fill="#F6D5B0" />
      <path d="M64 68C64 52 76 42 90 42C102 42 112 51 112 64C102 58 76 58 64 68Z" fill="#E5E7EB" />
      <circle cx="80" cy="72" r="6.5" stroke="#0C2D57" strokeWidth="2" fill="#FFFDF8" />
      <circle cx="97" cy="72" r="6.5" stroke="#0C2D57" strokeWidth="2" fill="#FFFDF8" />
      <path d="M86.5 72H90.5" stroke="#0C2D57" strokeWidth="2" />
      <path d="M82 85C85 88 92 88 95 85" stroke="#9A5B32" strokeWidth="2" strokeLinecap="round" />
      <path d="M52 162C52 126 66 106 88 106C110 106 124 126 124 162H52Z" fill="#F3E2C7" stroke="#E5C8A0" strokeWidth="1.5" />

      {/* Grandmother / Daughter figure (right) */}
      <circle cx="168" cy="76" r="22" fill="#EAB88C" />
      <path d="M146 76C146 58 156 48 168 48C181 48 190 58 190 76C182 64 156 64 146 76Z" fill="#1F2937" />
      <circle cx="168" cy="67" r="2.2" fill="#D97706" />
      <path d="M161 87C164 90 172 90 175 87" stroke="#7C3F1E" strokeWidth="2" strokeLinecap="round" />
      <path d="M136 162C136 128 148 108 168 108C188 108 202 128 202 162H136Z" fill="#00A99D" />
      <path d="M150 114L176 162H194L168 110L150 114Z" fill="#0C2D57" fillOpacity="0.22" />

      {/* Phone held safely between them */}
      <rect x="114" y="96" width="32" height="52" rx="6" fill="#0C2D57" />
      <rect x="118" y="102" width="24" height="38" rx="3" fill="#DFF7F4" />
      <path
        d="M130 110L123 113.5V120C123 125 126 129.5 130 131C134 129.5 137 125 137 120V113.5L130 110Z"
        fill="#00A99D"
      />
      <path d="M127 120.5L129 122.5L133.5 118" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />

      {/* Sparkles */}
      <path d="M196 44L204 37M204 52L214 48" stroke="#00A99D" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function PhoneWaveIcon({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M6.6 3.5h2.8a1 1 0 01.98.8l.55 2.75a1 1 0 01-.28.92l-1.5 1.5a13.5 13.5 0 005.28 5.28l1.5-1.5a1 1 0 01.92-.28l2.75.55a1 1 0 01.8.98v2.8a1.5 1.5 0 01-1.64 1.5A16.5 16.5 0 013.5 5.14 1.5 1.5 0 015 3.5h1.6z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M15 4.5a4.5 4.5 0 014.5 4.5M15 8a1.5 1.5 0 011.5 1.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

export function TapHandIcon({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 11V5.5a1.5 1.5 0 00-3 0V14l-1.8-1.6a1.4 1.4 0 00-2 1.9l3.6 4.7A3 3 0 0011.2 20h4.3a3.5 3.5 0 003.5-3.5v-4.2a1.5 1.5 0 00-3 0v.7M12 11a1.5 1.5 0 013 0v2M15 11.5a1.5 1.5 0 013 0v1.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
