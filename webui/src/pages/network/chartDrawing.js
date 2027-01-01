// Chart Drawing Helpers
// Purpose: Text measuring and the upload line, coloured by how close it is to capacity.

export const BLUE = '#489fff';
export const FONT = 'Inter, system-ui, sans-serif';
let ruler;

export function textWidth(value, size, weight = 500) {
  ruler ??= document.createElement('canvas').getContext('2d');
  ruler.font = weight + ' ' + size + 'px ' + FONT;
  return ruler.measureText(value).width;
}

export function uploadPaths(samples, x, y, bottom, capacity) {
  const paths = [];
  let points = [], first, last;
  let previous, runs = [];
  function finish() {
    if (!points.length) return;
    const line = points.join(' ');
    paths.push({ runs, area: line + ' L' + last + ',' + bottom + ' H' + first + ' Z' });
    points = [];
    runs = [];
    previous = null;
  }
  for (const sample of samples) {
    if (!Number.isFinite(sample.mbps)) { finish(); continue; }
    if (previous) {
      // Split at the actual crossing before clamping the line to the chart ceiling.
      const delta = sample.mbps - previous.mbps;
      const cuts = [capacity * .85, capacity].map(limit => (limit - previous.mbps) / delta)
        .filter(t => t > 0 && t < 1).sort((a, b) => a-b);
      const point = t => x(previous.ts + t*(sample.ts-previous.ts)).toFixed(1) + ',' + y(previous.mbps+t*delta).toFixed(1);
      let from = 0;
      for (const to of [...cuts, 1]) {
        const rate = previous.mbps + (from+to)/2 * delta;
        const color = rate >= capacity ? '#ff4545' : rate >= capacity*.85 ? '#ffba28' : BLUE;
        if (runs.at(-1)?.color !== color) runs.push({ color, d: 'M'+point(from) });
        runs.at(-1).d += ' L'+point(to);
        from = to;
      }
    }
    previous = sample;
    last = x(sample.ts).toFixed(1);
    if (!points.length) first = last;
    points.push((points.length ? 'L' : 'M') + last + ',' + y(sample.mbps).toFixed(1));
  }
  finish();
  return paths;
}
