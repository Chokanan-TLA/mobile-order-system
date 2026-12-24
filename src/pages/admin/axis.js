// Round values for the axis of a chart, from 0 up to at least `max`:
// 0, 500, 1,000, ... An empty chart gets an axis up to 100.
export function axisTicks(max, steps = 4) {
  const rough = Math.max(max, 100) / steps;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = size * [1, 2, 2.5, 5, 10].find((m) => m * size >= rough);
  return Array.from({ length: Math.ceil(Math.max(max, 100) / step) + 1 }, (_, i) => i * step);
}
