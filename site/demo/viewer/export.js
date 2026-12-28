// The overlay: the track on its own, no tiles and no background, with the totals in a right-hand column.
//
// Everything here is drawn from the parsed points rather than captured from the page, so the picture does
// not depend on where the map happens to be looking, which background is selected, or the window size. The
// Mercator maths is the same projection Leaflet uses; doing it here is what makes an export reproducible and
// lets the canvas be scaled to whatever size the photo needs.
//
// Three shapes, all composed on a 1080-wide canvas: 3:4 for a photo, 9:16 for a phone story, 1:1 for a square
// post. Only the height changes, so the drawing measures itself in fractions of the canvas and the same code
// lands at the same proportions -- no second layout to keep in step.
//
// The fourth shape is the one that turns the page sideways: 4:3 puts the figures in a column on the left and
// the track on the right, with the distance set at the top of that column and the other four numbers under it
// in a 2 x 2 block. It is a second layout rather than a rotation of the first, because a landscape frame gives
// the type more width and less height -- the numbers grow and the rules between them go away.
//
// The ink is a setting too: black for a bright photo, white for a dark one. Every colour in the picture is
// derived from it, including the direction of the backing wash, so the two can never contradict each other.
//
// The canvas is the composition, not the deliverable: the overlay is made to be laid into part of a photo,
// not to cover it, so it ships smaller than the camera's own frame. The long edge is 1536 to 2048 -- half the
// short edge of a 12 MP photo, the size the picture actually occupies when it sits in one half of the frame,
// and still double what a share leaves it. Larger only costs bytes and gets resampled on the way in.

// The RDP pass below does the real pixel-aware reduction. This is only a ceiling for pathologically long
// inputs, high enough that every file in the documented 30k-point range reaches RDP intact.
const MAX_POINTS = 30000;

// Three shapes: a square, a phone screen, and the landscape page. The key is the shape's own proportion and is
// what the file name carries; what the panel calls it is the i18n layer's business.
const PRESETS = [
  { key: '1:1', width: 1080, height: 1080, pixels: 1536 }, // 1536 x 1536
  { key: '9:16', width: 1080, height: 1920, pixels: 1920 }, // 1080 x 1920
  { key: '4:3', width: 1440, height: 1080, pixels: 2048 }, // 2048 x 1536, the landscape page
];
const DEFAULT_SIZE = '9:16';
const DEFAULT_INK = 'black';
export const INKS = ['black', 'white', 'swiss'];

const FONT = '"Segoe UI Variable Display", "Segoe UI", "Microsoft YaHei UI", sans-serif';

function setTracking(ctx, px) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = px ? `${px.toFixed(2)}px` : '0px';
}

function labelTracking(text, size) {
  return /[\u4e00-\u9fff]/.test(String(text || '')) ? size * 0.04 : size * 0.06;
}

// Everything the type and the rules are drawn with, per ink. The shadow is the one that is not symmetric: white
// type on a bright photo needs a dark edge to hold it, black type needs nothing at all -- a halo behind it only
// greys the strokes. Swiss ink adds swisstopo cartographic craftsmanship (charcoal ink, vermilion trail and
// warm ivory backing wash).
const PENS = {
  black: {
    text: '#11161d',
    label: 'rgba(17, 22, 29, 0.62)',
    faint: 'rgba(17, 22, 29, 0.56)',
    rule: 'rgba(17, 22, 29, 0.22)',
    hair: 'rgba(17, 22, 29, 0.14)',
    accent: '#e03e2d',
    startColor: '#26b880',
    endColor: '#e03e2d',
    casing: 'rgba(255, 255, 255, 0.82)',
    badgeRing: '#ffffff',
    shadow: null,
    wash: ['rgba(255, 255, 255, 0)', 'rgba(255, 255, 255, 0.30)', 'rgba(255, 255, 255, 0.68)'],
    silhouette: ['rgba(17, 22, 29, 0.18)', 'rgba(17, 22, 29, 0.02)'],
    routeStyle: 'elevation',
  },
  white: {
    text: '#ffffff',
    label: 'rgba(255, 255, 255, 0.72)',
    faint: 'rgba(255, 255, 255, 0.68)',
    rule: 'rgba(255, 255, 255, 0.24)',
    hair: 'rgba(255, 255, 255, 0.16)',
    accent: '#ff6b3d',
    startColor: '#38d39f',
    endColor: '#ff6b3d',
    casing: 'rgba(0, 0, 0, 0.46)',
    badgeRing: '#ffffff',
    shadow: 'rgba(0, 0, 0, 0.5)',
    wash: ['rgba(10, 14, 20, 0)', 'rgba(10, 14, 20, 0.34)', 'rgba(10, 14, 20, 0.76)'],
    silhouette: ['rgba(255, 255, 255, 0.24)', 'rgba(255, 255, 255, 0.02)'],
    routeStyle: 'elevation',
  },
  swiss: {
    text: '#18212b',
    label: '#556272',
    faint: '#5a6776',
    rule: '#18212b',
    hair: 'rgba(24, 33, 43, 0.18)',
    accent: '#df2b1d',
    startColor: '#249e58',
    endColor: '#df2b1d',
    casing: 'rgba(255, 255, 255, 0.94)',
    badgeRing: '#ffffff',
    shadow: null,
    wash: ['rgba(250, 248, 243, 0)', 'rgba(250, 248, 243, 0.50)', 'rgba(250, 248, 243, 0.88)'],
    silhouette: ['rgba(41, 123, 184, 0.24)', 'rgba(41, 123, 184, 0.02)'],
    routeStyle: 'swiss',
  },
};

// Refined outdoor elevation ramp: emerald -> warm amber -> coral orange-red.
/** @type {Array<[number, [number, number, number]]>} */
const RAMP = [
  [0.0, [56, 211, 159]],
  [0.35, [154, 214, 78]],
  [0.58, [245, 184, 46]],
  [0.82, [245, 130, 56]],
  [1.0, [255, 107, 61]],
];

const BANDS = 24; // one stroke per band, not one per point: a 20,000 point track is still ~24 draws

const presetOf = (key) => PRESETS.find((p) => p.key === key)
  || PRESETS.find((p) => p.key === DEFAULT_SIZE)
  || PRESETS[0];

/**
 * Portrait & square layout (B2): full-height vertical track on the left (up to 82% of canvas height) paired
 * with a clean, frameless right-aligned typographic spine (title at top-right, bold hero distance + secondary
 * metrics below without table rules).
 */
function layout(width, height, side = 'right') {
  if (width > height) return landscape(width, height);
  const columnTop = height * 0.26;
  const columnBottom = height * 0.80;
  const isLeft = side === 'left';
  return {
    width,
    height,
    side: isLeft ? 'left' : 'right',
    rule: isLeft ? width * 0.365 : width * 0.635,
    textX: isLeft ? width * 0.06 : width * 0.94,
    columnTop,
    columnBottom,
    fit: Math.min(Math.max((columnBottom - columnTop) / 860, 0.72), 1.18),
    track: isLeft
      ? { left: width * 0.40, top: height * 0.06, right: width * 0.948, bottom: height * 0.88 }
      : { left: width * 0.052, top: height * 0.06, right: width * 0.60, bottom: height * 0.88 },
  };
}

/**
 * Landscape layout (4:3): wide unobstructed track in the upper 56%, anchored by a flush-left editorial footer
 * band along the bottom (accent bar + title/date, bold hero distance + inline secondary metrics, optional
 * elevation silhouette on the bottom right).
 */
const LS = { distance: 108, unit: 0.34, value: 44, label: 19, title: 34, meta: 20 };

function landscape(width, height) {
  const k = height / 1080;
  const pad = width * 0.055;
  const distanceSize = LS.distance * k;
  const footerTop = height * 0.66;
  const footerBottom = height * 0.945;
  return {
    width,
    height,
    row: true,
    pad,
    footerTop,
    footerBottom,
    titleSize: LS.title * k,
    metaSize: LS.meta * k,
    distanceSize,
    unitSize: distanceSize * LS.unit,
    valueSize: LS.value * k,
    cellLabelSize: LS.label * k,
    // Wide track band across the upper canvas: keeps landscapes and east-west traverses sweeping and unobstructed.
    track: { left: width * 0.055, top: height * 0.065, right: width * 0.945, bottom: height * 0.61 },
  };
}

export function mercator(p) {
  // Web Mercator is undefined at the poles. Latitude 90 is valid in GPX/KML, so clamp to the same limit as
  // map tiles rather than letting one point turn the whole export into NaN or Infinity.
  const lat = Math.max(-85.05112878, Math.min(85.05112878, p.lat));
  const x = (p.lon + 180) / 360;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
  return { x, y };
}

/** Put a longitude on the same world copy as the reference, choosing the short way across 180 degrees. */
export function unwrapLongitude(lon, reference) {
  return reference + ((((lon - reference + 540) % 360) + 360) % 360 - 180);
}

/** Every point kept, or a regular sample of them, always including the last one. */
function decimate(points) {
  if (points.length <= MAX_POINTS) return points;
  const step = Math.ceil(points.length / MAX_POINTS);
  const kept = [];
  for (let i = 0; i < points.length; i += step) kept.push(points[i]);
  if (kept[kept.length - 1] !== points[points.length - 1]) kept.push(points[points.length - 1]);
  return kept;
}

/** Maps points to page pixels, fitting every line into `box` without stretching it. */
function projector(lines, box) {
  const anchorLon = lines.find((line) => line.length > 0)?.[0]?.lon ?? 0;
  const project = (p) => mercator({ lat: p.lat, lon: unwrapLongitude(p.lon, anchorLon) });
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const line of lines) {
    for (const p of line) {
      const q = project(p);
      if (q.x < minX) minX = q.x;
      if (q.x > maxX) maxX = q.x;
      if (q.y < minY) minY = q.y;
      if (q.y > maxY) maxY = q.y;
    }
  }
  // A route that runs dead north or is a single point has a zero span: a tiny floor keeps the scale finite.
  const spanX = Math.max(maxX - minX, 1e-9);
  const spanY = Math.max(maxY - minY, 1e-9);
  const scale = Math.min((box.right - box.left) / spanX, (box.bottom - box.top) / spanY);
  const cx = (box.left + box.right) / 2;
  const cy = (box.top + box.bottom) / 2;
  const mx = (minX + maxX) / 2;
  const my = (minY + maxY) / 2;
  return (p) => {
    const q = project(p);
    return [cx + (q.x - mx) * scale, cy + (q.y - my) * scale];
  };
}

function distanceToSegmentSquared(point, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (dx === 0 && dy === 0) return (point[0] - a[0]) ** 2 + (point[1] - a[1]) ** 2;
  const t = Math.max(0, Math.min(1,
    ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  const x = a[0] + t * dx;
  const y = a[1] + t * dy;
  return (point[0] - x) ** 2 + (point[1] - y) ** 2;
}

/**
 * Ramer-Douglas-Peucker in output pixels, with an iterative stack so a long track cannot overflow the call
 * stack. It keeps corners and spikes rather than blindly dropping every nth point.
 */
export function simplifyPath(points, tolerance = 0.35) {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  const limit = tolerance * tolerance;
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length > 0) {
    const pair = stack.pop();
    if (!pair) break;
    const [from, to] = pair;
    let farthest = -1;
    let farthestDistance = limit;
    for (let i = from + 1; i < to; i += 1) {
      const d = distanceToSegmentSquared(points[i].xy, points[from].xy, points[to].xy);
      if (d > farthestDistance) {
        farthestDistance = d;
        farthest = i;
      }
    }
    if (farthest >= 0) {
      keep[farthest] = 1;
      stack.push([from, farthest], [farthest, to]);
    }
  }
  return points.filter((_, index) => keep[index] === 1);
}

function ramp(stop) {
  const t = Math.min(Math.max(stop, 0), 1);
  for (let i = 1; i < RAMP.length; i += 1) {
    const [right, to] = RAMP[i];
    if (t <= right) {
      const [left, from] = RAMP[i - 1];
      const k = (t - left) / (right - left);
      const c = from.map((v, j) => Math.round(v + (to[j] - v) * k));
      return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
    }
  }
  const last = RAMP[RAMP.length - 1][1];
  return `rgb(${last[0]}, ${last[1]}, ${last[2]})`;
}

function strokeRun(ctx, points, from, to) {
  ctx.beginPath();
  ctx.moveTo(points[from][0], points[from][1]);
  for (let i = from + 1; i <= to; i += 1) ctx.lineTo(points[i][0], points[i][1]);
  ctx.stroke();
}

/**
 * Colours a route by height: one stroke per colour band, each run of a band drawn as a single path. Adjacent
 * runs repeat the point where they meet, so round caps close the seam instead of leaving a notch.
 */
function paintRoute(ctx, lines, minEle, maxEle, flat, pen) {
  if (pen?.routeStyle === 'swiss') {
    for (const line of lines) {
      const points = line.map((p) => p.xy);
      if (points.length <= 1) continue;
      ctx.lineWidth = 20;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      strokeRun(ctx, points, 0, points.length - 1);
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#df2b1d';
      strokeRun(ctx, points, 0, points.length - 1);
    }
    return;
  }

  const span = maxEle - minEle;
  const bandOf = (p) => {
    if (flat || p.ele === undefined || span <= 0) return 0;
    return Math.round(((p.ele - minEle) / span) * BANDS);
  };

  for (const line of lines) {
    const points = line.map((p) => p.xy);
    ctx.lineWidth = 20;
    ctx.strokeStyle = pen?.casing || 'rgba(255, 255, 255, 0.34)';
    if (points.length > 1) strokeRun(ctx, points, 0, points.length - 1);

    ctx.lineWidth = 10;
    let start = 0;
    let band = bandOf(line[0]);
    for (let i = 1; i < line.length; i += 1) {
      const next = bandOf(line[i]);
      if (next === band) continue;
      ctx.strokeStyle = flat ? (pen?.startColor || '#38d39f') : ramp(band / BANDS);
      strokeRun(ctx, points, start, i);
      start = i - 1; // the seam: the next run starts where this one ended
      band = next;
    }
    ctx.strokeStyle = flat ? (pen?.startColor || '#38d39f') : ramp(band / BANDS);
    if (points.length > 1) strokeRun(ctx, points, start, points.length - 1);
  }
}

/**
 * A wash behind the figures, in the opposite direction to the ink: white behind black type, black behind white.
 *
 * It fades out to the left and to the top and bottom, so what lands on the picture is a soft haze rather than
 * a rectangle with four straight edges. Everything under it still shows through: this is a backing for the
 * words, not an opaque plate.
 */
function paintScrim(ctx, box, wash) {
  const { width, height } = box;
  ctx.save();
  // Portrait/square: soft haze behind the right typographic spine.
  // Landscape: soft haze behind the bottom editorial footer band.
  const shade = box.row
    ? ctx.createLinearGradient(0, height * 0.50, 0, height)
    : box.side === 'left'
      ? ctx.createLinearGradient(width * 0.52, 0, 0, 0)
      : ctx.createLinearGradient(width * 0.48, 0, width, 0);
  shade.addColorStop(0, wash[0]);
  shade.addColorStop(0.45, wash[1]);
  shade.addColorStop(1, wash[2]);
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);

  // Feather outer edges so the corners stay completely transparent on any photo.
  ctx.globalCompositeOperation = 'destination-out';
  if (!box.row) {
    const fade = height * 0.14;
    const topFade = ctx.createLinearGradient(0, 0, 0, fade);
    topFade.addColorStop(0, 'rgba(0, 0, 0, 1)');
    topFade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = topFade;
    ctx.fillRect(0, 0, width, fade);
    const botFade = ctx.createLinearGradient(0, height, 0, height - fade);
    botFade.addColorStop(0, 'rgba(0, 0, 0, 1)');
    botFade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = botFade;
    ctx.fillRect(0, height - fade, width, fade);
  } else {
    const fadeX = width * 0.08;
    const leftFade = ctx.createLinearGradient(0, 0, fadeX, 0);
    leftFade.addColorStop(0, 'rgba(0, 0, 0, 1)');
    leftFade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = leftFade;
    ctx.fillRect(0, 0, fadeX, height);
    const rightFade = ctx.createLinearGradient(width, 0, width - fadeX, 0);
    rightFade.addColorStop(0, 'rgba(0, 0, 0, 1)');
    rightFade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rightFade;
    ctx.fillRect(width - fadeX, 0, fadeX, height);
  }
  ctx.restore();
}

function ellipsize(ctx, value, maxWidth) {
  const text = String(value || '');
  if (!text || ctx.measureText(text).width <= maxWidth) return text;
  const suffix = '\u2026';
  let low = 0;
  let high = text.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (ctx.measureText(text.slice(0, middle) + suffix).width <= maxWidth) low = middle;
    else high = middle - 1;
  }
  return text.slice(0, low).trimEnd() + suffix;
}

/** Portrait/square heading anchored top-right above the typographic spine; landscape draws its heading in the footer. */
function heading(ctx, title, meta, box, pen) {
  if (!title && !meta) return;
  if (box.row) return;
  const isLeft = box.side === 'left';
  const size = Math.round(28 * box.fit);
  const metaSize = Math.round(18 * box.fit);
  const accentW = 6;
  const accentGap = 14;
  const edge = box.textX;
  const textEdge = isLeft ? edge + accentW + accentGap : edge - accentW - accentGap;
  const maxWidth = Math.max(240, box.width * 0.58);
  const top = box.height * 0.064;

  ctx.save();
  if (pen.shadow) {
    ctx.shadowColor = pen.shadow;
    ctx.shadowBlur = 10;
  }
  if (pen.accent) {
    ctx.fillStyle = pen.accent;
    ctx.fillRect(isLeft ? edge : edge - accentW, top - size * 0.78, accentW, size * 0.92);
  }
  ctx.fillStyle = pen.text;
  ctx.textAlign = isLeft ? 'left' : 'right';
  ctx.font = `700 ${size}px ${FONT}`;
  setTracking(ctx, -size * 0.02);
  ctx.fillText(ellipsize(ctx, title, maxWidth), textEdge, top);
  if (meta) {
    ctx.fillStyle = pen.faint;
    ctx.font = `500 ${metaSize}px ${FONT}`;
    setTracking(ctx, metaSize * 0.02);
    ctx.fillText(ellipsize(ctx, meta, maxWidth), edge, top + size * 1.05);
  }
  setTracking(ctx, 0);
  ctx.restore();
}

function badge(ctx, [x, y], fill, _text, pen) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, 11, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = pen?.badgeRing || '#ffffff';
  ctx.stroke();
  ctx.restore();
}

/**
 * Where a badge sits: just past the end of the route, along the direction of travel.
 *
 * A loop starts and finishes on the same spot, so two badges drawn on the points themselves are one badge --
 * the red one on top of the green. Pushing each a little further along the line separates them, and reads as
 * "here is where it began, there is where it ended".
 */
function badgeAt(points, atEnd) {
  const n = points.length;
  if (n < 2) return [points[0][0], points[0][1] - 18];
  const tip = atEnd ? points[n - 1] : points[0];
  const behind = atEnd ? points[n - 2] : points[1];
  const dx = tip[0] - behind[0];
  const dy = tip[1] - behind[1];
  const length = Math.hypot(dx, dy) || 1;
  return [tip[0] + (dx / length) * 18, tip[1] + (dy / length) * 18];
}

/**
 * Two badges on the same spot are one badge: push them apart until both circles can be read.
 *
 * The direction-of-travel offset above separates most loops, but not the ones whose last few metres bent
 * back on themselves -- then the two ends sit a few pixels apart and the circles overlap again.
 */
function separate(a, b, gap) {
  let dx = b[0] - a[0];
  let dy = b[1] - a[1];
  let d = Math.hypot(dx, dy);
  if (d >= gap) return [a, b];
  if (d < 0.01) {
    dx = 0;
    dy = 1;
    d = 1; // exactly on top of each other: split them vertically, the way a list would
  }
  const push = (gap - d) / 2;
  return [
    [a[0] - (dx / d) * push, a[1] - (dy / d) * push],
    [b[0] + (dx / d) * push, b[1] + (dy / d) * push],
  ];
}

/** A number and its unit, right-aligned as one block so the column edge stays straight. */
function pair(ctx, row, size, unitSize, baseline, textX, pen, weight = 700) {
  const { value, unit } = row;
  ctx.font = `${weight} ${size}px ${FONT}`;
  setTracking(ctx, -size * 0.025);
  const wide = ctx.measureText(value).width;
  const gap = unit ? size * 0.12 : 0;
  ctx.font = `600 ${unitSize}px ${FONT}`;
  setTracking(ctx, 0);
  const narrow = unit ? ctx.measureText(unit).width : 0;
  const left = textX - wide - gap - narrow;

  ctx.textAlign = 'left';
  ctx.font = `${weight} ${size}px ${FONT}`;
  setTracking(ctx, -size * 0.025);
  ctx.fillStyle = pen.text;
  ctx.fillText(value, left, baseline);
  setTracking(ctx, 0);
  if (unit) {
    ctx.font = `600 ${unitSize}px ${FONT}`;
    ctx.fillStyle = pen.label;
    ctx.fillText(unit, left + wide + gap, baseline);
  }
}

/** How wide a value and its unit will be at a given size, for fitting a block to the room it has. */
function widthOf(ctx, row, size, unitSize, weight = 700) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  setTracking(ctx, -size * 0.025);
  const wide = ctx.measureText(row.value).width;
  setTracking(ctx, 0);
  if (!row.unit) return wide;
  ctx.font = `600 ${unitSize}px ${FONT}`;
  return wide + size * 0.12 + ctx.measureText(row.unit).width;
}

/** A number with its unit, flush left: the same block as `pair`, mirrored, for the landscape footer. */
function leftPair(ctx, row, size, unitSize, baseline, x, pen, weight = 700) {
  const { value, unit } = row;
  const gap = unit ? size * 0.12 : 0;
  ctx.textAlign = 'left';
  ctx.font = `${weight} ${size}px ${FONT}`;
  setTracking(ctx, -size * 0.025);
  ctx.fillStyle = pen.text;
  ctx.fillText(value, x, baseline);
  const wide = ctx.measureText(value).width;
  setTracking(ctx, 0);
  if (unit) {
    ctx.font = `600 ${unitSize}px ${FONT}`;
    ctx.fillStyle = pen.label;
    ctx.fillText(unit, x + wide + gap, baseline);
  }
}

/**
 * Frameless right-aligned typographic spine for portrait and square overlays.
 * No vertical rule and no horizontal table hairlines -- strong weight/size contrast and generous whitespace
 * separate the hero distance from the secondary metrics.
 */
function column(ctx, rows, box, pen) {
  if (!rows || rows.length === 0) return;
  const { rule, textX, columnTop, columnBottom, fit } = box;
  const isLeft = box.side === 'left';
  const availWidth = Math.max(120, Math.abs(textX - rule));
  const span = columnBottom - columnTop;
  const heroWeight = 800;
  const subWeight = 700;

  ctx.save();
  if (pen.shadow) {
    ctx.shadowColor = pen.shadow;
    ctx.shadowBlur = 12;
  }

  const slot = span / Math.max(rows.length, 3);
  const totalHeight = slot * rows.length;
  const startY = columnTop + (span - totalHeight) * 0.35;

  rows.forEach((row, i) => {
    const big = i === 0;
    const baseSize = (big ? 80 : 48) * fit;
    const baseUnit = (big ? 30 : 22) * fit;
    const weight = big ? heroWeight : subWeight;
    const measured = widthOf(ctx, row, baseSize, baseUnit, weight);
    const shrink = measured > availWidth ? availWidth / measured : 1;
    const size = Math.floor(baseSize * shrink);
    const unitSize = Math.floor(baseUnit * shrink);
    const labelSize = Math.round((big ? 22 : 20) * fit);

    const top = startY + slot * i;
    ctx.font = `500 ${labelSize}px ${FONT}`;
    setTracking(ctx, labelTracking(row.label, labelSize));
    ctx.fillStyle = pen.label;
    ctx.textAlign = isLeft ? 'left' : 'right';
    ctx.fillText(row.label, textX, top + labelSize);
    setTracking(ctx, 0);

    if (isLeft) leftPair(ctx, row, size, unitSize, top + labelSize + size * 0.96, textX, pen, weight);
    else pair(ctx, row, size, unitSize, top + labelSize + size * 0.96, textX, pen, weight);
  });

  ctx.restore();
}

/**
 * Landscape editorial footer band: accent bar + title/date over a single flush-left row combining the bold
 * hero distance and inline secondary metrics.
 */
function figures(ctx, rows, box, pen, { title = '', meta = '', reserveRight = 0 } = {}) {
  if (!rows || rows.length === 0) return;
  const { pad, footerBottom, titleSize, metaSize, distanceSize, unitSize, valueSize, cellLabelSize } = box;
  const maxRight = box.width - pad - reserveRight;
  const availWidth = Math.max(240, maxRight - pad);

  ctx.save();
  if (pen.shadow) {
    ctx.shadowColor = pen.shadow;
    ctx.shadowBlur = 12;
  }

  // Bottom baseline of the metric values; labels sit cleanly beneath secondary values.
  const labelOffset = cellLabelSize * 1.45;
  const valueBaseline = footerBottom - labelOffset;
  const titleBaseline = valueBaseline - distanceSize * 0.96;

  // Title + date line with accent bar
  if (title || meta) {
    const accentW = 6;
    const accentGap = 14;
    let cursorX = pad;
    if (pen.accent) {
      ctx.fillStyle = pen.accent;
      ctx.fillRect(cursorX, titleBaseline - titleSize * 0.78, accentW, titleSize * 0.9);
      cursorX += accentW + accentGap;
    }
    ctx.textAlign = 'left';
    if (title) {
      ctx.font = `700 ${titleSize}px ${FONT}`;
      setTracking(ctx, -titleSize * 0.02);
      ctx.fillStyle = pen.text;
      const maxTitleW = meta ? availWidth * 0.65 : availWidth - (cursorX - pad);
      const shownTitle = ellipsize(ctx, title, maxTitleW);
      ctx.fillText(shownTitle, cursorX, titleBaseline);
      cursorX += ctx.measureText(shownTitle).width + 18;
      setTracking(ctx, 0);
    }
    if (meta && cursorX < maxRight - 40) {
      ctx.font = `500 ${metaSize}px ${FONT}`;
      setTracking(ctx, metaSize * 0.02);
      ctx.fillStyle = pen.faint;
      ctx.fillText(ellipsize(ctx, meta, maxRight - cursorX), cursorX, titleBaseline);
      setTracking(ctx, 0);
    }
  }

  // Hero distance + inline secondary metrics on the same horizontal axis
  const [head, ...rest] = rows;
  let headSize = distanceSize;
  let headUnit = unitSize;
  const maxHeadW = rest.length > 0 ? availWidth * 0.44 : availWidth;
  const measuredHead = widthOf(ctx, head, headSize, headUnit, 800);
  if (measuredHead > maxHeadW) {
    const s = maxHeadW / measuredHead;
    headSize = Math.floor(headSize * s);
    headUnit = Math.floor(headUnit * s);
  }
  leftPair(ctx, head, headSize, headUnit, valueBaseline, pad, pen, 800);

  if (rest.length > 0) {
    const headActualW = widthOf(ctx, head, headSize, headUnit, 800);
    const metricsStart = pad + headActualW + Math.round(box.width * 0.038);
    const metricsRoom = Math.max(120, maxRight - metricsStart);
    const gap = Math.round(box.width * 0.028);
    let subSize = valueSize;
    let subUnit = Math.round(valueSize * 0.52);
    const rawTotal = rest.reduce((acc, row) => {
      ctx.font = `500 ${cellLabelSize}px ${FONT}`;
      const lw = ctx.measureText(row.label).width;
      const vw = widthOf(ctx, row, subSize, subUnit, 700);
      return acc + Math.max(lw, vw);
    }, 0) + gap * (rest.length - 1);
    if (rawTotal > metricsRoom) {
      const s = metricsRoom / rawTotal;
      subSize = Math.max(20, Math.floor(subSize * s));
      subUnit = Math.max(12, Math.floor(subUnit * s));
    }

    let x = metricsStart;
    rest.forEach((row) => {
      const vw = widthOf(ctx, row, subSize, subUnit, 700);
      ctx.font = `500 ${cellLabelSize}px ${FONT}`;
      const lw = ctx.measureText(row.label).width;
      leftPair(ctx, row, subSize, subUnit, valueBaseline, x, pen, 700);
      ctx.font = `500 ${cellLabelSize}px ${FONT}`;
      setTracking(ctx, labelTracking(row.label, cellLabelSize));
      ctx.fillStyle = pen.label;
      ctx.textAlign = 'left';
      ctx.fillText(row.label, x, valueBaseline + labelOffset);
      setTracking(ctx, 0);
      x += Math.max(vw, lw) + gap;
    });
  }

  ctx.restore();
}

/**
 * The frame for a picture that carries no figures: the track fills the canvas, with a margin wide enough that
 * the start and end badges and the white casing never touch the edge when the PNG is laid onto a video.
 */
function bareTrackBox(box) {
  return {
    left: box.width * 0.07,
    top: box.height * 0.07,
    right: box.width * 0.93,
    bottom: box.height * 0.93,
  };
}

/**
 * The strip the elevation silhouette occupies: full-width along the foot of portrait/square & bare tracks,
 * or tucked cleanly into the bottom-right corner of the landscape editorial footer.
 */
function silhouetteBand(box, trackBox, bare) {
  if (box.row && !bare) {
    const bandWidth = box.width * 0.23;
    const bandHeight = box.height * 0.12;
    const right = box.width - box.pad;
    const bottom = box.footerBottom;
    return { left: right - bandWidth, right, top: bottom - bandHeight, bottom };
  }
  const bandHeight = box.height * 0.075;
  const bottom = box.height * (bare ? 0.95 : 0.96);
  const left = bare ? trackBox.left : Math.min(trackBox.left, box.textX);
  const right = bare ? trackBox.right : Math.max(trackBox.right, box.textX);
  return { left, right, top: bottom - bandHeight, bottom };
}

/** At most `count` samples spread evenly by distance, so a 30,000 point recording is still one cheap path. */
export function silhouettePoints(samples, count = 240) {
  const valid = (samples || []).filter((sample) =>
    Number.isFinite(sample?.along) && Number.isFinite(sample?.ele));
  if (valid.length < 2) return [];
  const start = valid[0].along;
  const end = valid[valid.length - 1].along;
  const span = end - start;
  if (!(span > 0)) return [];
  const result = [];
  let cursor = 0;
  for (let step = 0; step < count; step += 1) {
    const target = start + (span * step) / (count - 1);
    while (cursor < valid.length - 2 && valid[cursor + 1].along < target) cursor += 1;
    const a = valid[cursor];
    const b = valid[cursor + 1];
    const k = b.along > a.along ? Math.min(1, Math.max(0, (target - a.along) / (b.along - a.along))) : 0;
    result.push({ along: target - start, ele: a.ele + (b.ele - a.ele) * k });
  }
  return result;
}

/**
 * A minimal elevation silhouette: the outline in the ink colour over a soft fill that fades to nothing at the
 * base, so on a video frame it reads as a shape rather than a chart. No axis, no numbers.
 */
function paintSilhouette(ctx, samples, band, pen) {
  const points = silhouettePoints(samples);
  if (points.length < 2) return false;
  let min = Infinity;
  let max = -Infinity;
  for (const point of points) {
    if (point.ele < min) min = point.ele;
    if (point.ele > max) max = point.ele;
  }
  const total = points[points.length - 1].along || 1;
  const height = band.bottom - band.top;
  const rise = Math.max(max - min, 1);
  const xOf = (along) => band.left + (along / total) * (band.right - band.left);
  // A flat ride keeps a low hump instead of being stretched into a mountain range.
  const usable = height * Math.min(1, Math.max(0.25, rise / 300));
  const yOf = (ele) => band.bottom - ((ele - min) / rise) * usable;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(xOf(points[0].along), band.bottom);
  for (const point of points) ctx.lineTo(xOf(point.along), yOf(point.ele));
  ctx.lineTo(xOf(total), band.bottom);
  ctx.closePath();
  const fill = ctx.createLinearGradient(0, band.top, 0, band.bottom);
  fill.addColorStop(0, pen.silhouette[0]);
  fill.addColorStop(1, pen.silhouette[1]);
  ctx.fillStyle = fill;
  ctx.fill();

  if (pen.shadow) {
    ctx.shadowColor = pen.shadow;
    ctx.shadowBlur = 8;
  }
  ctx.beginPath();
  points.forEach((point, index) => {
    const x = xOf(point.along);
    const y = yOf(point.ele);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = pen.text;
  ctx.lineWidth = 4;
  ctx.stroke();

  if (pen.accent) {
    let peak = points[0];
    for (const point of points) {
      if (point.ele > peak.ele) peak = point;
    }
    const px = xOf(peak.along);
    const py = yOf(peak.ele);
    ctx.fillStyle = pen.accent;
    ctx.beginPath();
    ctx.arc(px, py, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  return true;
}

/**
 * Draws the whole overlay and returns the canvas.
 *
 * `segments` is an array of point arrays ({lat, lon, ele}); `rows` is what the figures show, already
 * formatted, so the drawing code knows nothing about languages or units. `ends` are the two words in the
 * start and end badges, and `size` / `scrim` / `ink` are the three settings the panel offers. `content`
 * `track` drops every word for a bare track, and `profile` `ele` adds an elevation silhouette drawn from
 * `elevation` samples ({along, ele}).
 */
export function drawOverlay({
  segments, rows, ends, title, meta, size, scrim, ink, content = 'full', profile = 'off', side = 'right', elevation = null,
  preview = false,
}) {
  const pen = PENS[ink] || PENS[DEFAULT_INK];
  const preset = presetOf(size);
  const box = layout(preset.width, preset.height, side);
  const bare = content === 'track';
  // Drawing at preview resolution avoids allocating a full 2K canvas for every tool click.
  const scale = preview
    ? Math.min(236 / preset.width, 112 / preset.height)
    : preset.pixels / Math.max(preset.width, preset.height);

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(box.width * scale);
  canvas.height = Math.round(box.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (!bare) {
    if (scrim && scrim !== 'none') paintScrim(ctx, box, pen.wash);
    heading(ctx, title, meta, box, pen);
  }

  const trackBox = { ...(bare ? bareTrackBox(box) : box.track) };
  const withSilhouette = profile === 'ele' && silhouettePoints(elevation).length >= 2;
  let reserveLandscapeRight = 0;
  if (withSilhouette) {
    const band = silhouetteBand(box, trackBox, bare);
    if (box.row && !bare) {
      reserveLandscapeRight = (band.right - band.left) + box.width * 0.03;
    } else {
      trackBox.bottom = Math.min(trackBox.bottom, band.top - box.height * 0.03);
    }
    paintSilhouette(ctx, elevation, band, pen);
  }

  const fullLines = segments.filter((line) => line.length > 0);
  const lines = fullLines.map(decimate);
  let minEle = Infinity;
  let maxEle = -Infinity;
  for (const line of fullLines) {
    for (const p of line) {
      if (!Number.isFinite(p.ele)) continue;
      if (p.ele < minEle) minEle = p.ele;
      if (p.ele > maxEle) maxEle = p.ele;
    }
  }
  const flat = !Number.isFinite(minEle) || !Number.isFinite(maxEle);

  if (lines.length > 0) {
    const to = projector(fullLines, trackBox);
    const placed = lines
      .map((line) => simplifyPath(line.map((p) => ({ ...p, xy: to(p) }))))
      .filter((line) => line.length > 0);
    paintRoute(ctx, placed, minEle, maxEle, flat, pen);
    const firstLine = placed[0].map((p) => p.xy);
    const lastLine = placed[placed.length - 1].map((p) => p.xy);
    if (ends) {
      const [start, end] = separate(badgeAt(firstLine, false), badgeAt(lastLine, true), 34);
      badge(ctx, start, pen.startColor || '#38d39f', ends.start, pen);
      badge(ctx, end, pen.endColor || '#ff6b3d', ends.end, pen);
    }
  }

  if (!bare) {
    if (box.row) figures(ctx, rows, box, pen, { title, meta, reserveRight: reserveLandscapeRight });
    else column(ctx, rows, box, pen);
  }
  return canvas;
}

function escXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function num(v) {
  return Number.isFinite(v) ? Number(v.toFixed(1)) : 0;
}

function svgPathData(points, from, to) {
  let d = `M${num(points[from][0])} ${num(points[from][1])}`;
  for (let i = from + 1; i <= to; i += 1) {
    d += `L${num(points[i][0])} ${num(points[i][1])}`;
  }
  return d;
}

/**
 * Splits a CSS rgba() color into SVG 1.1-compatible rgb() + separate opacity value.
 * Many SVG 1.1 renderers (Illustrator, Photoshop, video editors) ignore alpha inside rgba().
 */
export function splitSvgColor(raw) {
  const value = String(raw || '').trim();
  const match = value.match(/^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)$/i);
  if (!match) return { color: value, opacity: null };
  return {
    color: `rgb(${match[1]},${match[2]},${match[3]})`,
    opacity: match[4],
  };
}

function svgColorAttrs(attrName, opacityAttrName, raw) {
  const { color, opacity } = splitSvgColor(raw);
  return `${attrName}="${escXml(color)}"${opacity !== null ? ` ${opacityAttrName}="${escXml(opacity)}"` : ''}`;
}

function svgStop(offset, raw) {
  return `<stop offset="${offset}" ${svgColorAttrs('stop-color', 'stop-opacity', raw)}/>`;
}

function svgText(x, y, text, { size, weight = 400, fill, anchor = 'start', filter = '', tracking = 0 }) {
  const f = filter ? ` filter="${filter}"` : '';
  const ls = tracking ? ` letter-spacing="${num(tracking)}px"` : '';
  return `<text x="${num(x)}" y="${num(y)}" ${svgColorAttrs('fill', 'fill-opacity', fill)} font-family="${escXml(FONT)}" font-size="${num(size)}" font-weight="${weight}" text-anchor="${anchor}"${ls}${f}>${escXml(text)}</text>`;
}

/**
 * Generates a standalone, resolution-independent SVG vector overlay mirroring drawOverlay() 1:1.
 */
export function buildOverlaySvg({
  segments, rows, ends, title, meta, size, scrim, ink, content = 'full', profile = 'off', side = 'right', elevation = null,
}) {
  const pen = PENS[ink] || PENS[DEFAULT_INK];
  const preset = presetOf(size);
  const box = layout(preset.width, preset.height, side);
  const bare = content === 'track';

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) return '';
  const defs = [];
  const body = [];
  const shadowAttr = pen.shadow ? 'url(#ov-shadow)' : '';

  if (pen.shadow) {
    const shadowColor = splitSvgColor(pen.shadow);
    const floodOpacity = shadowColor.opacity !== null ? shadowColor.opacity : '1';
    defs.push(
      '<filter id="ov-shadow" x="-20%" y="-20%" width="140%" height="140%">'
      + `<feDropShadow dx="0" dy="2" stdDeviation="5" flood-color="${escXml(shadowColor.color)}" flood-opacity="${escXml(floodOpacity)}"/>`
      + '</filter>',
    );
  }

  // 1. Soft wash backing with feathered corners
  if (!bare && scrim && scrim !== 'none') {
    const { width, height } = box;
    if (box.row) {
      defs.push(
        `<linearGradient id="ov-wash" x1="0" y1="${num(height * 0.5)}" x2="0" y2="${num(height)}" gradientUnits="userSpaceOnUse">`
        + svgStop('0%', pen.wash[0])
        + svgStop('45%', pen.wash[1])
        + svgStop('100%', pen.wash[2])
        + '</linearGradient>',
        `<linearGradient id="ov-fade-x" x1="0" y1="0" x2="${num(width)}" y2="0" gradientUnits="userSpaceOnUse">`
        + '<stop offset="0%" stop-color="#000"/>'
        + '<stop offset="8%" stop-color="#fff"/>'
        + '<stop offset="92%" stop-color="#fff"/>'
        + '<stop offset="100%" stop-color="#000"/>'
        + '</linearGradient>',
        `<mask id="ov-wash-mask"><rect x="0" y="0" width="${num(width)}" height="${num(height)}" fill="url(#ov-fade-x)"/></mask>`,
      );
    } else {
      const gx1 = box.side === 'left' ? num(width * 0.52) : num(width * 0.48);
      const gx2 = box.side === 'left' ? 0 : num(width);
      defs.push(
        `<linearGradient id="ov-wash" x1="${gx1}" y1="0" x2="${gx2}" y2="0" gradientUnits="userSpaceOnUse">`
        + svgStop('0%', pen.wash[0])
        + svgStop('45%', pen.wash[1])
        + svgStop('100%', pen.wash[2])
        + '</linearGradient>',
        `<linearGradient id="ov-fade-y" x1="0" y1="0" x2="0" y2="${num(height)}" gradientUnits="userSpaceOnUse">`
        + '<stop offset="0%" stop-color="#000"/>'
        + '<stop offset="14%" stop-color="#fff"/>'
        + '<stop offset="86%" stop-color="#fff"/>'
        + '<stop offset="100%" stop-color="#000"/>'
        + '</linearGradient>',
        `<mask id="ov-wash-mask"><rect x="0" y="0" width="${num(width)}" height="${num(height)}" fill="url(#ov-fade-y)"/></mask>`,
      );
    }
    body.push(`<rect x="0" y="0" width="${num(width)}" height="${num(height)}" fill="url(#ov-wash)" mask="url(#ov-wash-mask)"/>`);
  }

  // 2. Portrait / square top heading (right or left aligned)
  if (!bare && !box.row && (title || meta)) {
    const isLeft = box.side === 'left';
    const hSize = Math.round(28 * box.fit);
    const metaSize = Math.round(18 * box.fit);
    const accentW = 6;
    const accentGap = 14;
    const edge = box.textX;
    const textEdge = isLeft ? edge + accentW + accentGap : edge - accentW - accentGap;
    const anchor = isLeft ? 'start' : 'end';
    const maxWidth = Math.max(240, box.width * 0.58);
    const top = box.height * 0.064;
    if (pen.accent) {
      body.push(`<rect x="${num(isLeft ? edge : edge - accentW)}" y="${num(top - hSize * 0.78)}" width="${accentW}" height="${num(hSize * 0.92)}" rx="2" fill="${escXml(pen.accent)}"/>`);
    }
    if (title) {
      mctx.font = `700 ${hSize}px ${FONT}`;
      setTracking(mctx, -hSize * 0.02);
      const shownTitle = ellipsize(mctx, title, maxWidth);
      setTracking(mctx, 0);
      body.push(svgText(textEdge, top, shownTitle, { size: hSize, weight: 700, fill: pen.text, anchor, filter: shadowAttr, tracking: -hSize * 0.02 }));
    }
    if (meta) {
      mctx.font = `500 ${metaSize}px ${FONT}`;
      setTracking(mctx, metaSize * 0.02);
      const shownMeta = ellipsize(mctx, meta, maxWidth);
      setTracking(mctx, 0);
      body.push(svgText(edge, top + hSize * 1.05, shownMeta, { size: metaSize, weight: 500, fill: pen.faint, anchor, filter: shadowAttr, tracking: metaSize * 0.02 }));
    }
  }

  // 3. Elevation silhouette
  const trackBox = { ...(bare ? bareTrackBox(box) : box.track) };
  const silPoints = profile === 'ele' ? silhouettePoints(elevation) : [];
  let reserveLandscapeRight = 0;
  if (silPoints.length >= 2) {
    const band = silhouetteBand(box, trackBox, bare);
    if (box.row && !bare) {
      reserveLandscapeRight = (band.right - band.left) + box.width * 0.03;
    } else {
      trackBox.bottom = Math.min(trackBox.bottom, band.top - box.height * 0.03);
    }
    let min = Infinity;
    let max = -Infinity;
    let peak = silPoints[0];
    for (const pt of silPoints) {
      if (pt.ele < min) min = pt.ele;
      if (pt.ele > max) { max = pt.ele; peak = pt; }
    }
    const total = silPoints[silPoints.length - 1].along || 1;
    const height = band.bottom - band.top;
    const rise = Math.max(max - min, 1);
    const xOf = (along) => band.left + (along / total) * (band.right - band.left);
    const usable = height * Math.min(1, Math.max(0.25, rise / 300));
    const yOf = (ele) => band.bottom - ((ele - min) / rise) * usable;

    defs.push(
      `<linearGradient id="ov-ele-fill" x1="0" y1="${num(band.top)}" x2="0" y2="${num(band.bottom)}" gradientUnits="userSpaceOnUse">`
      + svgStop('0%', pen.silhouette[0])
      + svgStop('100%', pen.silhouette[1])
      + '</linearGradient>',
    );
    const lineCoords = silPoints.map((pt) => [xOf(pt.along), yOf(pt.ele)]);
    const strokeD = svgPathData(lineCoords, 0, lineCoords.length - 1);
    const areaD = `M${num(lineCoords[0][0])} ${num(band.bottom)}L${strokeD.slice(1)}L${num(xOf(total))} ${num(band.bottom)}Z`;
    body.push(
      '<g id="elevation-silhouette">'
      + `<path d="${areaD}" fill="url(#ov-ele-fill)"/>`
      + `<path d="${strokeD}" fill="none" ${svgColorAttrs('stroke', 'stroke-opacity', pen.text)} stroke-width="4" stroke-linecap="round" stroke-linejoin="round"${shadowAttr ? ` filter="${shadowAttr}"` : ''}/>`
      + (pen.accent ? `<circle cx="${num(xOf(peak.along))}" cy="${num(yOf(peak.ele))}" r="6" ${svgColorAttrs('fill', 'fill-opacity', pen.accent)}/>` : '')
      + '</g>',
    );
  }

  // 4. Vector track & endpoints
  const fullLines = segments.filter((line) => line.length > 0);
  const lines = fullLines.map(decimate);
  let minEle = Infinity;
  let maxEle = -Infinity;
  for (const line of fullLines) {
    for (const p of line) {
      if (!Number.isFinite(p.ele)) continue;
      if (p.ele < minEle) minEle = p.ele;
      if (p.ele > maxEle) maxEle = p.ele;
    }
  }
  const flat = !Number.isFinite(minEle) || !Number.isFinite(maxEle);

  if (lines.length > 0) {
    const to = projector(fullLines, trackBox);
    const placed = lines
      .map((line) => simplifyPath(line.map((p) => ({ ...p, xy: to(p) }))))
      .filter((line) => line.length > 0);
    const routeParts = [];
    if (pen.routeStyle === 'swiss') {
      const swissCasing = svgColorAttrs('stroke', 'stroke-opacity', 'rgba(255, 255, 255, 0.92)');
      for (const line of placed) {
        const pts = line.map((p) => p.xy);
        if (pts.length <= 1) continue;
        const d = svgPathData(pts, 0, pts.length - 1);
        routeParts.push(`<path d="${d}" fill="none" ${swissCasing} stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>`);
        routeParts.push(`<path d="${d}" fill="none" stroke="#df2b1d" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`);
      }
    } else {
      const casingAttrs = svgColorAttrs('stroke', 'stroke-opacity', pen.casing || 'rgba(255, 255, 255, 0.34)');
      const span = maxEle - minEle;
      const bandOf = (p) => (flat || p.ele === undefined || span <= 0 ? 0 : Math.round(((p.ele - minEle) / span) * BANDS));
      for (const line of placed) {
        const pts = line.map((p) => p.xy);
        if (pts.length <= 1) continue;
        routeParts.push(`<path d="${svgPathData(pts, 0, pts.length - 1)}" fill="none" ${casingAttrs} stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>`);
        let start = 0;
        let band = bandOf(line[0]);
        for (let i = 1; i < line.length; i += 1) {
          const next = bandOf(line[i]);
          if (next === band) continue;
          const color = flat ? (pen.startColor || '#38d39f') : ramp(band / BANDS);
          routeParts.push(`<path d="${svgPathData(pts, start, i)}" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`);
          start = i - 1;
          band = next;
        }
        const tailColor = flat ? (pen.startColor || '#38d39f') : ramp(band / BANDS);
        routeParts.push(`<path d="${svgPathData(pts, start, pts.length - 1)}" fill="none" stroke="${tailColor}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`);
      }
    }

    if (ends && placed.length > 0) {
      const firstLine = placed[0].map((p) => p.xy);
      const lastLine = placed[placed.length - 1].map((p) => p.xy);
      const [startPt, endPt] = separate(badgeAt(firstLine, false), badgeAt(lastLine, true), 34);
      const ring = escXml(pen.badgeRing || '#ffffff');
      routeParts.push(`<circle cx="${num(startPt[0])}" cy="${num(startPt[1])}" r="11" fill="${escXml(pen.startColor || '#38d39f')}" stroke="${ring}" stroke-width="4"/>`);
      routeParts.push(`<circle cx="${num(endPt[0])}" cy="${num(endPt[1])}" r="11" fill="${escXml(pen.endColor || '#ff6b3d')}" stroke="${ring}" stroke-width="4"/>`);
    }
    body.push(`<g id="track-route">${routeParts.join('')}</g>`);
  }

  // 5. Typography metrics
  if (!bare && rows && rows.length > 0) {
    const textParts = [];
    const emitRightPair = (row, sizeVal, unitSizeVal, baseline, textX, weight) => {
      mctx.font = `${weight} ${sizeVal}px ${FONT}`;
      setTracking(mctx, -sizeVal * 0.025);
      const wide = mctx.measureText(row.value).width;
      setTracking(mctx, 0);
      const gap = row.unit ? sizeVal * 0.12 : 0;
      mctx.font = `600 ${unitSizeVal}px ${FONT}`;
      const narrow = row.unit ? mctx.measureText(row.unit).width : 0;
      const left = textX - wide - gap - narrow;
      textParts.push(svgText(left, baseline, row.value, { size: sizeVal, weight, fill: pen.text, filter: shadowAttr, tracking: -sizeVal * 0.025 }));
      if (row.unit) {
        textParts.push(svgText(left + wide + gap, baseline, row.unit, { size: unitSizeVal, weight: 600, fill: pen.label, filter: shadowAttr }));
      }
    };
    const emitLeftPair = (row, sizeVal, unitSizeVal, baseline, x, weight) => {
      mctx.font = `${weight} ${sizeVal}px ${FONT}`;
      setTracking(mctx, -sizeVal * 0.025);
      const wide = mctx.measureText(row.value).width;
      setTracking(mctx, 0);
      const gap = row.unit ? sizeVal * 0.12 : 0;
      textParts.push(svgText(x, baseline, row.value, { size: sizeVal, weight, fill: pen.text, filter: shadowAttr, tracking: -sizeVal * 0.025 }));
      if (row.unit) {
        textParts.push(svgText(x + wide + gap, baseline, row.unit, { size: unitSizeVal, weight: 600, fill: pen.label, filter: shadowAttr }));
      }
    };

    if (!box.row) {
      const { rule, textX, columnTop, columnBottom, fit } = box;
      const isLeft = box.side === 'left';
      const availWidth = Math.max(120, Math.abs(textX - rule));
      const span = columnBottom - columnTop;
      const slot = span / Math.max(rows.length, 3);
      const startY = columnTop + (span - slot * rows.length) * 0.35;
      rows.forEach((row, i) => {
        const big = i === 0;
        const baseSize = (big ? 80 : 48) * fit;
        const baseUnit = (big ? 30 : 22) * fit;
        const weight = big ? 800 : 700;
        const measured = widthOf(mctx, row, baseSize, baseUnit, weight);
        const shrink = measured > availWidth ? availWidth / measured : 1;
        const fSize = Math.floor(baseSize * shrink);
        const uSize = Math.floor(baseUnit * shrink);
        const lSize = Math.round((big ? 22 : 20) * fit);
        const top = startY + slot * i;
        textParts.push(svgText(textX, top + lSize, row.label, {
          size: lSize, weight: 500, fill: pen.label, anchor: isLeft ? 'start' : 'end', filter: shadowAttr, tracking: labelTracking(row.label, lSize),
        }));
        if (isLeft) emitLeftPair(row, fSize, uSize, top + lSize + fSize * 0.96, textX, weight);
        else emitRightPair(row, fSize, uSize, top + lSize + fSize * 0.96, textX, weight);
      });
    } else {
      const { pad, footerBottom, titleSize, metaSize, distanceSize, unitSize, valueSize, cellLabelSize } = box;
      const maxRight = box.width - pad - reserveLandscapeRight;
      const availWidth = Math.max(240, maxRight - pad);
      const labelOffset = cellLabelSize * 1.45;
      const valueBaseline = footerBottom - labelOffset;
      const titleBaseline = valueBaseline - distanceSize * 0.96;

      if (title || meta) {
        const accentW = 6;
        const accentGap = 14;
        let cursorX = pad;
        if (pen.accent) {
          textParts.push(`<rect x="${num(cursorX)}" y="${num(titleBaseline - titleSize * 0.78)}" width="${accentW}" height="${num(titleSize * 0.9)}" rx="2" fill="${escXml(pen.accent)}"/>`);
          cursorX += accentW + accentGap;
        }
        if (title) {
          mctx.font = `700 ${titleSize}px ${FONT}`;
          setTracking(mctx, -titleSize * 0.02);
          const maxTitleW = meta ? availWidth * 0.65 : availWidth - (cursorX - pad);
          const shownTitle = ellipsize(mctx, title, maxTitleW);
          textParts.push(svgText(cursorX, titleBaseline, shownTitle, { size: titleSize, weight: 700, fill: pen.text, filter: shadowAttr, tracking: -titleSize * 0.02 }));
          cursorX += mctx.measureText(shownTitle).width + 18;
          setTracking(mctx, 0);
        }
        if (meta && cursorX < maxRight - 40) {
          mctx.font = `500 ${metaSize}px ${FONT}`;
          setTracking(mctx, metaSize * 0.02);
          const shownMeta = ellipsize(mctx, meta, maxRight - cursorX);
          setTracking(mctx, 0);
          textParts.push(svgText(cursorX, titleBaseline, shownMeta, { size: metaSize, weight: 500, fill: pen.faint, filter: shadowAttr, tracking: metaSize * 0.02 }));
        }
      }

      const [head, ...rest] = rows;
      let headSize = distanceSize;
      let headUnit = unitSize;
      const maxHeadW = rest.length > 0 ? availWidth * 0.44 : availWidth;
      const measuredHead = widthOf(mctx, head, headSize, headUnit, 800);
      if (measuredHead > maxHeadW) {
        const s = maxHeadW / measuredHead;
        headSize = Math.floor(headSize * s);
        headUnit = Math.floor(headUnit * s);
      }
      emitLeftPair(head, headSize, headUnit, valueBaseline, pad, 800);

      if (rest.length > 0) {
        const headActualW = widthOf(mctx, head, headSize, headUnit, 800);
        const metricsStart = pad + headActualW + Math.round(box.width * 0.038);
        const metricsRoom = Math.max(120, maxRight - metricsStart);
        const gap = Math.round(box.width * 0.028);
        let subSize = valueSize;
        let subUnit = Math.round(valueSize * 0.52);
        const rawTotal = rest.reduce((acc, row) => {
          mctx.font = `500 ${cellLabelSize}px ${FONT}`;
          const lw = mctx.measureText(row.label).width;
          const vw = widthOf(mctx, row, subSize, subUnit, 700);
          return acc + Math.max(lw, vw);
        }, 0) + gap * (rest.length - 1);
        if (rawTotal > metricsRoom) {
          const s = metricsRoom / rawTotal;
          subSize = Math.max(20, Math.floor(subSize * s));
          subUnit = Math.max(12, Math.floor(subUnit * s));
        }

        let x = metricsStart;
        rest.forEach((row) => {
          const vw = widthOf(mctx, row, subSize, subUnit, 700);
          mctx.font = `500 ${cellLabelSize}px ${FONT}`;
          const lw = mctx.measureText(row.label).width;
          emitLeftPair(row, subSize, subUnit, valueBaseline, x, 700);
          textParts.push(svgText(x, valueBaseline + labelOffset, row.label, { size: cellLabelSize, weight: 500, fill: pen.label, filter: shadowAttr, tracking: labelTracking(row.label, cellLabelSize) }));
          x += Math.max(vw, lw) + gap;
        });
      }
    }
    body.push(`<g id="overlay-metrics">${textParts.join('')}</g>`);
  }

  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + `<svg xmlns="http://www.w3.org/2000/svg" width="${num(box.width)}" height="${num(box.height)}" viewBox="0 0 ${num(box.width)} ${num(box.height)}">`
    + (defs.length > 0 ? `<defs>${defs.join('')}</defs>` : '')
    + body.join('')
    + '</svg>';
}
