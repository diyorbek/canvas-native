import { Buffer } from 'node:buffer';
import { statSync } from 'node:fs';
import { NAMED_COLORS_MAP, type RGBAColor } from './constants.ts';

export function stringToBuffer(text: string): BufferSource {
  const encoded = new TextEncoder().encode(text);
  const buffer = new Uint8Array(encoded.length + 1);
  buffer.set(encoded);
  return buffer.buffer as BufferSource;
}

export function parseColorString(str: string): RGBAColor {
  str = str.trim().toLowerCase();

  if (str.startsWith('#')) {
    let hex = str.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      hex = hex
        .split('')
        .map((c) => c + c)
        .join('');
    }
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) : 255;
    return [r, g, b, a];
  }

  if (str.at(-1) === ')') {
    return parseColorFunction(str) ?? [0, 0, 0, 255];
  }

  if (Object.hasOwn(NAMED_COLORS_MAP, str)) {
    return NAMED_COLORS_MAP[str];
  }

  return [0, 0, 0, 255];
}

type ColorComponent = { value: number; unit: string };

const COLOR_COMPONENT_REGEX =
  /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg|grad|rad|turn)?$/;

function parseColorComponent(token: string): ColorComponent | null {
  if (token === 'none') return { value: 0, unit: '' };

  const match = token.match(COLOR_COMPONENT_REGEX);
  if (!match) return null;

  return { value: parseFloat(match[1]), unit: match[2] ?? '' };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function toFraction(
  { value, unit }: ColorComponent,
  numberRange: number,
): number | null {
  if (unit === '%') return clamp(value / 100, 0, 1);
  if (unit === '') return clamp(value / numberRange, 0, 1);
  return null;
}

function toDegrees({ value, unit }: ColorComponent): number | null {
  switch (unit) {
    case '':
    case 'deg':
      return value;
    case 'grad':
      return value * 0.9;
    case 'rad':
      return (value * 180) / Math.PI;
    case 'turn':
      return value * 360;
    default:
      return null;
  }
}

function hslToRgb(
  hue: number,
  saturation: number,
  lightness: number,
): [r: number, g: number, b: number] {
  const h = ((hue % 360) + 360) % 360;
  const a = saturation * Math.min(lightness, 1 - lightness);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    return lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };

  return [channel(0), channel(8), channel(4)];
}

function parseColorFunction(str: string): RGBAColor | null {
  const match = str.match(/^(rgb|hsl)a?\(([^()]*)\)$/);
  if (!match) return null;

  const [, model, body] = match;
  const [channelsPart, alphaPart, ...extra] = body.split('/');
  if (extra.length > 0) return null;

  const tokens = channelsPart.trim().split(/\s*,\s*|\s+/);
  if (alphaPart !== undefined) tokens.push(alphaPart.trim());
  if (tokens.length !== 3 && tokens.length !== 4) return null;

  const components: ColorComponent[] = [];
  for (const token of tokens) {
    const component = parseColorComponent(token);
    if (!component) return null;
    components.push(component);
  }

  const alpha = components.length === 4 ? toFraction(components[3], 1) : 1;
  if (alpha === null) return null;

  let rgb: (number | null)[];
  if (model === 'rgb') {
    rgb = components.slice(0, 3).map((c) => toFraction(c, 255));
  } else {
    const hue = toDegrees(components[0]);
    const saturation = toFraction(components[1], 100);
    const lightness = toFraction(components[2], 100);
    if (hue === null || saturation === null || lightness === null) return null;
    rgb = hslToRgb(hue, saturation, lightness);
  }

  const [r, g, b] = rgb;
  if (r === null || g === null || b === null) return null;

  return [
    Math.round(r * 255),
    Math.round(g * 255),
    Math.round(b * 255),
    Math.round(alpha * 255),
  ];
}

export function imageBufferFromDataUrl(data: string) {
  if (data.match(/^\s*data:/)) {
    const comma = data.indexOf(',');
    const isBase64 = data.lastIndexOf('base64', comma) !== -1;
    const content = data.slice(comma + 1);
    const buffer = isBase64
      ? Uint8Array.from(Buffer.from(content, 'base64'))
      : new TextEncoder().encode(content);

    const mimeType = data.substring(data.indexOf(':') + 1, data.indexOf(';'));

    return { buffer, mimeType };
  }

  throw new Error('Unsupported image source data!');
}

export function isFileUrl(str: string): boolean {
  try {
    return statSync(str).isFile();
  } catch {
    return false;
  }
}

const CSSFontMatchers = [
  /((?<weight>[a-z]+|\d+)\s+)?(?<size>\d+px)\s+(?<family>[a-zA-z-]+|'[a-zA-z-\s]+')/,
  /((?<weight>[a-z]+|\d+)\s+)?(?<variant>[a-zA-z-]+\s+)?(?<size>\d+px)\s+(?<family>[a-zA-z-]+|'[a-zA-z-\s]+')/,
  /(?<variant>[a-zA-z-]+\s+)?((?<weight>[a-z]+|\d+)\s+)?(?<size>\d+px)\s+(?<family>[a-zA-z-]+|'[a-zA-z-\s]+')/,
];

type CSSFont = {
  size?: string;
  family?: string;
  weight?: string;
  variant?: string;
};

function matchCSSFontString(str: string): CSSFont | undefined {
  for (const regex of CSSFontMatchers) {
    const match = str.match(regex);
    if (match) return match.groups;
  }
}

export function parseCSSFontString(str: string) {
  const font = matchCSSFontString(str.trim());

  if (!font) return;
  if (!font.family) return;
  if (!font.size) return;

  if (font.family.startsWith("'")) {
    font.family = font.family.slice(1, -1);
  }

  return {
    size: parseInt(font.size),
    family: font.family,
    weight: font.weight,
    variant: font.variant,
  };
}

declare const Bun: { isMainThread: boolean };

export function isWorker() {
  // Deno exposes WorkerGlobalScope in workers. Bun doesn't — use Bun.isMainThread instead.
  return (
    'WorkerGlobalScope' in globalThis ||
    (typeof Bun !== 'undefined' && !Bun.isMainThread)
  );
}
