// What the profile above the map is made of: how much the route climbs, and which stretches are steep.
//
// Recorded heights are noisy. A flat city ride that never leaves a 50 m band still adds up to a thousand
// metres of "climbing" if every wobble counts, so two filters stand between the file and the number on
// screen: a short moving average, and a switch that only commits a climb once the track has turned back
// by a threshold. Both are deliberately conservative constants, not preferences.

const SMOOTH_WINDOW = 5; // points averaged together, about 5 samples wide at the head and tail
const GAIN_THRESHOLD = 10; // metres of reversal before a climb is believed
const STEP = 25; // metres between gradient samples
const MIN_RUN = 200; // a stretch shorter than this is folded into the neighbour it sits in
const FLAT = 0.03; // |slope| below this is level
const STEEP = 0.10; // slope at or beyond this is steep
const CROSS_SEGMENT_BREAK_ELE = 25; // vertical jump across track segments treated as discontinuity
const STEP_JUMP_MIN_ELE = 50; // vertical jump inside one segment to suspect anomaly
const STEP_JUMP_MIN_GRADE = 1.2; // >120% grade over short distance
const SPIKE_MAX_POINTS = 5;
const SPIKE_MAX_SPAN_METERS = 150;
const SPIKE_RETURN_ELE = 30;
const SPIKE_RETURN_RATIO = 0.7;

/** @typedef {import('./types.js?v=f794fad3').ElevationSample} ElevationSample */
/** @typedef {import('./types.js?v=f794fad3').ProfileData} ProfileData */
/** @typedef {import('./types.js?v=f794fad3').GroundCell} GroundCell */

/**
 * The gradient the colour scale is full at.
 *
 * Fixed rather than taken from the file on purpose: a scale that stretches to whatever the route happens
 * to contain paints a 4 % towpath as fiercely as a 25 % wall, and two profiles side by side stop being
 * comparable. 25 % is where a road stops being a road -- above it the colour simply stays at the end of the
 * scale, which is honest about what the eye is being shown.
 */
export const SLOPE_FULL = 0.25;

/** Moving average over `window` samples, shrinking at the ends instead of padding with zeros. */
/** @param {number[]} values @returns {number[]} */
export function smooth(values, window = SMOOTH_WINDOW) {
  const n = values.length;
  if (n === 0) return [];
  const half = Math.floor(window / 2);
  const out = new Array(n);
  if (half <= 0) {
    for (let i = 0; i < n; i += 1) out[i] = values[i];
    return out;
  }
  const prefix = new Float64Array(n + 1);
  let hasNonFinite = false;
  for (let i = 0; i < n; i += 1) {
    const v = values[i];
    if (!Number.isFinite(v)) { hasNonFinite = true; break; }
    prefix[i + 1] = prefix[i] + v;
  }
  if (hasNonFinite) {
    for (let i = 0; i < n; i += 1) {
      const from = i > half ? i - half : 0;
      const to = i + half + 1 < n ? i + half + 1 : n;
      let sum = 0;
      for (let j = from; j < to; j += 1) sum += values[j];
      out[i] = sum / (to - from);
    }
    return out;
  }
  for (let i = 0; i < n; i += 1) {
    const from = i > half ? i - half : 0;
    const to = i + half + 1 < n ? i + half + 1 : n;
    out[i] = (prefix[to] - prefix[from]) / (to - from);
  }
  return out;
}

/**
 * Ascent and descent, counting only reversals of at least `threshold` metres.
 *
 * Walking forward from a committed point, the highest point seen is remembered; the climb to it is only
 * added once the track has fallen `threshold` metres below it, which is what tells a hill from a wobble.
 */
/** @param {number[]} values @returns {{ ascent: number, descent: number }} */
export function elevationGain(values, threshold = GAIN_THRESHOLD) {
  if (values.length < 2) return { ascent: 0, descent: 0 };
  let ascent = 0;
  let descent = 0;
  let committed = values[0];
  let peak = values[0];
  let valley = values[0];
  let rising = true;
  for (let i = 1; i < values.length; i += 1) {
    const value = values[i];
    if (rising) {
      if (value > peak) peak = value;
      else if (peak - value >= threshold) {
        ascent += peak - committed;
        committed = peak;
        rising = false;
        valley = value;
      }
    } else if (value < valley) valley = value;
    else if (value - valley >= threshold) {
      descent += committed - valley;
      committed = valley;
      rising = true;
      peak = value;
    }
  }
  // A recording can stop on the climb or descent. The final extremum never reversed, but it is still
  // ground the walker covered: a route that only climbs must not report zero ascent.
  if (rising) ascent += Math.max(0, peak - committed);
  else descent += Math.max(0, committed - valley);
  return { ascent, descent };
}

/** Unfiltered cumulative changes, kept only to explain how much noise the displayed ascent removed. */
export function rawElevationGain(values) {
  let ascent = 0;
  let descent = 0;
  for (let i = 1; i < values.length; i += 1) {
    const change = values[i] - values[i - 1];
    if (change > 0) ascent += change;
    else descent -= change;
  }
  return { ascent, descent };
}

/** The same route, put down at even distances so a slope can be read over a fixed run of ground. */
function resample(samples, step) {
  const start = samples[0].along;
  const total = samples[samples.length - 1].along;
  const out = [];
  let cursor = 0;
  for (let distance = start; distance <= total; distance += step) {
    while (cursor < samples.length - 2 && samples[cursor + 1].along < distance) cursor += 1;
    const a = samples[cursor];
    const b = samples[cursor + 1] || a;
    const span = b.along - a.along;
    const t = span > 0 ? Math.min(1, Math.max(0, (distance - a.along) / span)) : 0;
    out.push({ along: distance, ele: a.ele + (b.ele - a.ele) * t });
  }
  if (out.length > 0 && out[out.length - 1].along < total) {
    out.push({ along: total, ele: samples[samples.length - 1].ele });
  }
  return out;
}

function sameSegment(a, b) {
  return a.segmentIndex === undefined || b.segmentIndex === undefined || a.segmentIndex === b.segmentIndex;
}

function medianOf(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
}

/**
 * @template {{ along: number, ele: number, segmentIndex?: number }} T
 * @param {T[]} samples
 * @returns {{ cleaned: T[], spikeCount: number }}
 */
function cleanElevationSpikesWithStats(samples) {
  if (!Array.isArray(samples) || samples.length < 3) {
    return { cleaned: Array.isArray(samples) ? [...samples] : [], spikeCount: 0 };
  }
  const working = [...samples];
  let spikeCount = 0;

  // Fix barometer cold-start / shutdown spikes at the first and last point of each segment.
  let segStart = 0;
  while (segStart < working.length) {
    let segEnd = segStart;
    while (segEnd + 1 < working.length && sameSegment(working[segEnd], working[segEnd + 1])) {
      segEnd += 1;
    }
    if (segEnd - segStart >= 2) {
      const headNeighbors = [];
      for (let k = segStart + 1; k <= Math.min(segEnd, segStart + 4); k += 1) {
        headNeighbors.push(working[k].ele);
      }
      const headMed = medianOf(headNeighbors);
      const headSpan = working[segStart + 1].along - working[segStart].along;
      const headJump = Math.abs(working[segStart].ele - headMed);
      if ((headJump >= STEP_JUMP_MIN_ELE && headSpan <= SPIKE_MAX_SPAN_METERS)
        || (working[segStart].ele === 0 && Math.abs(headMed) >= STEP_JUMP_MIN_ELE)) {
        working[segStart] = { ...working[segStart], ele: headMed };
        spikeCount += 1;
      }

      const tailNeighbors = [];
      for (let k = Math.max(segStart, segEnd - 4); k < segEnd; k += 1) {
        tailNeighbors.push(working[k].ele);
      }
      const tailMed = medianOf(tailNeighbors);
      const tailSpan = working[segEnd].along - working[segEnd - 1].along;
      const tailJump = Math.abs(working[segEnd].ele - tailMed);
      if ((tailJump >= STEP_JUMP_MIN_ELE && tailSpan <= SPIKE_MAX_SPAN_METERS)
        || (working[segEnd].ele === 0 && Math.abs(tailMed) >= STEP_JUMP_MIN_ELE)) {
        working[segEnd] = { ...working[segEnd], ele: tailMed };
        spikeCount += 1;
      }
    }
    segStart = segEnd + 1;
  }

  const out = [working[0]];
  let lastGoodIndex = 0;
  for (let i = 1; i < working.length; i += 1) {
    const curr = working[i];
    if (!sameSegment(working[i - 1], curr)) {
      out.push(curr);
      lastGoodIndex = out.length - 1;
      continue;
    }
    const base = out[lastGoodIndex];
    const da = Math.max(curr.along - base.along, 1);
    const de = curr.ele - base.ele;
    if (Math.abs(de) >= STEP_JUMP_MIN_ELE && Math.abs(de) / da > STEP_JUMP_MIN_GRADE) {
      let recover = -1;
      const maxK = Math.min(working.length - 1, i + SPIKE_MAX_POINTS);
      for (let k = i + 1; k <= maxK; k += 1) {
        if (!sameSegment(curr, working[k])) break;
        if (working[k].along - curr.along > SPIKE_MAX_SPAN_METERS) break;
        const diff = Math.abs(working[k].ele - base.ele);
        if (diff <= SPIKE_RETURN_ELE || diff <= Math.abs(de) * (1 - SPIKE_RETURN_RATIO)) {
          recover = k;
          break;
        }
      }
      if (recover > i) {
        spikeCount += 1;
        const end = working[recover];
        const span = end.along - base.along;
        for (let m = i; m < recover; m += 1) {
          const t = span > 0 ? Math.min(1, Math.max(0, (working[m].along - base.along) / span)) : 0;
          out.push({ ...working[m], ele: base.ele + (end.ele - base.ele) * t });
        }
        i = recover - 1;
        continue;
      }
    }
    out.push(curr);
    lastGoodIndex = out.length - 1;
  }
  return { cleaned: out, spikeCount };
}

/**
 * Replaces isolated short-distance elevation spikes inside a segment by interpolating between the last
 * plausible sample and the returning baseline. Persistent step jumps are left intact for break splitting.
 * @template {{ along: number, ele: number, segmentIndex?: number }} T
 * @param {T[]} samples
 * @returns {T[]}
 */
export function cleanElevationSpikes(samples) {
  return cleanElevationSpikesWithStats(samples).cleaned;
}

/**
 * Cleans isolated spikes and splits elevation samples at cross-segment or vertical step-jump discontinuities.
 * @template {{ along: number, ele: number, segmentIndex?: number }} T
 * @param {T[]} samples
 * @returns {{ cleaned: T[], segments: T[][], breaks: import('./types.js?v=f794fad3').ProfileBreak[], spikeCount: number }}
 */
export function splitProfileSegments(samples) {
  if (!Array.isArray(samples) || samples.length === 0) {
    return { cleaned: [], segments: [], breaks: [], spikeCount: 0 };
  }
  const { cleaned, spikeCount } = cleanElevationSpikesWithStats(samples);
  /** @type {T[][]} */
  const segments = [];
  /** @type {import('./types.js?v=f794fad3').ProfileBreak[]} */
  const breaks = [];
  let current = [cleaned[0]];
  for (let i = 1; i < cleaned.length; i += 1) {
    const prev = cleaned[i - 1];
    const curr = cleaned[i];
    const cross = !sameSegment(prev, curr);
    const da = curr.along - prev.along;
    const de = curr.ele - prev.ele;
    const isCrossBreak = cross && Math.abs(de) >= CROSS_SEGMENT_BREAK_ELE;
    const isStepBreak = !cross && Math.abs(de) >= STEP_JUMP_MIN_ELE
      && Math.abs(de) / Math.max(da, 1) > STEP_JUMP_MIN_GRADE;
    if (isCrossBreak || isStepBreak) {
      segments.push(current);
      breaks.push({
        fromAlong: prev.along,
        toAlong: curr.along,
        fromEle: prev.ele,
        toEle: curr.ele,
      });
      current = [curr];
    } else {
      current.push(curr);
    }
  }
  segments.push(current);
  return { cleaned, segments, breaks, spikeCount };
}

/**
 * Keep the shape of a profile while bounding its SVG to the pixels that can show it. Each one-pixel column
 * contributes its lowest and highest samples, so spikes survive; consecutive columns stay in route order.
 */
export function seriesSamples(samples, width, readValue) {
  if (samples.length <= width * 2 + 2) return samples;
  const start = samples[0].along;
  const span = (samples[samples.length - 1].along - start) || 1;
  const buckets = new Array(width);
  for (let i = 0; i < samples.length; i += 1) {
    const bucket = Math.min(width - 1, Math.max(0, Math.floor(((samples[i].along - start) / span) * width)));
    const current = buckets[bucket];
    if (!current) {
      buckets[bucket] = { low: i, high: i };
    } else {
      const value = readValue(samples[i]);
      if (value < readValue(samples[current.low])) current.low = i;
      if (value > readValue(samples[current.high])) current.high = i;
    }
  }

  const kept = new Set([0, samples.length - 1]);
  for (const bucket of buckets) {
    if (!bucket) continue;
    kept.add(bucket.low);
    kept.add(bucket.high);
  }
  return [...kept].sort((a, b) => a - b).map((index) => samples[index]);
}

export function profileSamples(samples, width = 600) {
  return seriesSamples(samples, width, (sample) => sample.ele);
}

/** Slices a sorted elevation curve to [fromMeters, toMeters], interpolating endpoints. */
/** @param {Array<{ along: number, ele: number }>} points @param {number} fromMeters @param {number} toMeters */
export function sliceCurveByDistance(points, fromMeters, toMeters) {
  if (!Array.isArray(points) || points.length < 2) return [];
  const firstAlong = points[0].along;
  const lastAlong = points[points.length - 1].along;
  const from = Math.max(firstAlong, Number(fromMeters));
  const to = Math.min(lastAlong, Number(toMeters));
  if (!(to > from)) return [];

  const findIndex = (target) => {
    let low = 0;
    let high = points.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (points[middle].along <= target) low = middle;
      else high = middle - 1;
    }
    return low;
  };

  const interpolateAt = (target, low) => {
    const a = points[low];
    if (Math.abs(a.along - target) <= 1e-6 || low >= points.length - 1) {
      return { along: target, ele: a.ele };
    }
    const b = points[low + 1];
    const span = b.along - a.along;
    const ratio = span > 0 ? Math.min(1, Math.max(0, (target - a.along) / span)) : 0;
    return { along: target, ele: a.ele + (b.ele - a.ele) * ratio };
  };

  const fromIdx = findIndex(from);
  const toIdx = findIndex(to);
  const sliced = [interpolateAt(from, fromIdx)];
  const fromCut = from + 1e-6;
  const toCut = to - 1e-6;
  for (let i = fromIdx; i <= toIdx; i += 1) {
    const point = points[i];
    if (point.along > fromCut && point.along < toCut) {
      sliced.push({ along: point.along, ele: point.ele });
    }
  }
  sliced.push(interpolateAt(to, toIdx));
  return sliced;
}

/** @returns {GroundCell['grade']} */
function gradeOf(slope) {
  if (Math.abs(slope) < FLAT) return 'flat';
  if (slope >= STEEP) return 'steepUp';
  if (slope >= FLAT) return 'up';
  if (slope <= -STEEP) return 'steepDown';
  return 'down';
}

/**
 * The route cut into equal steps of ground, each carrying the gradient it was walked at.
 *
 * Every cell looks 50 m back and forward rather than at its own two ends, so a single noisy reading cannot
 * claim a cell; that is the same window the stretches have always been classified with, kept because it is
 * the one that held up against a route whose true gradient was known. The gradient is also what the fill
 * colour is drawn from, so the drawing gains detail without the classification losing any.
 */
function groundCells(samples, { step = STEP } = {}) {
  if (samples.length < 2) return [];
  const grid = resample(samples, step);
  const reach = Math.max(1, Math.round(50 / step));
  const raw = [];
  for (let i = 0; i < grid.length; i += 1) {
    const from = Math.max(0, i - reach);
    const to = Math.min(grid.length - 1, i + reach);
    const span = grid[to].along - grid[from].along;
    raw.push(span > 0 ? (grid[to].ele - grid[from].ele) / span : 0);
  }
  // A second pass, along the route rather than across it. The first window already steadies a single
  // reading, but neighbouring windows still disagree by a percent or two, and a percent or two of colour is
  // a stripe: the fill came out looking like a barcode until this was added. Averaging over five cells is
  // 225 m of ground, about the shortest run the legend would name anyway.
  const slopes = smooth(raw, 9);

  const cells = [];
  if (grid.length < 2) return cells;
  for (let i = 0; i < grid.length; i += 1) {
    const start = i === 0 ? grid[0].along : grid[i - 1].along;
    cells.push({ from: start, to: grid[i].along, slope: slopes[i], grade: gradeOf(slopes[i]) });
  }
  // The first cell would otherwise be zero-width; the last one runs to the end of the segment.
  if (cells.length) {
    cells[0].from = grid[0].along;
    cells[cells.length - 1].to = grid[grid.length - 1].along;
  }
  return cells;
}

/**
 * Contiguous stretches of one kind of ground.
 *
 * A slope per point is useless -- noise turns every sample into its own category -- so the route is first
 * laid out at 25 m intervals and each sample looks 50 m back and forward. Whatever survives that is then
 * tidied: a stretch shorter than 200 m is folded into the neighbour it sits in, because a 30 m "steep bit"
 * is a bump in the path, not a climb worth naming.
 */
/**
 * @template {{ along: number, ele: number, segmentIndex?: number }} T
 * @param {T[]} samples
 */
export function groundRuns(samples, { step = STEP, minRun = MIN_RUN } = {}) {
  const { segments } = splitProfileSegments(samples);
  const runs = [];
  for (const segment of segments) {
    if (segment.length < 2) continue;
    runs.push(...runsFrom(groundCells(segment, { step }), minRun));
  }
  return runs;
}

/** The stretches of one kind of ground, from cells that have already been laid out. */
export function runsFromCells(cells, minRun = MIN_RUN) {
  return runsFrom(cells, minRun);
}

/** The stretches of one kind of ground, from cells that have already been laid out. */
function runsFrom(cells, minRun = MIN_RUN) {
  const raw = [];
  for (const cell of cells) {
    const last = raw[raw.length - 1];
    if (last && last.grade === cell.grade) last.to = cell.to;
    else {
      // The new stretch starts exactly where the old one stopped: a gap of one sample would show up as a
      // strip of whatever is behind the profile.
      if (last) last.to = cell.from;
      raw.push({ grade: cell.grade, from: cell.from, to: cell.to });
    }
  }
  return tidy(raw, minRun);
}

/** Folds short runs into a neighbour, then joins neighbours that ended up the same kind. */
function tidy(runs, minRun) {
  const out = [];
  let leading = null;
  for (const source of runs) {
    const run = { ...source };
    if (leading) {
      run.from = leading.from;
      leading = null;
    }

    if (out.length === 0) {
      // A short first run has no previous neighbour; fold it into the following run instead.
      if (run.to - run.from < minRun) leading = run;
      else out.push(run);
      continue;
    }

    if (run.to - run.from < minRun) out[out.length - 1].to = run.to;
    else out.push(run);
  }
  if (leading) out.push(leading);

  const joined = [];
  for (const run of out) {
    const last = joined[joined.length - 1];
    if (last && last.grade === run.grade) last.to = run.to;
    else joined.push(run);
  }
  return joined;
}

/** Everything the profile and the summary need, from samples that carry a height. */
/** @param {ElevationSample[]} samples @returns {Omit<ProfileData, 'points'>} */
export function analyse(samples) {
  const { cleaned, segments, breaks, spikeCount } = splitProfileSegments(samples);
  let min = Infinity;
  let max = -Infinity;
  for (const sample of cleaned) {
    if (sample.ele < min) min = sample.ele;
    if (sample.ele > max) max = sample.ele;
  }
  const total = cleaned[cleaned.length - 1]?.along || 1;
  let ascent = 0;
  let descent = 0;
  let rawAscent = 0;
  let rawDescent = 0;
  const cells = [];
  const runs = [];
  for (const segment of segments) {
    if (segment.length < 2) continue;
    const eles = segment.map((sample) => sample.ele);
    const segGain = elevationGain(smooth(eles));
    const segRawGain = rawElevationGain(eles);
    ascent += segGain.ascent;
    descent += segGain.descent;
    rawAscent += segRawGain.ascent;
    rawDescent += segRawGain.descent;
    const segCells = groundCells(segment);
    cells.push(...segCells);
    runs.push(...runsFrom(segCells));
  }
  let breakAscent = 0;
  let breakDescent = 0;
  let breakAscentCount = 0;
  let breakDescentCount = 0;
  for (const brk of breaks) {
    const de = brk.toEle - brk.fromEle;
    if (de > 0) {
      breakAscent += de;
      breakAscentCount += 1;
    } else if (de < 0) {
      breakDescent -= de;
      breakDescentCount += 1;
    }
  }
  return {
    samples: cleaned,
    segments,
    breaks,
    spikeCount,
    breakAscent: Math.round(breakAscent),
    breakDescent: Math.round(breakDescent),
    breakAscentCount,
    breakDescentCount,
    min,
    max,
    total,
    ascent: Math.round(ascent),
    descent: Math.round(descent),
    rawAscent: Math.round(rawAscent),
    rawDescent: Math.round(rawDescent),
    cells,
    runs,
    steep: steepSummary(cells),
    slopeBins: slopeBins(cells),
  };
}

/**
 * How much of the route is steep, and the steepest ground on it.
 *
 * Both numbers come from the same smoothed cells the fill is coloured from, so "18 %" is a gradient the
 * picture shows somewhere rather than a peak the drawing has already averaged away. Eleven percent counts:
 * the threshold is where the legend has always stopped calling a climb gentle.
 */
function steepSummary(cells) {
  let metres = 0;
  let maxSlope = 0;
  for (const cell of cells) {
    const magnitude = Math.abs(cell.slope);
    if (magnitude > maxSlope) maxSlope = magnitude;
    if (magnitude >= STEEP) metres += cell.to - cell.from;
  }
  return { metres, maxSlope };
}

/** Vertical ascent/descent in the slope bands used by the grade-aware walking estimate. */
export function slopeBins(cells) {
  const bins = {
    flatUp: 0,
    gentleUp: 0,
    steepUp: 0,
    flatDown: 0,
    gentleDown: 0,
    steepDown: 0,
  };
  const toDegrees = 180 / Math.PI;
  for (const cell of cells) {
    const length = cell.to - cell.from;
    if (!(length > 0)) continue;
    const vertical = length * Math.abs(cell.slope);
    const angle = Math.atan(Math.abs(cell.slope)) * toDegrees;
    const direction = cell.slope >= 0 ? 'Up' : 'Down';
    const band = angle < 5 ? 'flat' : angle <= 12 ? 'gentle' : 'steep';
    bins[band + direction] += vertical;
  }
  return bins;
}

// The colour scale. One band, not two: the curve already says which way the ground goes, so the colour is
// free to say how much it costs, which is the thing the eye cannot measure from a stretched drawing. It
// runs from the blue that has always meant level, through green and yellow, to the red of a wall -- cold to
// warm, in one direction of the wheel, so neighbouring cells never meet at a seam.
/** @type {Array<[number, [number, number, number]]>} */
const SCALE_STOPS = [
  [0, [64, 128, 102]], // level: muted pine
  [0.04, [99, 145, 96]], // most of a real route lives between here and eight percent
  [0.08, [154, 156, 92]], // soft moss turning toward ochre
  [0.12, [196, 152, 66]], // warm amber
  [0.17, [206, 108, 54]], // the steep threshold: alpine ochre-orange
  [0.21, [202, 54, 42]], // walking pace: Swiss vermilion
  [SLOPE_FULL, [152, 32, 26]], // the end of the scale: deep alpine crimson
];

/** @returns {[number, number, number]} */
function mix(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

/** The colour for a gradient, straight from the scale above: `slope` is a ratio, not a percentage. */
export function slopeColor(slope) {
  const magnitude = Math.min(Math.abs(slope), SLOPE_FULL);
  let colour = SCALE_STOPS[SCALE_STOPS.length - 1][1];
  for (let i = 1; i < SCALE_STOPS.length; i += 1) {
    if (magnitude > SCALE_STOPS[i][0]) continue;
    const [toT, to] = SCALE_STOPS[i];
    const [fromT, from] = SCALE_STOPS[i - 1];
    colour = mix(from, to, (magnitude - fromT) / (toT - fromT));
    break;
  }
  return `rgb(${colour[0]},${colour[1]},${colour[2]})`;
}

/** The scale itself, as stops for a gradient strip: level at one end, the wall at the other. */
export function slopeScale() {
  /** @type {Array<[number, string]>} */
  const stops = [];
  for (const [slope, colour] of SCALE_STOPS) {
    stops.push([slope / SLOPE_FULL, `rgb(${colour[0]},${colour[1]},${colour[2]})`]);
  }
  return stops;
}
