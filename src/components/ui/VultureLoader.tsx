import type { CSSProperties } from "react";

// Loader: three vultures riding a warm thermal in a night sky while an audit runs.
// Pure CSS animation (see the "vulture" rules in globals.css), so it needs no JavaScript
// and works in server or client components. It uses no ids, so it can appear more than
// once on a page.

type Bird = {
  radius: number; // px from the centre of the sky
  seconds: number; // time for one full circle
  phase: number; // 0-1, where on the circle the bird starts
  size: number; // px
};

const BIRDS: Bird[] = [
  { radius: 66, seconds: 11, phase: 0, size: 38 },
  { radius: 48, seconds: 8, phase: 0.4, size: 32 },
  { radius: 30, seconds: 5.5, phase: 0.75, size: 26 },
];

// Primary feathers at the wing tip: [cx, cy, half-length, angle]. Each is a thin ellipse.
const FINGERS: [number, number, number, number][] = [
  [0.4, 22.75, 4.25, 212],
  [-0.06, 26.12, 5, 196],
  [0.25, 29.91, 5.25, 181],
  [1.64, 33.65, 4.75, 166],
  [3.47, 36.88, 4, 152],
];

// One wing, nose-up, centre line at x = 32. The other wing is the same shape mirrored.
function Wing() {
  return (
    <>
      <path d="M29.5 21.5 C23 17.5 13 17 5 24 L7.5 35.5 C14 33 22 34 29.5 37 Z" />
      {FINGERS.map(([cx, cy, rx, angle], i) => (
        <ellipse key={i} cx={cx} cy={cy} rx={rx} ry={1.55} transform={`rotate(${angle} ${cx} ${cy})`} />
      ))}
    </>
  );
}

export default function VultureLoader({ label = "Audit in progress" }: { label?: string }) {
  return (
    <div role="img" aria-label={label} className="vulture-sky">
      <span className="vulture-glow" />
      <span className="vulture-ping" />
      <span className="vulture-ping vulture-ping-late" />

      {BIRDS.map((b, i) => (
        <div
          key={i}
          className="vulture-orbit"
          style={
            {
              "--duration": `${b.seconds}s`,
              // A negative delay starts the animation part-way round, so the birds are spread out.
              "--delay": `${-b.seconds * b.phase}s`,
            } as CSSProperties
          }
        >
          {/* glowing trail behind the bird */}
          <span className="vulture-trail" style={{ "--size": `${b.radius * 2}px` } as CSSProperties} />
          <svg
            className="vulture"
            viewBox="-10 -10 84 84"
            width={b.size}
            height={b.size}
            aria-hidden="true"
            style={{ "--radius": `${b.radius}px` } as CSSProperties}
          >
            <g fill="currentColor">
              {/* body and tail */}
              <ellipse cx="32" cy="30" rx="3.3" ry="10.5" />
              <path d="M28 38 L36 38 L38 50 Q32 52.5 26 50 Z" />
              {/* neck, bald head and hooked beak */}
              <path d="M30.4 18.2 H33.6 L34.2 23 H29.8 Z" />
              <circle cx="32" cy="16.2" r="2.5" />
              <path d="M30.7 14.4 Q32 10.2 33.3 14.4 Q32.6 13.5 32 14.2 Q31.4 13.5 30.7 14.4Z" />
              {/* wings */}
              <g>
                <Wing />
              </g>
              <g transform="translate(64 0) scale(-1 1)">
                <Wing />
              </g>
            </g>
          </svg>
        </div>
      ))}
    </div>
  );
}
