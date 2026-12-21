import type { Put } from './mountain';

// A matching pair of gabled ski lodges bookend the run. The finish lodge faces the approaching runners.
export function lodge(put: Put, x: number, s: number, base: number) {
  const side = s > 0 ? -1 : 1;
  const front = s + side * 2.55;
  put('box', 'wood', x, s, base + 1.3, 7.2, 3.8, 5, '#bd2832');
  put('box', 'dark-wood', x, s, base + 3.24, 7.6, 0.3, 5.4);
  put('box', 'wood', x, s, base + 3.85, 4.7, 1.3, 5, '#bd2832');
  put('box', 'wood', x, s, base + 4.8, 2.3, 0.9, 5, '#bd2832');
  put('box', 'dark-wood', x - 2, s - 1, base + 5.2, 0.8, 2.2, 0.84);
  put('box', 'snow', x - 2, s - 1, base + 6.32, 1, 0.19, 1);
  put('box', 'felt-red', x, front, base + 1.17, 1.36, 2.34, 0.23);
  put('orb', 'gold', x + 0.43, front + side * 0.15, base + 1, 0.11, 0.11, 0.11);
  for (const sign of [-1, 1]) {
    const u = x + sign * 2.15;
    put('box', 'dark-wood', u, s, base + 4.21, 5.17, 0.49, 6.24, '#ffffff', 0, 0, -sign * 0.55);
    put('box', 'snow', u, s, base + 4.62, 5.27, 0.54, 6.45, '#ffffff', 0, 0, -sign * 0.55);
    put('box', 'dark-wood', u, front, base + 1.61, 1.82, 1.77, 0.21);
    put('box', 'glow-warm', u, front + side * 0.13, base + 1.61, 1.49, 1.48, 0.09);
    put('box', 'wood', u, front + side * 0.2, base + 1.61, 0.11, 1.56, 0.1);
    put('box', 'wood', u, front + side * 0.2, base + 1.61, 1.54, 0.1, 0.1);
    put('box', 'snow', u, front + side * 0.2, base + 0.79, 1.96, 0.15, 0.41);
    for (let j = 0; j < 9; j++) {
      put('orb', j % 2 ? 'glow-warm' : 'red-plastic', x + sign * (0.25 + j * 0.48), s + side * 3.13,
        base + 5.13 - j * 0.29, 0.14, 0.14, 0.14);
    }
  }
  put('rod', 'pine', x, front + side * 0.3, base + 3.48, 0.85, 0.32, 0.85, '#ffffff', Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    put('box', 'glow-warm', x, front + side * 0.48, base + 3.48, 1.13, 0.11, 0.09, '#ffffff', 0, 0, i * Math.PI / 3);
  }
}
