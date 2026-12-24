// The number of the category the customer is looking at: the last one that
// arrived under the bar. `toGo` says for each how far the page still has to
// scroll until then (0 or less: it arrived), `left` how far the page can still
// scroll. The last ones may be too short to ever arrive, so they take turns on
// the rest of the way.
export function currentCategory(toGo, left) {
  const arrived = toGo.filter((far) => far <= 0).length;
  const able = toGo.filter((far) => far <= left).length;
  if (!arrived || arrived < able) return Math.max(0, arrived - 1);
  const since = -toGo[arrived - 1]; // how far the page went on after the last one arrived
  const turns = toGo.length - arrived + 1;
  return arrived - 1 + Math.min(turns - 1, Math.floor((turns * since) / (since + left || 1)));
}
