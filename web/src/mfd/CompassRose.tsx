interface CompassRoseProps {
  heading: number;
  cog: number;
  size?: number;
}

export default function CompassRose({ heading, cog, size = 220 }: CompassRoseProps) {
  const cx = 110;
  const cy = 110;
  const r = 92;
  const ticks = [];
  for (let deg = 0; deg < 360; deg += 10) {
    const major = deg % 30 === 0;
    const rad = ((deg - heading) * Math.PI) / 180;
    const inner = major ? r - 14 : r - 8;
    ticks.push(
      <line
        key={deg}
        x1={cx + Math.sin(rad) * inner}
        y1={cy - Math.cos(rad) * inner}
        x2={cx + Math.sin(rad) * r}
        y2={cy - Math.cos(rad) * r}
        stroke={major ? "#c5d0da" : "#5c6b78"}
        strokeWidth={major ? 1.4 : 1}
      />,
    );
    if (major) {
      const label = deg === 0 ? "N" : deg === 90 ? "E" : deg === 180 ? "S" : deg === 270 ? "W" : String(deg);
      const lr = r - 26;
      ticks.push(
        <text
          key={`l-${deg}`}
          x={cx + Math.sin(rad) * lr}
          y={cy - Math.cos(rad) * lr + 3}
          textAnchor="middle"
          fill={deg === 0 ? "#3ec8d8" : "#8b9aaa"}
          fontSize={deg % 90 === 0 ? 11 : 9}
          fontFamily="Inter, sans-serif"
          fontWeight={deg % 90 === 0 ? 600 : 500}
        >
          {label}
        </text>,
      );
    }
  }

  const cogRad = ((cog - heading) * Math.PI) / 180;
  const cogX = cx + Math.sin(cogRad) * (r - 4);
  const cogY = cy - Math.cos(cogRad) * (r - 4);

  return (
    <svg className="instrument compass" viewBox="0 0 220 220" width={size} height={size} role="img" aria-label={`Heading ${heading.toFixed(0)} degrees`}>
      <circle cx={cx} cy={cy} r={104} fill="#0c1014" stroke="#2a313a" strokeWidth="1" />
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#3a4550" strokeWidth="1" />
      {ticks}
      <polygon points={`${cx},${cy - r + 2} ${cx - 5},${cy - r + 14} ${cx + 5},${cy - r + 14}`} fill="#3ec8d8" />
      <polygon
        points={`${cogX},${cogY} ${cogX - 5},${cogY + 9} ${cogX + 5},${cogY + 9}`}
        fill="#d4a017"
        transform={`rotate(${cog - heading + 180} ${cogX} ${cogY})`}
      />
      <circle cx={cx} cy={cy} r="28" fill="#10151a" stroke="#2a313a" />
      <text x={cx} y={cy - 4} textAnchor="middle" className="instrument-value" fill="#e8eef4" fontSize="18" fontFamily="JetBrains Mono, monospace">
        {(((heading % 360) + 360) % 360).toFixed(0).padStart(3, "0")}
      </text>
      <text x={cx} y={cy + 12} textAnchor="middle" fill="#7d8b99" fontSize="8" letterSpacing="1.4" fontFamily="Inter, sans-serif">
        HDG
      </text>
    </svg>
  );
}
