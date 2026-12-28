/** A small vector drawing of the application’s printed form. */
export function PaperArt() {
  return (
    <svg
      viewBox="0 0 360 245"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="paper-art"
    >
      <defs>
        <filter id="shadow" x="-60%" width="220%" y="-40%" height="220%">
          <feDropShadow dx="3" dy="10" stdDeviation="9" floodOpacity=".23" floodColor="#082f2b" />
        </filter>
        <pattern id="grid" width="21" height="21" patternUnits="userSpaceOnUse">
          <path d="M0 21V0H21" stroke="#fff" opacity=".17" strokeWidth="1.1" />
        </pattern>
        <linearGradient id="pencil" x1="0" x2="1" y1=".1" y2=".1" gradientUnits="objectBoundingBox">
          <stop stopColor="#f1bb47" />
          <stop offset=".34" stopColor="#ffe59e" />
          <stop offset=".36" stopColor="#ffce65" />
          <stop offset=".77" stopColor="#ffce65" />
          <stop offset=".78" stopColor="#dfa239" />
        </linearGradient>
      </defs>
      <g transform="rotate(-13 200 110)">
        <rect x="22" y="-35" width="350" height="350" fill="url(#grid)" />
        <path d="M67 52h28M81 38v28M283 170h40M303 150v40" stroke="#E8FAF3" strokeWidth="1.6" opacity=".65" />
        <circle cx="81" cy="52" r="11" stroke="#E8FAF3" opacity=".65" />
        <path d="M300 75L336 26L345 87Z" stroke="#E8FAF3" opacity=".65" strokeWidth="1.5" />
      </g>
      <g filter="url(#shadow)">
        <g transform="rotate(-8 195 140)">
          <rect x="91" y="46" width="174" height="227" rx="7" fill="#acd5ca" />
          <rect x="88" y="40" width="174" height="227" rx="7" fill="#d2e8de" />
        </g>
        <g transform="rotate(10 196 148)">
          <rect x="113" y="24" width="171" height="246" rx="7" fill="#fffdf8" />
          <g fill="#224847">
            <rect x="126" y="37" width="6" height="6" />
            <rect x="265" y="37" width="6" height="6" />
          </g>
          <rect x="157" y="47" width="83" height="6" rx="3" fill="#284c4e" />
          <rect x="170" y="59" width="57" height="3" rx="1.5" fill="#92a8ae" />
          <path d="M129 75h139M129 95h139" stroke="#9eacad" />
          <path d="M131 85h48m10 0h19" stroke="#acbec0" strokeWidth="3" strokeLinecap="round" />
          {Array.from({ length: 10 }, (_, i) => (
            <g key={i}>
              <rect x="132" y={109 + i * 14} width="6" height="3" rx="1.5" fill="#93a8a9" />
              {[0, 1, 2, 3, 4].map((j) => (
                <circle
                  key={j}
                  cx={153 + j * 19}
                  cy={110 + i * 14}
                  r="3.3"
                  stroke="#688884"
                  strokeWidth=".95"
                  fill={j === [2, 4, 0, 1, 3, 4, 3, 1, 0, 4][i] ? '#234745' : 'none'}
                />
              ))}
              <path
                d={'M245 ' + (110 + i * 14) + 'l3.5 3.5 7-8'}
                stroke="#1b9a79"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          ))}
        </g>
        <g transform="rotate(34 270 167)">
          <rect x="259" y="67" width="18" height="147" rx="3" fill="url(#pencil)" />
          <path d="M259 212L268 237L277 212Z" fill="#f3d9b8" />
          <path d="M264.2 227L268 237L271.8 227Z" fill="#24434b" />
          <rect x="259" y="61" width="18" height="16" rx="5" fill="#df8366" />
          <rect x="258" y="73" width="20" height="12" rx="1" fill="#e1e8e4" />
          <path d="M259 76h18m-18 6h18" stroke="#A3B4BB" />
        </g>
      </g>
    </svg>
  )
}
