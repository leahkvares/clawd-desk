import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';

export type Mood = 'idle' | 'working' | 'sleeping';

const ORANGE = '#d97757';
const ORANGE_SHADE = '#b5603f';
const EYE = '#1f1e1d';
const LID = '#5f5d57';
const LID_EDGE = '#7a7871';
const LID_MARK = '#8f8c84';
const BASE = '#46443f';
const DESK = '#3d3c38';
const DESK_EDGE = '#4e4d48';
const MUG = '#c3c0b6';

// sprite space is 18 wide; body rows 0-4, legs 5-6
const COLS = 18;
const ROWS = 7;

type Pose = {
  eyes: 'open' | 'blink' | 'closed';
  look: -1 | 0 | 1;
  // which pair of legs is lifted while walking
  step: 0 | 1 | 2;
  // typing: which arm is down on the keys
  arm: 'out' | 'left' | 'right';
  // rows the body sinks when sitting, which also hides the legs
  drop: number;
};

type Px = [x: number, y: number, w: number, h: number, color: string];

function body(pose: Pose): Px[] {
  const px: Px[] = [];
  const top = pose.drop;
  px.push([3, top, 12, 5, ORANGE]);
  // a darker belly row gives the block some volume
  px.push([3, top + 4, 12, 1, ORANGE_SHADE]);
  // arms
  if (pose.arm === 'out') {
    px.push([1, top + 3, 2, 1, ORANGE], [15, top + 3, 2, 1, ORANGE]);
  } else {
    px.push(pose.arm === 'left' ? [1, top + 4, 2, 1, ORANGE] : [1, top + 2, 2, 1, ORANGE]);
    px.push(pose.arm === 'right' ? [15, top + 4, 2, 1, ORANGE] : [15, top + 2, 2, 1, ORANGE]);
  }
  // eyes are holes in the block
  const ex = [5 + pose.look, 12 + pose.look];
  for (const x of ex) {
    if (pose.eyes === 'open') px.push([x, top + 1, 1, 2, EYE]);
    else if (pose.eyes === 'blink') px.push([x - 0.2, top + 2, 1.4, 0.5, EYE]);
    // shut eyes read as dashes
    else px.push([x - 0.3, top + 2.2, 1.6, 0.4, EYE]);
  }
  if (!pose.drop) {
    const legs: [number, boolean][] = [
      [4, pose.step === 1],
      [6, pose.step === 2],
      [11, pose.step === 1],
      [13, pose.step === 2],
    ];
    for (const [x, lifted] of legs) px.push([x, 5, 1, lifted ? 1 : 2, ORANGE]);
  }
  return px;
}

// laptop seen from behind the lid, clawd on the far side of it
function laptop(): Px[] {
  return [
    [2, 4, 14, 4, LID],
    [2, 4, 14, 1, LID_EDGE],
    // a little asterisk on the lid
    [8, 5, 2, 3, LID_MARK],
    [7, 6, 4, 1, LID_MARK],
    [0, 8, 18, 1, BASE],
  ];
}

function rects(px: Px[], key: string) {
  return px.map(([x, y, w, h, fill], i) => <rect key={`${key}${i}`} x={x} y={y} width={w} height={h} fill={fill} />);
}

const BITS = ['{ }', '</>', '01', '✓', '$', '()', '=>', '[]'];

export function Clawd({
  mood,
  scale,
  roam,
  onTap,
  jumpRef: external,
  note,
}: {
  mood: Mood;
  scale: number;
  roam: number;
  onTap?: () => void;
  jumpRef?: MutableRefObject<(() => void) | null>;
  note?: ReactNode;
}) {
  const [pose, setPose] = useState<Pose>({ eyes: 'open', look: 0, step: 0, arm: 'out', drop: 0 });
  const [x, setX] = useState(0);
  const [jumping, setJumping] = useState(false);
  const jumpRef = useRef<() => void>(() => {});
  const moodRef = useRef(mood);
  moodRef.current = mood;

  const p = scale;
  const width = COLS * p;
  const deskRoom = Math.round(p * 2.6);

  jumpRef.current = () => {
    if (jumping) return;
    setJumping(true);
    setPose(s => ({ ...s, eyes: 'open', drop: moodRef.current === 'working' ? 1 : 0 }));
    window.setTimeout(() => setJumping(false), 640);
  };
  if (external) external.current = () => jumpRef.current();

  // typing loop
  useEffect(() => {
    if (mood !== 'working') return;
    setX(0);
    let i = 0;
    const id = window.setInterval(() => {
      i++;
      const glance = i % 40 === 0;
      setPose({
        eyes: i % 23 === 0 ? 'blink' : 'open',
        look: glance ? 1 : 0,
        step: 0,
        arm: i % 2 === 0 ? 'left' : 'right',
        drop: 1,
      });
    }, 160);
    return () => window.clearInterval(id);
  }, [mood]);

  // sleeping: eyes shut, sitting
  useEffect(() => {
    if (mood !== 'sleeping') return;
    setPose({ eyes: 'closed', look: 0, step: 0, arm: 'out', drop: 2 });
  }, [mood]);

  // idle: blink, glance around, wander the desk
  useEffect(() => {
    if (mood !== 'idle') return;
    setPose({ eyes: 'open', look: 0, step: 0, arm: 'out', drop: 0 });
    let alive = true;
    let walkTimer = 0;
    const timers = new Set<number>();
    const later = (fn: () => void, ms: number) => {
      const t = window.setTimeout(() => {
        timers.delete(t);
        if (alive && moodRef.current === 'idle') fn();
      }, ms);
      timers.add(t);
    };
    const blink = () => {
      setPose(s => ({ ...s, eyes: 'blink' }));
      later(() => setPose(s => ({ ...s, eyes: 'open' })), 140);
    };
    const act = () => {
      const roll = Math.random();
      if (roll < 0.35) blink();
      else if (roll < 0.6) {
        const look = Math.random() < 0.5 ? -1 : 1;
        setPose(s => ({ ...s, look }));
        later(() => setPose(s => ({ ...s, look: 0 })), 1400);
      } else if (roll < 0.85) {
        setX(cur => {
          let next = Math.round((Math.random() * 2 - 1) * roam);
          if (Math.abs(next - cur) < roam / 3) next = cur > 0 ? -roam / 2 : roam / 2;
          const look = next > cur ? 1 : -1;
          let i = 0;
          window.clearInterval(walkTimer);
          walkTimer = window.setInterval(() => {
            i++;
            setPose(s => ({ ...s, look, step: i % 2 === 0 ? 1 : 2 }));
          }, 180);
          later(() => {
            window.clearInterval(walkTimer);
            setPose(s => ({ ...s, step: 0, look: 0 }));
          }, 1600);
          return next;
        });
      } else {
        jumpRef.current();
      }
      later(act, 1800 + Math.random() * 3200);
    };
    later(act, 1200);
    return () => {
      alive = false;
      window.clearInterval(walkTimer);
      for (const t of timers) window.clearTimeout(t);
    };
  }, [mood, roam]);

  const working = mood === 'working';
  const rows = working ? 9 : ROWS;
  const height = rows * p;
  const sprite = (
    <svg width={width} height={height} viewBox={`0 0 ${COLS} ${rows}`}>
      {rects(body(pose), 'b')}
      {working && rects(laptop(), 'l')}
    </svg>
  );

  return (
    <div className="scene">
      {note}
      {/* desk */}
      <svg
        width="100%"
        height={deskRoom}
        style={{ position: 'absolute', left: 0, bottom: 0 }}
        viewBox={`0 0 100 ${deskRoom}`}
        preserveAspectRatio="none">
        <rect x="0" y="0" width="100" height={Math.max(2, p / 3)} fill={DESK_EDGE} />
        <rect x="0" y={Math.max(2, p / 3)} width="100" height={deskRoom} fill={DESK} />
      </svg>
      <Mug p={p} deskRoom={deskRoom} />
      <div
        className="walker"
        style={{
          left: `calc(50% - ${width / 2}px)`,
          bottom: deskRoom,
          transform: `translateX(${x}px)`,
        }}
        onPointerDown={e => {
          e.stopPropagation();
          jumpRef.current();
          onTap?.();
        }}>
        <div className={`hopper ${jumping ? 'jump' : ''}`}>
          <div className={mood === 'working' ? '' : 'breathe'}>{sprite}</div>
        </div>
        {working &&
          [0, 1, 2].map(i => (
            <span
              key={i}
              className="bit"
              style={{
                left: width * (0.15 + i * 0.32),
                top: -p * 0.5,
                animationDelay: `${i * 0.6}s`,
                fontSize: Math.max(10, p * 1.1),
              }}>
              {BITS[(i * 3 + Math.floor(Date.now() / 1800)) % BITS.length]}
            </span>
          ))}
        {mood === 'sleeping' &&
          [0, 1, 2].map(i => (
            <span
              key={i}
              className="zzz"
              style={{ left: width * 0.78, top: -p, animationDelay: `${i}s`, fontSize: p * (1.2 + i * 0.3) }}>
              z
            </span>
          ))}
      </div>
    </div>
  );
}

function Mug({ p, deskRoom }: { p: number; deskRoom: number }) {
  const u = Math.max(3, Math.round(p * 0.42));
  return (
    <svg
      width={u * 7}
      height={u * 9}
      viewBox="0 0 7 9"
      style={{ position: 'absolute', left: u * 2, bottom: deskRoom }}
      shapeRendering="crispEdges">
      <g className="steam" fill={MUG} opacity={0.4}>
        <rect x="1" y="0" width="1" height="1" />
        <rect x="2" y="1" width="1" height="1" />
        <rect x="3" y="0" width="1" height="1" />
        <rect x="4" y="1" width="1" height="1" />
      </g>
      <rect x="0" y="3" width="5" height="6" fill={MUG} />
      <rect x="0" y="3" width="5" height="1" fill="#e6e3da" />
      <rect x="5" y="4" width="2" height="1" fill={MUG} />
      <rect x="6" y="4" width="1" height="3" fill={MUG} />
      <rect x="5" y="6" width="2" height="1" fill={MUG} />
      <rect x="1" y="5" width="3" height="2" fill={ORANGE} />
    </svg>
  );
}

// claude code's thinking glyph, drawn so it never depends on the device having a dingbat font
export function Spark({ size = 14, color = ORANGE }: { size?: number; color?: string }) {
  const spokes = [0, 30, 60, 90, 120, 150];
  return (
    <svg className="spark" width={size} height={size} viewBox="-10 -10 20 20">
      {spokes.map(a => (
        <rect key={a} x={-1.3} y={-9} width={2.6} height={18} rx={1.3} fill={color} transform={`rotate(${a})`} />
      ))}
    </svg>
  );
}
