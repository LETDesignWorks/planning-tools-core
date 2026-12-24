export const templates = {
  pickup: { headline: 'Delegate Pickup', arrow: 'none' },
  directions: { headline: 'This Way', arrow: 'right' },
  service: { headline: 'Meeting for Service', arrow: 'none' },
  hospitality: { headline: 'Hospitality', arrow: 'none' },
  parking: { headline: 'Parking', arrow: 'right' },
  custom: { headline: '', arrow: 'none' }
};

export const rotation = { right: 0, down: 90, left: 180, up: 270 };
export const normalize = value => value.trim().replace(/\s+/gu, ' ');

// The preview and printed sign use the same 1030 × 780 drawing. Measure in
// ems so layout is independent of screen size, zoom and printer resolution.
const width = 944;
const leading = 1.13;
function wrap(words, limit, measure) {
  const lines = [];
  let line = '';
  for (const word of words) {
    if (measure(word) > limit) return null;
    const next = line ? line + ' ' + word : word;
    if (measure(next) <= limit) {
      line = next;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function fit(text, measure, maxSize, height) {
  const words = text.split(' ');
  let size = Math.min(maxSize, Math.floor(height / leading));
  for (; size >= 32; size--) {
    const lines = wrap(words, width / size, measure);
    if (lines && lines.length * leading * size <= height) {
      return { lines, size, height: lines.length * leading * size };
    }
  }
  // Only split a long unbroken string when whole words can't fit legibly.
  const segmenter = typeof Intl.Segmenter === 'function' && new Intl.Segmenter();
  const chars = segmenter ? Array.from(segmenter.segment(text), item => item.segment) : Array.from(text);
  for (size = Math.min(maxSize, 64); size >= 1; size--) {
    const lines = [];
    let line = '';
    for (const char of chars) {
      if (line && measure(line + char) * size > width) {
        lines.push(line.trim());
        line = '';
      }
      line += char;
    }
    if (line.trim()) lines.push(line.trim());
    if (lines.length * leading * size <= height && lines.every(l => measure(l) * size <= width)) {
      return { lines, size, height: lines.length * leading * size };
    }
  }
  throw new Error('Sign text is too long');
}

export function layoutSign({ headline, details, arrow }, measure) {
  const top = 242;
  const bottom = arrow === 'none' ? 738 : 525;
  const available = bottom - top;
  const gap = details ? 20 : 0;
  const sub = details ? fit(details, measure(400), 68, available * .4) : null;
  const title = fit(headline, measure(700), 196, available - gap - (sub?.height || 0));
  const blocks = [];
  let y = top + (available - title.height - gap - (sub?.height || 0)) / 2;
  function place({ lines, size }, weight) {
    for (const text of lines) {
      blocks.push({ text, y: y + size * .9, size, weight });
      y += size * leading;
    }
  }
  place(title, 700);
  y += gap;
  if (sub) place(sub, 400);
  return blocks;
}
