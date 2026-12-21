interface SogGaugeProps {
  sogMph: number;
  maxMph?: number;
}

export default function SogGauge({ sogMph, maxMph = 6 }: SogGaugeProps) {
  const clamped = Math.max(0, Math.min(maxMph, sogMph));
  const start = 150;
  const sweep = 240;
  const angle = start + (clamped / maxMph) * sweep;
  const polar = (deg: number, radius: number) => {
    const rad = (deg * Math.PI) / 180;
    return [110 + Math.cos(rad) * radius, 100 + Math.sin(rad) * radius] as const;
  };
  const arc = (from: number, to: number, radius: number) => {
    const [x1, y1] = polar(from, radius);
    const [x2, y2] = polar(to, radius);
    const large = to - from > 180 ? 1 : 0;
    return `M ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2}`;
  };
  const [nx, ny] = polar(angle, 58);

  return (
    <svg
      className="instrument sog"
      viewBox="0 0 220 168"
      width="220"
      height="168"
      role="img"
      aria-label={`Speed over ground ${sogMph.toFixed(1)} miles per hour`}
    >
      <path d={arc(start, start + sweep, 78)} fill="none" stroke="#2a313a" strokeWidth="8" />
      <path d={arc(start, Math.max(start + 0.2, angle), 78)} fill="none" stroke="#3ec8d8" strokeWidth="8" />
      {[0, 1, 2, 3, 4, 5, 6].map((mark) => {
        const deg = start + (mark / maxMph) * sweep;
        const [x1, y1] = polar(deg, 70);
        const [x2, y2] = polar(deg, 82);
        const [tx, ty] = polar(deg, 56);
        return (
          <g key={mark}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#8b9aaa" strokeWidth="1" />
            <text x={tx} y={ty + 3} textAnchor="middle" fill="#7d8b99" fontSize="9" fontFamily="JetBrains Mono, monospace">
              {mark}
            </text>
          </g>
        );
      })}
      <line x1="110" y1="100" x2={nx} y2={ny} stroke="#e8eef4" strokeWidth="1.5" />
      <circle cx="110" cy="100" r="3" fill="#3ec8d8" />
      <text x="110" y="138" textAnchor="middle" fill="#e8eef4" fontSize="22" fontFamily="JetBrains Mono, monospace">
        {sogMph.toFixed(1)}
      </text>
      <text x="110" y="156" textAnchor="middle" fill="#7d8b99" fontSize="9" letterSpacing="1.6" fontFamily="Inter, sans-serif">
        SOG MPH
      </text>
    </svg>
  );
}
