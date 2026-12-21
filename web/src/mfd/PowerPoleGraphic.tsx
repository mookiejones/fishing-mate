import { visualPoleState } from "./format";

interface PowerPoleGraphicProps {
  angleDeg: number;
  state: string;
}

export default function PowerPoleGraphic({ angleDeg, state }: PowerPoleGraphicProps) {
  const visual = visualPoleState(state);
  const clamped = Math.max(0, Math.min(90, angleDeg));
  // 0° = stowed (up), 90° = deployed (down). Sweep from -90° to +90° in screen space.
  const deg = -90 + clamped * 2;
  const rad = (deg * Math.PI) / 180;
  const px = 78;
  const py = 62;
  const len = 46;
  const ex = px + Math.cos(rad) * len;
  const ey = py + Math.sin(rad) * len;
  const tone = visual === "stowed" ? "#3ec8d8" : "#d4a017";

  return (
    <div className={`pole-graphic pole-${visual}`}>
      <svg viewBox="0 0 156 124" width="156" height="124" role="img" aria-label={`Power-Pole ${visual} ${clamped.toFixed(0)} degrees`}>
        <rect x="10" y="96" width="136" height="18" fill="#151b21" stroke="#2a313a" />
        <text x="78" y="108" textAnchor="middle" fill="#7d8b99" fontSize="7" fontFamily="Inter, sans-serif">
          WATERLINE
        </text>
        <rect x="70" y="54" width="16" height="10" fill="#1c232b" stroke="#2a313a" />
        <circle cx={px} cy={py} r="4" fill={tone} />
        <line x1={px} y1={py} x2={ex} y2={ey} stroke={tone} strokeWidth="5" strokeLinecap="square" />
        <rect x={ex - 3} y={ey - 2} width="6" height="14" fill={tone} />
      </svg>
      <div className="pole-meta">
        <span className="label">POWER-POLE</span>
        <strong className="num">{visual.toUpperCase()}</strong>
        <span className="num">{clamped.toFixed(0)}°</span>
      </div>
    </div>
  );
}
