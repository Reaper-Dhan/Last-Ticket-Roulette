import { renderShot } from './shot.js';

self.onmessage = ({ data: { rate, seed } }) => {
  const sides = renderShot(rate, seed);
  self.postMessage(sides, sides.map((s) => s.buffer));
};
