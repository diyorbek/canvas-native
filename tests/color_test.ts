import { assertEquals } from 'jsr:@std/assert';
import { parseColorString } from '../src/utils.ts';

const FALLBACK = [0, 0, 0, 255];

Deno.test('hex colors', () => {
  assertEquals(parseColorString('#f00'), [255, 0, 0, 255]);
  assertEquals(parseColorString('#f008'), [255, 0, 0, 136]);
  assertEquals(parseColorString('#00ff00'), [0, 255, 0, 255]);
  assertEquals(parseColorString('#00ff0000'), [0, 255, 0, 0]);
  assertEquals(parseColorString('  #00F  '), [0, 0, 255, 255]);
});

Deno.test('named colors', () => {
  assertEquals(parseColorString('red'), [255, 0, 0, 255]);
  assertEquals(parseColorString('RebeccaPurple'), [102, 51, 153, 255]);
  assertEquals(parseColorString('transparent'), [0, 0, 0, 0]);
});

Deno.test('legacy comma-separated rgb()/rgba()', () => {
  assertEquals(parseColorString('rgb(255, 0, 0)'), [255, 0, 0, 255]);
  assertEquals(parseColorString('rgb(1,2,3)'), [1, 2, 3, 255]);
  assertEquals(parseColorString('rgba(10, 20, 30, 1)'), [10, 20, 30, 255]);
  assertEquals(parseColorString('rgba(10, 20, 30, 0.5)'), [10, 20, 30, 128]);
  assertEquals(parseColorString('rgba(10, 20, 30, .25)'), [10, 20, 30, 64]);
  assertEquals(parseColorString('RGBA( 1 , 2 , 3 , 50% )'), [1, 2, 3, 128]);
});

Deno.test('alpha of zero stays fully transparent', () => {
  assertEquals(parseColorString('rgba(0, 0, 0, 0)'), [0, 0, 0, 0]);
  assertEquals(parseColorString('rgba(255, 128, 0, 0.0)'), [255, 128, 0, 0]);
  assertEquals(parseColorString('rgb(255 128 0 / 0%)'), [255, 128, 0, 0]);
  assertEquals(parseColorString('hsla(0, 100%, 50%, 0)'), [255, 0, 0, 0]);
});

Deno.test('space-separated rgb() with slash alpha', () => {
  assertEquals(parseColorString('rgb(255 0 0)'), [255, 0, 0, 255]);
  assertEquals(parseColorString('rgb(255 0 0 / 50%)'), [255, 0, 0, 128]);
  assertEquals(parseColorString('rgb(255 0 0 / 0.2)'), [255, 0, 0, 51]);
  assertEquals(parseColorString('rgb(255 0 0/1)'), [255, 0, 0, 255]);
  assertEquals(parseColorString('rgba(0 128 255 / 100%)'), [0, 128, 255, 255]);
  assertEquals(parseColorString('rgb(none 128 none)'), [0, 128, 0, 255]);
});

Deno.test('percentage rgb()', () => {
  assertEquals(parseColorString('rgb(100%, 0%, 0%)'), [255, 0, 0, 255]);
  assertEquals(parseColorString('rgb(50% 50% 50%)'), [128, 128, 128, 255]);
  assertEquals(parseColorString('rgb(20% 40% 60% / 80%)'), [51, 102, 153, 204]);
});

Deno.test('rgb() values are rounded and clamped', () => {
  assertEquals(parseColorString('rgb(300, -20, 127.5)'), [255, 0, 128, 255]);
  assertEquals(parseColorString('rgb(150% -10% 0%)'), [255, 0, 0, 255]);
  assertEquals(parseColorString('rgba(0, 0, 0, 7)'), [0, 0, 0, 255]);
  assertEquals(parseColorString('rgba(0, 0, 0, -1)'), [0, 0, 0, 0]);
});

Deno.test('hsl()/hsla()', () => {
  assertEquals(parseColorString('hsl(0, 100%, 50%)'), [255, 0, 0, 255]);
  assertEquals(parseColorString('hsl(120, 100%, 50%)'), [0, 255, 0, 255]);
  assertEquals(parseColorString('hsl(240 100% 50%)'), [0, 0, 255, 255]);
  assertEquals(parseColorString('hsl(60, 100%, 50%)'), [255, 255, 0, 255]);
  assertEquals(parseColorString('hsl(0, 0%, 100%)'), [255, 255, 255, 255]);
  assertEquals(parseColorString('hsl(0, 0%, 0%)'), [0, 0, 0, 255]);
  assertEquals(parseColorString('hsl(210, 50%, 40%)'), [51, 102, 153, 255]);
  assertEquals(parseColorString('hsla(120, 100%, 50%, 0.5)'), [0, 255, 0, 128]);
  assertEquals(parseColorString('hsl(120 100% 50% / 25%)'), [0, 255, 0, 64]);
});

Deno.test('hsl() hue units and wrap-around', () => {
  assertEquals(parseColorString('hsl(120deg 100% 50%)'), [0, 255, 0, 255]);
  assertEquals(parseColorString('hsl(0.5turn 100% 50%)'), [0, 255, 255, 255]);
  assertEquals(parseColorString('hsl(200grad 100% 50%)'), [0, 255, 255, 255]);
  assertEquals(parseColorString('hsl(3.1416rad 100% 50%)'), [0, 255, 255, 255]);
  assertEquals(parseColorString('hsl(480, 100%, 50%)'), [0, 255, 0, 255]);
  assertEquals(parseColorString('hsl(-240, 100%, 50%)'), [0, 255, 0, 255]);
});

Deno.test('invalid input falls back to opaque black', () => {
  assertEquals(parseColorString('not-a-color'), FALLBACK);
  assertEquals(parseColorString(''), FALLBACK);
  assertEquals(parseColorString('rgb()'), FALLBACK);
  assertEquals(parseColorString('rgb(255, 0)'), FALLBACK);
  assertEquals(parseColorString('rgb(1, 2, 3, 4, 5)'), FALLBACK);
  assertEquals(parseColorString('rgb(red, 0, 0)'), FALLBACK);
  assertEquals(parseColorString('rgb(255deg 0 0)'), FALLBACK);
  assertEquals(parseColorString('rgb(255 0 0 / 50% / 50%)'), FALLBACK);
  assertEquals(parseColorString('hsl(120%, 100%, 50%)'), FALLBACK);
  assertEquals(parseColorString('lab(50% 40 59.5)'), FALLBACK);
});

Deno.test('prototype property names are not treated as named colors', () => {
  assertEquals(parseColorString('constructor'), FALLBACK);
  assertEquals(parseColorString('toString'), FALLBACK);
});
