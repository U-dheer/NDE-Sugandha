import { useState, useEffect, useMemo } from 'react';

/* ─── hooks ─── */
function useHour() {
  const [h, setH] = useState(() => new Date().getHours());
  useEffect(() => {
    const id = setInterval(() => setH(new Date().getHours()), 60_000);
    return () => clearInterval(id);
  }, []);
  return h;
}

function useIsLight() {
  const [v, setV] = useState(() => document.documentElement.getAttribute('data-theme') === 'light');
  useEffect(() => {
    const obs = new MutationObserver(() =>
      setV(document.documentElement.getAttribute('data-theme') === 'light')
    );
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);
  return v;
}

/* ─── time period ─── */
function getPeriod(h) {
  if (h >= 5  && h < 9)  return 'dawn';
  if (h >= 9  && h < 12) return 'morning';
  if (h >= 12 && h < 15) return 'noon';
  if (h >= 15 && h < 18) return 'afternoon';
  if (h >= 18 && h < 21) return 'evening';
  return 'night';
}

/* ─── sky palette per period + theme ─── */
function getSky(period, isLight) {
  const p = {
    dawn: {
      gradD: ['#1a0800 0%', '#7c2e00 40%', '#d45800 75%', '#f08030 100%'],
      gradL: ['#ffe0b2 0%', '#ffcc80 45%', '#ffb74d 80%', '#ffa726 100%'],
      bgD: 'linear-gradient(155deg,#1a0800 0%,#7c2e00 55%,#d45800 100%)',
      bgL: 'linear-gradient(155deg,#fff3e0 0%,#ffe0b2 55%,#ffcc80 100%)',
      bdrD: 'rgba(255,140,0,0.3)', bdrL: 'rgba(200,100,0,0.25)',
      celestial: 'sun', cx: 65, cy: 80, cr: 20, cColor: '#ffb700',
      glowOp: 0.18, glowR: 55,
      textD: '#fff0d0', subD: 'rgba(255,210,130,0.75)',
      textL: '#3d1500', subL: 'rgba(80,30,0,0.88)',
      eyeD: 'rgba(255,200,100,0.55)', eyeL: 'rgba(110,45,0,0.78)',
      cloud: true, cloudOp: 0.65, cloudFill: '#ffffff',
      stars: false, starOp: 0,
      bldD: ['#cc5500','#aa4400'], bldL: ['#aa4000','#883200'],
    },
    morning: {
      gradD: ['#2d1400 0%', '#a04000 45%', '#d06000 75%', '#e88030 100%'],
      gradL: ['#fff8e1 0%', '#ffe0b2 50%', '#ffcc80 100%'],
      bgD: 'linear-gradient(155deg,#2d1400 0%,#a04000 55%,#d06000 100%)',
      bgL: 'linear-gradient(155deg,#fff8e1 0%,#ffe0b2 60%,#ffb74d 100%)',
      bdrD: 'rgba(255,148,0,0.28)', bdrL: 'rgba(180,90,0,0.22)',
      celestial: 'sun', cx: 90, cy: 65, cr: 23, cColor: '#ffa726',
      glowOp: 0.2, glowR: 60,
      textD: '#fff0d0', subD: 'rgba(255,215,130,0.75)',
      textL: '#3d1500', subL: 'rgba(80,30,0,0.88)',
      eyeD: 'rgba(255,190,80,0.55)', eyeL: 'rgba(110,45,0,0.78)',
      cloud: true, cloudOp: 0.72, cloudFill: '#ffffff',
      stars: false, starOp: 0,
      bldD: ['#cc5500','#aa4400'], bldL: ['#aa4000','#883200'],
    },
    noon: {
      gradD: ['#0a3060 0%', '#1460a8 45%', '#1a78cc 80%', '#2090e0 100%'],
      gradL: ['#b3e5fc 0%', '#81d4fa 45%', '#4fc3f7 80%', '#29b6f6 100%'],
      bgD: 'linear-gradient(155deg,#061e40 0%,#104880 55%,#1868b0 100%)',
      bgL: 'linear-gradient(155deg,#e1f5fe 0%,#b3e5fc 55%,#81d4fa 100%)',
      bdrD: 'rgba(0,160,255,0.28)', bdrL: 'rgba(0,130,220,0.22)',
      celestial: 'sun-bright', cx: 300, cy: 14, cr: 32, cColor: '#fffde7',
      glowOp: 0.35, glowR: 90,
      textD: '#d8f0ff', subD: 'rgba(180,230,255,0.75)',
      textL: '#002048', subL: 'rgba(0,48,96,0.88)',
      eyeD: 'rgba(100,200,255,0.55)', eyeL: 'rgba(0,72,130,0.78)',
      cloud: true, cloudOp: 0.95, cloudFill: '#ffffff',
      stars: false, starOp: 0,
      bldD: ['#cc5500','#aa4400'], bldL: ['#884000','#663000'],
    },
    afternoon: {
      gradD: ['#2a1200 0%', '#8c3a00 45%', '#c06000 78%', '#e09000 100%'],
      gradL: ['#fff9c4 0%', '#ffe082 45%', '#ffd54f 80%', '#ffca28 100%'],
      bgD: 'linear-gradient(155deg,#1e0c00 0%,#7a3000 55%,#b05800 100%)',
      bgL: 'linear-gradient(155deg,#fffde7 0%,#fff9c4 55%,#ffe082 100%)',
      bdrD: 'rgba(255,148,0,0.25)', bdrL: 'rgba(180,120,0,0.22)',
      celestial: 'sun', cx: 370, cy: 48, cr: 27, cColor: '#ffaa00',
      glowOp: 0.22, glowR: 68,
      textD: '#fff0d0', subD: 'rgba(255,215,120,0.75)',
      textL: '#3a1500', subL: 'rgba(80,30,0,0.88)',
      eyeD: 'rgba(255,190,70,0.55)', eyeL: 'rgba(110,45,0,0.78)',
      cloud: true, cloudOp: 0.62, cloudFill: '#fffaee',
      stars: false, starOp: 0,
      bldD: ['#cc5500','#aa4400'], bldL: ['#995500','#773300'],
    },
    evening: {
      gradD: ['#0e0000 0%', '#7a0a00 30%', '#cc2800 58%', '#ee5000 80%', '#ff7a20 100%'],
      gradL: ['#bf360c 0%', '#e64a19 35%', '#ff5722 65%', '#ff7043 100%'],
      bgD: 'linear-gradient(155deg,#0e0000 0%,#8b1200 45%,#cc3800 100%)',
      bgL: 'linear-gradient(155deg,#ff8a65 0%,#ff5722 50%,#e64a19 100%)',
      bdrD: 'rgba(255,80,0,0.32)', bdrL: 'rgba(200,50,0,0.28)',
      celestial: 'sun-low', cx: 425, cy: 132, cr: 42, cColor: '#ff3d00',
      glowOp: 0.32, glowR: 100,
      textD: '#ffd0b8', subD: 'rgba(255,200,150,0.7)',
      textL: '#fff3ee', subL: 'rgba(255,240,230,0.85)',
      eyeD: 'rgba(255,160,100,0.55)', eyeL: 'rgba(255,230,210,0.65)',
      cloud: true, cloudOp: 0.48, cloudFill: '#ffaa77',
      stars: false, starOp: 0,
      bldD: ['#4a2000','#3a1800'], bldL: ['#1a0800','#120500'],
    },
    night: {
      gradD: ['#04031e 0%', '#08062e 50%', '#03021a 100%'],
      gradL: ['#0d0a2e 0%', '#141040 55%', '#080620 100%'],
      bgD: 'linear-gradient(155deg,#04031e 0%,#090730 100%)',
      bgL: 'linear-gradient(155deg,#0d0a2e 0%,#151240 100%)',
      bdrD: 'rgba(100,80,200,0.22)', bdrL: 'rgba(120,100,220,0.25)',
      celestial: 'moon', cx: 390, cy: 48, cr: 28, cColor: '#e8e0ff',
      glowOp: 0, glowR: 0,
      textD: '#d8c8ff', subD: 'rgba(200,180,255,0.65)',
      textL: '#c8b8f8', subL: 'rgba(180,160,240,0.7)',
      eyeD: 'rgba(160,140,255,0.5)', eyeL: 'rgba(140,120,240,0.5)',
      cloud: false, cloudOp: 0.1, cloudFill: '#3a3460',
      stars: true, starOp: 1,
      bldD: ['#9a6a00','#7a5200'], bldL: ['#8a5800','#6a4200'],
    },
  };
  const c = p[period];
  return {
    ...c,
    grad: isLight ? c.gradL : c.gradD,
    bg: isLight ? c.bgL : c.bgD,
    bdr: isLight ? c.bdrL : c.bdrD,
    bld: isLight ? c.bldL : c.bldD,
    textColor: isLight && period !== 'night' && period !== 'evening' ? c.textL : c.textD,
    subColor:  isLight && period !== 'night' && period !== 'evening' ? c.subL  : c.subD,
    eyeColor:  isLight && period !== 'night' && period !== 'evening' ? c.eyeL  : c.eyeD,
  };
}

/* ─── stars (night only) ─── */
const STARS = [
  { x:  28, y: 18, cls: 'sky-star-a', r: 1.6 },
  { x:  72, y: 12, cls: 'sky-star-b', r: 1.2 },
  { x: 110, y: 24, cls: 'sky-star-c', r: 1.8 },
  { x: 155, y:  8, cls: 'sky-star-a', r: 1.4 },
  { x: 195, y: 20, cls: 'sky-star-d', r: 1.6 },
  { x: 230, y:  6, cls: 'sky-star-b', r: 1.2 },
  { x: 264, y: 28, cls: 'sky-star-c', r: 1.4 },
  { x: 302, y: 14, cls: 'sky-star-a', r: 1.8 },
  { x: 344, y: 22, cls: 'sky-star-b', r: 1.2 },
  { x:  46, y: 40, cls: 'sky-star-d', r: 1.4 },
  { x:  88, y: 54, cls: 'sky-star-c', r: 1.6 },
  { x: 132, y: 46, cls: 'sky-star-a', r: 1.2 },
  { x: 175, y: 58, cls: 'sky-star-b', r: 1.8 },
  { x: 218, y: 42, cls: 'sky-star-d', r: 1.4 },
  { x: 258, y: 50, cls: 'sky-star-c', r: 1.6 },
  { x: 295, y: 35, cls: 'sky-star-a', r: 1.2 },
  { x: 330, y: 55, cls: 'sky-star-b', r: 1.5 },
  { x:  20, y: 68, cls: 'sky-star-d', r: 1.2 },
  { x:  65, y: 72, cls: 'sky-star-a', r: 1.6 },
  { x: 145, y: 70, cls: 'sky-star-c', r: 1.4 },
  { x: 240, y: 68, cls: 'sky-star-b', r: 1.6 },
  { x: 358, y: 18, cls: 'sky-star-a', r: 1.4 },
  { x: 380, y: 42, cls: 'sky-star-d', r: 1.2 },
  { x: 460, y: 15, cls: 'sky-star-c', r: 1.6 },
  { x: 444, y: 52, cls: 'sky-star-b', r: 1.4 },
];

/* ─── single cloud group ─── */
function CloudGroup({ x, y, scale, opacity, fill, driftClass }) {
  return (
    <g className={driftClass} style={{ willChange: 'transform' }}>
      <g transform={`translate(${x},${y}) scale(${scale})`} opacity={opacity}>
        <ellipse cx="0"   cy="0"   rx="38" ry="18" fill={fill} />
        <ellipse cx="-22" cy="10"  rx="28" ry="14" fill={fill} />
        <ellipse cx=" 22" cy=" 8"  rx="28" ry="14" fill={fill} />
        <ellipse cx="  0" cy="12"  rx="34" ry="11" fill={fill} />
        {/* Dark underside */}
        <ellipse cx="0" cy="16" rx="30" ry="6" fill="rgba(0,0,0,0.06)" />
      </g>
    </g>
  );
}

/* ─── main sky SVG ─── */
function SkySVG({ sky, period }) {
  const { grad, cx, cy, cr, cColor, glowOp, glowR, celestial,
          cloud, cloudOp, cloudFill, stars, bld } = sky;

  // Unique gradient IDs (period to avoid conflicts if multiple renders)
  const gid = period;

  return (
    <svg
      viewBox="0 0 480 180"
      preserveAspectRatio="xMidYMid slice"
      xmlns="http://www.w3.org/2000/svg"
      style={{ width: '100%', height: '100%', display: 'block', position: 'absolute', inset: 0 }}
      aria-hidden
    >
      <defs>
        {/* Sky gradient */}
        <linearGradient id={`skyG-${gid}`} x1="0" y1="0" x2="0" y2="1">
          {grad.map((stop, i) => {
            const [clr, pos] = stop.split(' ');
            return <stop key={i} offset={pos} stopColor={clr} />;
          })}
        </linearGradient>

        {/* Sun glow radial */}
        <radialGradient id={`sunG-${gid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%"   stopColor={cColor} stopOpacity="1" />
          <stop offset="40%"  stopColor={cColor} stopOpacity="0.7" />
          <stop offset="100%" stopColor={cColor} stopOpacity="0" />
        </radialGradient>

        {/* Building gradients */}
        <linearGradient id={`bG1-${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%"   stopColor={bld[0]} stopOpacity="0.92" />
          <stop offset="100%" stopColor={bld[1]} stopOpacity="0.96" />
        </linearGradient>
        <linearGradient id={`bG2-${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%"   stopColor={bld[1]} stopOpacity="0.82" />
          <stop offset="100%" stopColor={bld[0]} stopOpacity="0.88" />
        </linearGradient>
      </defs>

      {/* Sky background */}
      <rect width="480" height="180" fill={`url(#skyG-${gid})`} />

      {/* ── Stars (night) ── */}
      {stars && STARS.map((s, i) => (
        <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="white" opacity="0.9"
          className={s.cls} />
      ))}

      {/* ── Moon ── */}
      {celestial === 'moon' && (
        <g>
          {/* Outer halo */}
          <circle cx={cx} cy={cy} r={cr + 18} fill={cColor} opacity="0.06" className="sky-moon-halo" />
          <circle cx={cx} cy={cy} r={cr + 10} fill={cColor} opacity="0.1" className="sky-moon-halo" />
          {/* Moon disc */}
          <circle cx={cx} cy={cy} r={cr} fill={cColor} />
          {/* Crescent shadow */}
          <circle cx={cx + 10} cy={cy - 6} r={cr - 4} fill={period === 'night'
            ? (sky.gradD ? sky.gradD[2]?.split(' ')[0] : '#06041e') : '#0a0830'} opacity="0.82" />
          {/* Subtle crater marks */}
          <circle cx={cx - 6} cy={cy + 4} r="3"  fill="rgba(0,0,0,0.07)" />
          <circle cx={cx + 2} cy={cy + 9} r="2"  fill="rgba(0,0,0,0.05)" />
          <circle cx={cx - 10} cy={cy - 2} r="1.5" fill="rgba(0,0,0,0.05)" />
        </g>
      )}

      {/* ── Normal sun ── */}
      {(celestial === 'sun' || celestial === 'sun-low') && (
        <g>
          {/* Outer glow pulses */}
          <circle cx={cx} cy={cy} r={glowR}      fill={`url(#sunG-${gid})`} opacity={glowOp * 0.5} className="sky-sun-outer" />
          <circle cx={cx} cy={cy} r={glowR * 0.6} fill={`url(#sunG-${gid})`} opacity={glowOp * 0.8} className="sky-sun-outer" />
          {/* Sun disc */}
          <circle cx={cx} cy={cy} r={cr} fill={cColor} />
          {/* Shine */}
          <circle cx={cx - cr * 0.3} cy={cy - cr * 0.3} r={cr * 0.35}
            fill="rgba(255,255,255,0.22)" />
        </g>
      )}

      {/* ── Bright noon sun with rotating rays ── */}
      {celestial === 'sun-bright' && (
        <g>
          {/* Outermost glow */}
          <circle cx={cx} cy={cy} r={glowR}      fill={`url(#sunG-${gid})`} opacity={glowOp * 0.4} className="sky-sun-outer" />
          <circle cx={cx} cy={cy} r={glowR * 0.7} fill={`url(#sunG-${gid})`} opacity={glowOp * 0.7} className="sky-sun-outer" />
          {/* Rotating rays */}
          <g className="sky-sun-rays" style={{ transformOrigin: `${cx}px ${cy}px` }}>
            {[0,30,60,90,120,150,180,210,240,270,300,330].map((a) => {
              const rad = (a * Math.PI) / 180;
              const x1 = cx + (cr + 8)  * Math.cos(rad);
              const y1 = cy + (cr + 8)  * Math.sin(rad);
              const x2 = cx + (cr + 22) * Math.cos(rad);
              const y2 = cy + (cr + 22) * Math.sin(rad);
              return <line key={a} x1={x1} y1={y1} x2={x2} y2={y2}
                stroke={cColor} strokeWidth={a % 60 === 0 ? 2.5 : 1.5} strokeLinecap="round"
                opacity={a % 60 === 0 ? 0.9 : 0.5} />;
            })}
          </g>
          {/* Sun disc */}
          <circle cx={cx} cy={cy} r={cr} fill={cColor} />
          <circle cx={cx - cr * 0.28} cy={cy - cr * 0.28} r={cr * 0.38}
            fill="rgba(255,255,255,0.35)" />
        </g>
      )}

      {/* ── Clouds ── */}
      {cloud && (
        <>
          <CloudGroup x={-420} y={28}  scale={1.0} opacity={cloudOp}        fill={cloudFill} driftClass="sky-cloud-1" />
          <CloudGroup x={-250} y={55}  scale={0.72} opacity={cloudOp * 0.8} fill={cloudFill} driftClass="sky-cloud-2" />
          <CloudGroup x={-340} y={18}  scale={0.85} opacity={cloudOp * 0.9} fill={cloudFill} driftClass="sky-cloud-3" />
        </>
      )}

      {/* ── Buildings ── */}
      {/* Ground */}
      <rect x="0" y="155" width="480" height="25" fill={`url(#bG1-${gid})`} opacity="0.7" />

      {/* Cluster 1 */}
      <rect x="10"  y="118" width="22" height="42" rx="1" fill={`url(#bG2-${gid})`} />
      <rect x="14"  y="126" width="4"  height="5"  rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="22"  y="126" width="4"  height="5"  rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="14"  y="135" width="4"  height="5"  rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="34"  y="102" width="16" height="58" rx="1" fill={`url(#bG1-${gid})`} />
      <rect x="37"  y="110" width="4"  height="4"  rx="0.5" fill="rgba(255,220,120,0.2)" />
      <rect x="44"  y="110" width="3"  height="4"  rx="0.5" fill="rgba(255,220,120,0.2)" />
      <rect x="37"  y="118" width="4"  height="4"  rx="0.5" fill="rgba(255,220,120,0.2)" />
      <rect x="37"  y="126" width="4"  height="4"  rx="0.5" fill="rgba(255,220,120,0.2)" />
      <rect x="41"  y="96"  width="2"  height="7"  fill={`url(#bG2-${gid})`} opacity="0.7" />
      <rect x="52"  y="120" width="20" height="40" rx="1" fill={`url(#bG2-${gid})`} />

      {/* Cluster 2 – tall */}
      <rect x="76"  y="78"  width="28" height="82" rx="1" fill={`url(#bG1-${gid})`} />
      <rect x="80"  y="86"  width="5"  height="5"  rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="89"  y="86"  width="5"  height="5"  rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="80"  y="96"  width="5"  height="5"  rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="89"  y="96"  width="5"  height="5"  rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="80"  y="106" width="5"  height="5"  rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="89"  y="106" width="5"  height="5"  rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="80"  y="116" width="5"  height="5"  rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="80"  y="126" width="5"  height="5"  rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="89"  y="126" width="5"  height="5"  rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="86"  y="70"  width="3"  height="10" fill={`url(#bG2-${gid})`} opacity="0.7" />
      <rect x="106" y="94"  width="24" height="66" rx="1" fill={`url(#bG2-${gid})`} />
      <rect x="110" y="102" width="5"  height="5"  rx="0.5" fill="rgba(255,220,120,0.2)" />
      <rect x="118" y="102" width="5"  height="5"  rx="0.5" fill="rgba(255,220,120,0.2)" />
      <rect x="110" y="112" width="5"  height="5"  rx="0.5" fill="rgba(255,220,120,0.2)" />
      <rect x="118" y="112" width="5"  height="5"  rx="0.5" fill="rgba(255,220,120,0.2)" />
      <rect x="132" y="112" width="18" height="48" rx="1" fill={`url(#bG1-${gid})`} />

      {/* Cluster 3 – tallest */}
      <rect x="154" y="55"  width="32" height="105" rx="1" fill={`url(#bG1-${gid})`} />
      <rect x="162" y="55"  width="8"  height="7"   rx="0" fill={`url(#bG2-${gid})`} />
      <rect x="158" y="63"  width="5"  height="5"   rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="167" y="63"  width="5"  height="5"   rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="175" y="63"  width="5"  height="5"   rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="158" y="73"  width="5"  height="5"   rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="167" y="73"  width="5"  height="5"   rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="175" y="73"  width="5"  height="5"   rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="158" y="83"  width="5"  height="5"   rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="167" y="83"  width="5"  height="5"   rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="175" y="83"  width="5"  height="5"   rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="158" y="93"  width="5"  height="5"   rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="175" y="93"  width="5"  height="5"   rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="158" y="103" width="5"  height="5"   rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="167" y="103" width="5"  height="5"   rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="175" y="103" width="5"  height="5"   rx="0.5" fill="rgba(255,220,120,0.22)" />
      <rect x="167" y="47"  width="2"  height="10"  fill={`url(#bG2-${gid})`} opacity="0.7" />

      {/* Cluster 4 */}
      <rect x="188" y="88"  width="22" height="72" rx="1" fill={`url(#bG2-${gid})`} />
      <rect x="191" y="96"  width="5"  height="4"  rx="0.5" fill="rgba(255,220,120,0.2)" />
      <rect x="200" y="96"  width="5"  height="4"  rx="0.5" fill="rgba(255,220,120,0.2)" />
      <rect x="191" y="106" width="5"  height="4"  rx="0.5" fill="rgba(255,220,120,0.2)" />
      <rect x="191" y="116" width="5"  height="4"  rx="0.5" fill="rgba(255,220,120,0.2)" />
      <rect x="214" y="107" width="16" height="53" rx="1" fill={`url(#bG1-${gid})`} />
      <rect x="232" y="96"  width="20" height="64" rx="1" fill={`url(#bG2-${gid})`} />
      <rect x="235" y="104" width="4"  height="4"  rx="0.5" fill="rgba(255,220,120,0.2)" />
      <rect x="243" y="104" width="4"  height="4"  rx="0.5" fill="rgba(255,220,120,0.2)" />
      <rect x="235" y="114" width="4"  height="4"  rx="0.5" fill="rgba(255,220,120,0.2)" />
      <rect x="239" y="88"  width="2"  height="9"  fill={`url(#bG1-${gid})`} opacity="0.7" />
      <rect x="254" y="114" width="14" height="46" rx="1" fill={`url(#bG1-${gid})`} />

      {/* Right cluster */}
      <rect x="274" y="104" width="18" height="56" rx="1" fill={`url(#bG2-${gid})`} />
      <rect x="294" y="117" width="22" height="43" rx="1" fill={`url(#bG1-${gid})`} />
      <rect x="320" y="125" width="16" height="35" rx="1" fill={`url(#bG2-${gid})`} />
      <rect x="340" y="129" width="12" height="31" rx="1" fill={`url(#bG1-${gid})`} />
      <rect x="356" y="122" width="18" height="38" rx="1" fill={`url(#bG2-${gid})`} />
      <rect x="376" y="130" width="14" height="30" rx="1" fill={`url(#bG1-${gid})`} />
      <rect x="392" y="126" width="16" height="34" rx="1" fill={`url(#bG2-${gid})`} />
      <rect x="410" y="120" width="20" height="40" rx="1" fill={`url(#bG1-${gid})`} />
      <rect x="432" y="128" width="14" height="32" rx="1" fill={`url(#bG2-${gid})`} />
      <rect x="448" y="116" width="18" height="44" rx="1" fill={`url(#bG1-${gid})`} />
      <rect x="466" y="124" width="14" height="36" rx="1" fill={`url(#bG2-${gid})`} />
    </svg>
  );
}

/* ─── stat card ─── */
function StatCard({ label, value, icon, color, isLight, period }) {
  const nightOrEve = period === 'night' || period === 'evening';
  const cardBg = isLight && !nightOrEve
    ? 'rgba(255,255,255,0.55)'
    : 'rgba(0,0,0,0.28)';
  const cardBdr = isLight && !nightOrEve
    ? `rgba(0,0,0,0.1)`
    : `${color}25`;
  const valColor = isLight && !nightOrEve ? color.replace(')', ',0.95)').replace('rgb', 'rgba') : color;

  return (
    <div className="dashboard-hero-stat" style={{
      flex: 1, minWidth: 0,
      background: cardBg,
      backdropFilter: 'blur(8px)',
      borderRadius: 10,
      padding: '12px 14px',
      border: `1px solid ${cardBdr}`,
      display: 'flex', alignItems: 'center', gap: 10,
    }}>
      <div style={{
        width: 34, height: 34, borderRadius: 8, flexShrink: 0,
        background: `${color}20`,
        border: `1px solid ${color}40`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color,
      }}>
        {icon}
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{
          fontFamily: 'Orbitron, monospace',
          fontSize: 8, fontWeight: 600, letterSpacing: '1px',
          textTransform: 'uppercase',
          color: isLight && !nightOrEve ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.4)',
          marginBottom: 3,
        }}>{label}</div>
        <div style={{
          fontFamily: 'Orbitron, monospace',
          fontSize: 17, fontWeight: 800, lineHeight: 1,
          color,
        }}>{value ?? '—'}</div>
      </div>
    </div>
  );
}

/* ─── ICONS ─── */
const IconOutlet = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>
    <polyline points="9 22 9 12 15 12 15 22"/>
  </svg>
);
const IconSupplier = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/>
  </svg>
);
const IconOverdue = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <circle cx="12" cy="12" r="10"/>
    <line x1="12" y1="8" x2="12" y2="12"/>
    <line x1="12" y1="16" x2="12.01" y2="16"/>
  </svg>
);
const IconStock = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
    <line x1="12" y1="9" x2="12" y2="13"/>
    <line x1="12" y1="17" x2="12.01" y2="17"/>
  </svg>
);

/* ─── period label ─── */
const PERIOD_LABEL = {
  dawn:      'Dawn',
  morning:   'Morning',
  noon:      'Midday',
  afternoon: 'Afternoon',
  evening:   'Evening',
  night:     'Night',
};

/* ═══════════════════════════════════════════════════════════════
   MAIN COMPONENT
═══════════════════════════════════════════════════════════════ */
export default function DashboardHero({ user, today, stats }) {
  const firstName = user?.fullName?.split(' ')[0] || user?.username || 'Admin';
  const hour      = useHour();
  const isLight   = useIsLight();
  const period    = useMemo(() => getPeriod(hour), [hour]);
  const sky       = useMemo(() => getSky(period, isLight), [period, isLight]);
  const lightDay  = isLight && period !== 'night' && period !== 'evening';
  const textScrim = lightDay
    ? 'linear-gradient(90deg, rgba(255,255,255,0.94) 0%, rgba(255,255,255,0.72) 48%, transparent 76%)'
    : 'linear-gradient(90deg, rgba(0,0,0,0.58) 0%, rgba(0,0,0,0.34) 40%, transparent 70%)';
  const headingShadow = lightDay ? 'none' : '0 1px 12px rgba(0,0,0,0.5)';
  const bodyShadow    = lightDay ? 'none' : '0 1px 8px rgba(0,0,0,0.4)';

  return (
    <section style={{
      borderRadius: 16,
      overflow: 'hidden',
      border: `1px solid ${sky.bdr}`,
      background: sky.bg,
      position: 'relative',
    }}>

      {/* ── Sky + greeting ── */}
      <div className="dashboard-hero-sky-row" style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'stretch',
        minHeight: 162,
      }}>
        {/* Sky SVG (fills entire row) */}
        <SkySVG sky={sky} period={period} />

        {/* Left fade mask so text stays readable */}
        <div style={{
          position: 'absolute', inset: 0, zIndex: 1, pointerEvents: 'none',
          background: textScrim,
        }} />

        {/* Text content */}
        <div className="dashboard-hero-text" style={{
          position: 'relative', zIndex: 2,
          padding: '26px 30px 22px',
          maxWidth: 400,
          display: 'flex', flexDirection: 'column', justifyContent: 'center',
        }}>
          {/* Brand row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <div style={{
              background: lightDay ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.35)',
              border: `1px solid ${sky.bdr}`,
              borderRadius: 8,
              width: 34, height: 34,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontFamily: 'Orbitron, monospace',
              fontSize: 10, fontWeight: 900, color: sky.textColor,
              backdropFilter: 'blur(6px)',
            }}>
              <span>N</span>
              <span style={{ color: sky.eyeColor }}>D</span>
              <span>E</span>
            </div>
            <div style={{
              fontFamily: 'Orbitron, monospace',
              fontSize: 7.5, fontWeight: 600,
              color: sky.eyeColor,
              letterSpacing: '2px', textTransform: 'uppercase',
            }}>
              Niolla Distributed Engine · {PERIOD_LABEL[period]}
            </div>
          </div>

          <h2 style={{
            margin: '0 0 5px',
            fontFamily: 'Orbitron, monospace',
            fontSize: 23, fontWeight: 700, letterSpacing: 0.3,
            color: sky.textColor, lineHeight: 1.2,
            textShadow: headingShadow,
          }}>
            Hello, <span style={{ color: '#ff9400', textShadow: lightDay ? 'none' : '0 0 18px rgba(255,148,0,0.6)' }}>{firstName}!</span>
          </h2>
          <p style={{
            margin: '0 0 8px',
            fontSize: 13, color: sky.subColor,
            fontFamily: 'Space Grotesk, system-ui, sans-serif',
            textShadow: bodyShadow,
            fontWeight: 500,
          }}>
            Welcome back to NDE Dashboard
          </p>
          <p style={{
            margin: 0,
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 10, color: sky.eyeColor,
            letterSpacing: '0.4px',
            textShadow: bodyShadow,
          }}>
            {today}
          </p>
        </div>
      </div>

      {/* ── Bottom stat cards ── */}
      <div className="dashboard-hero-stats" style={{
        borderTop: `1px solid ${sky.bdr}`,
        background: isLight && period !== 'night' && period !== 'evening'
          ? 'rgba(255,255,255,0.25)'
          : 'rgba(0,0,0,0.28)',
        backdropFilter: 'blur(6px)',
      }}>
        <StatCard label="Active Outlets"   value={stats.activeCustomers}  color="#ff9400" icon={IconOutlet}   isLight={isLight} period={period} />
        <StatCard label="Active Suppliers" value={stats.suppliers}         color="#ffb700" icon={IconSupplier} isLight={isLight} period={period} />
        <StatCard label="Overdue Accounts" value={stats.overdueCustomers} color="#ff3864" icon={IconOverdue}  isLight={isLight} period={period} />
        <StatCard label="Low Stock Alerts" value={stats.lowStockAlerts}   color="#ff7c00" icon={IconStock}    isLight={isLight} period={period} />
      </div>
    </section>
  );
}
