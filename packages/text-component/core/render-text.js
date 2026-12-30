export const unitsPerEm = 1000;

const darkTajweedPalette = {
  '#00a650': '#2ecc71',
  '#006694': '#4db2e0',
  '#b4b4b4': '#8f99a6',
  '#00adef': '#44c8ff',
  '#c38a08': '#e3ad2c',
  '#f47216': '#ff8b3d',
  '#ec008c': '#ff52b5',
  '#8c0000': '#ff5e5e',
};

function isLightInk(color) {
  if (typeof color !== 'string') return false;
  let r, g, b;
  const rgb = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgb) {
    r = +rgb[1]; g = +rgb[2]; b = +rgb[3];
  } else {
    const hex = color.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    if (!hex) return false;
    r = parseInt(hex[1], 16); g = parseInt(hex[2], 16); b = parseInt(hex[3], 16);
  }
  return (0.299 * r + 0.587 * g + 0.114 * b) > 140;
}

function adaptDarkTajweed(ctx) {
  let proto = Object.getPrototypeOf(ctx);
  let desc;
  while (proto && !desc) {
    desc = Object.getOwnPropertyDescriptor(proto, 'fillStyle');
    proto = Object.getPrototypeOf(proto);
  }
  if (!desc?.get || !desc?.set) return;
  Object.defineProperty(ctx, 'fillStyle', {
    configurable: true,
    get() { return desc.get.call(this); },
    set(value) { desc.set.call(this, darkTajweedPalette[value] ?? value); },
  });
}

// Both the worker and the local fallback draw at the destination pixel density.
// Only the main thread needs to know where the browser places each canvas.
export function renderText({ shaper, plan: breakLines }, options, createCanvas) {
  const { size, color, pad, dpr } = options;
  const lines = [];
  let plan;
  // The renderer calls each factory after shaping, when positioned marks
  // (including the waqf) have their final ink bounds.
  const contextFor = (width, scale, index = 0, scaleX = 1) => (ascent, descent, measuredWidth) => {
    // Round the advance down to a CSS subpixel to avoid wrapping a full row.
    const advance = Math.floor((width || measuredWidth * scale) * 64) / 64;
    const pixels = Math.ceil(advance * dpr) + 2 * pad;
    const cssWidth = pad ? pixels / dpr : advance;
    const extraAbove = Math.max(0, Math.ceil((ascent * scale - 1.25 * size) * dpr) + 1);
    const baseline = 1.25 * size + extraAbove / dpr;
    const lineHeight = Math.ceil(1.8 * size * dpr);
    const height = Math.max(lineHeight + extraAbove, Math.ceil((baseline + descent * scale) * dpr) + 1);
    const last = !plan || index === plan.lines.length - 1;
    const extraBelow = last ? 0 : height - lineHeight - extraAbove;
    const canvas = createCanvas(pixels, height);
    const ctx = canvas.getContext('2d');
    ctx.scale(cssWidth ? pixels / cssWidth : dpr, dpr);
    ctx.translate(advance + pad / dpr, baseline);
    if (options.tajweed && isLightInk(color)) adaptDarkTajweed(ctx);
    ctx.fillStyle = color;
    ctx.scale(scale * scaleX, scale);
    // Round the shaped glyph bounds outwards in bitmap pixels.
    const clearTop = Math.floor((baseline - ascent * scale) * dpr);
    const clearBottom = height - Math.ceil((baseline + descent * scale) * dpr);
    lines.push({ canvas, advance, cssWidth, baseline, extraAbove, extraBelow, clearTop, clearBottom });
    return ctx;
  };

  plan = breakLines(options);
  // Tajweed may depend on words across a line break. Supply the same
  // context when drawing a replacement ending, without replanning it.
  if (options.preceding) {
    plan.lines.unshift(...options.preceding.map(line => ({ ...line, target: line.capacity })));
  }
  plan.policy = 'standard';
  const contexts = plan.lines.map((line, i) => {
    if (line.scaleX !== undefined) {
      const scale = size / unitsPerEm;
      return contextFor(line.capacity * scale, scale, i, line.scaleX);
    }
    const scale = size / unitsPerEm * Math.min(1, line.capacity / (line.width || 1));
    return contextFor(line.width * scale, scale, i);
  });
  if (contexts.length) {
    const advances = shaper.draw(plan.lines, options, contexts);
    plan.lines.forEach((line, i) => {
      delete line.target;
      line.renderedWidth = advances[i];
    });
  }
  return { plan, lines };
}
