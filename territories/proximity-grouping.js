// Group only the supplied homes. No lookup, address insertion, or input mutation
// takes place here. Geographic limits are straight-line distances, not routes.
const EARTH_MILES = 3958.7613;
const RADIANS = Math.PI / 180;
export const DEFAULT_GROUPING_MAX_GAP_MILES = 0.25;
export const DEFAULT_GROUPING_MAX_SPAN_MILES = 0.75;

const compareText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const compareNodes = (a, b) => b.lat - a.lat || a.lng - b.lng || compareText(a.key, b.key) || a.index - b.index;
const squaredDistance = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
const chord = miles => 2 * EARTH_MILES * Math.sin(Math.min(miles, Math.PI * EARTH_MILES) / (2 * EARTH_MILES));
const coordinate = value => value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(Number(value));

function streetKey(house) {
  const address = String(house.baseAddress || house.address || '').split(',')[0];
  return String(house.streetName || address)
    .replace(/^\s*\d+[A-Za-z]?(?:[-/]\d+[A-Za-z]?)?\s+/, '')
    .replace(/\s+(?:APARTMENT|APT\.?|UNIT|SUITE|STE\.?|#)\s*\S+\s*$/i, '')
    .trim().toUpperCase().replace(/\s+/g, ' ');
}

function nodesFor(items) {
  return items.map((item, index) => {
    if (!coordinate(item?.lat) || !coordinate(item?.lng) || Math.abs(Number(item.lat)) > 90 || Math.abs(Number(item.lng)) > 180) {
      throw new TypeError('Each address needs valid latitude and longitude before grouping.');
    }
    const lat = Number(item.lat), lng = Number(item.lng), latitude = lat * RADIANS, longitude = lng * RADIANS;
    const radius = EARTH_MILES * Math.cos(latitude);
    return { item, index, lat, lng, x: radius * Math.cos(longitude), y: radius * Math.sin(longitude),
      z: EARTH_MILES * Math.sin(latitude), key: `${String(item.id ?? '')}\u0000${String(item.address ?? '')}`,
      street: streetKey(item) };
  }).sort(compareNodes);
}

function pointBoxDistance(point, box) {
  let result = 0;
  for (const axis of ['x', 'y', 'z']) {
    const delta = point[axis] < box.min[axis] ? box.min[axis] - point[axis]
      : point[axis] > box.max[axis] ? point[axis] - box.max[axis] : 0;
    result += delta * delta;
  }
  return result;
}

function boxesDistance(a, b) {
  let result = 0;
  for (const axis of ['x', 'y', 'z']) {
    const delta = Math.max(0, a.min[axis] - b.max[axis], b.min[axis] - a.max[axis]);
    result += delta * delta;
  }
  return result;
}

function cellsTouch(a, b, maximumSquared) {
  if (boxesDistance(a, b) > maximumSquared) return false;
  if (a.points.length > b.points.length) [a, b] = [b, a];
  for (const point of a.points) {
    if (pointBoxDistance(point, b) > maximumSquared) continue;
    for (const candidate of b.points) if (squaredDistance(point, candidate) <= maximumSquared) return true;
  }
  return false;
}

// A cell's diagonal is one permitted gap, so every point inside a cell is
// connected. Union cells only after finding a real neighboring pair. This avoids
// an all-pairs scan for large imports and is fast for coincident apartment units.
function connectedComponents(nodes, gapMiles) {
  if (nodes.length < 2 || gapMiles >= Math.PI * EARTH_MILES) return [nodes];
  const gap = chord(gapMiles), cellSize = gap / Math.sqrt(3), maximumSquared = gap * gap * (1 + 1e-12);
  const byKey = new Map(), cells = [];
  for (const point of nodes) {
    const grid = [Math.floor(point.x / cellSize), Math.floor(point.y / cellSize), Math.floor(point.z / cellSize)];
    const key = grid.join(',');
    let cell = byKey.get(key);
    if (!cell) {
      cell = { id: cells.length, grid, points: [], min: { x: Infinity, y: Infinity, z: Infinity },
        max: { x: -Infinity, y: -Infinity, z: -Infinity }, parent: cells.length, rank: 0 };
      cells.push(cell); byKey.set(key, cell);
    }
    cell.points.push(point);
    for (const axis of ['x', 'y', 'z']) { cell.min[axis] = Math.min(cell.min[axis], point[axis]); cell.max[axis] = Math.max(cell.max[axis], point[axis]); }
  }
  const root = id => {
    let current = id;
    while (cells[current].parent !== current) current = cells[current].parent;
    while (cells[id].parent !== id) { const next = cells[id].parent; cells[id].parent = current; id = next; }
    return current;
  };
  function join(a, b) {
    let aa = root(a), bb = root(b); if (aa === bb) return;
    if (cells[aa].rank < cells[bb].rank) [aa, bb] = [bb, aa];
    cells[bb].parent = aa;
    if (cells[aa].rank === cells[bb].rank) cells[aa].rank++;
  }
  for (const cell of cells) {
    for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) {
      const other = byKey.get([cell.grid[0] + x, cell.grid[1] + y, cell.grid[2] + z].join(','));
      if (!other || other.id <= cell.id || root(cell.id) === root(other.id)) continue;
      if (cellsTouch(cell, other, maximumSquared)) join(cell.id, other.id);
    }
  }
  const components = new Map();
  for (const cell of cells) {
    const id = root(cell.id);
    if (!components.has(id)) components.set(id, []);
    components.get(id).push(...cell.points);
  }
  return [...components.values()].map(component => component.sort(compareNodes));
}

function exceedsSpan(nodes, spanMiles) {
  if (spanMiles >= Math.PI * EARTH_MILES) return false;
  const maximumSquared = chord(spanMiles) ** 2 * (1 + 1e-12);
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    if (squaredDistance(nodes[i], nodes[j]) > maximumSquared) return true;
  }
  return false;
}

function projectedNodes(nodes) {
  const center = nodes.reduce((sum, node) => ({ x: sum.x + node.x, y: sum.y + node.y, z: sum.z + node.z }), { x: 0, y: 0, z: 0 });
  const longitude = Math.atan2(center.y, center.x), latitude = Math.atan2(center.z, Math.hypot(center.x, center.y));
  const east = [-Math.sin(longitude), Math.cos(longitude), 0];
  const north = [-Math.sin(latitude) * Math.cos(longitude), -Math.sin(latitude) * Math.sin(longitude), Math.cos(latitude)];
  return nodes.map(node => ({ ...node,
    px: node.x * east[0] + node.y * east[1],
    py: node.x * north[0] + node.y * north[1] + node.z * north[2] }));
}

function partition(nodes, groupCount, target, streetMode) {
  const projected = projectedNodes(nodes), n = projected.length;
  const leftGroups = Math.floor(groupCount / 2), rightGroups = groupCount - leftGroups;
  const minimum = Math.max(1, leftGroups, n - rightGroups * target);
  const maximum = Math.min(n - 1, leftGroups * target, n - rightGroups);
  const desired = n * leftGroups / groupCount;
  const sum = projected.reduce((total, point) => ({ x: total.x + point.px, y: total.y + point.py,
    xx: total.xx + point.px * point.px, yy: total.yy + point.py * point.py, xy: total.xy + point.px * point.py }), { x: 0, y: 0, xx: 0, yy: 0, xy: 0 });
  const varianceX = sum.xx - sum.x * sum.x / n, varianceY = sum.yy - sum.y * sum.y / n;
  const covariance = sum.xy - sum.x * sum.y / n;
  const angle = Math.atan2(2 * covariance, varianceX - varianceY) / 2;
  const axes = [[1, 0], [0, 1], [Math.cos(angle), Math.sin(angle)]];
  const streetTotals = new Map();
  if (streetMode) projected.forEach(node => streetTotals.set(node.street, (streetTotals.get(node.street) || 0) + 1));
  const candidates = [];
  for (const [x, y] of axes) {
    const sorted = [...projected].sort((a, b) => (a.px - b.px) * x + (a.py - b.py) * y || compareNodes(a, b));
    let sx = 0, sy = 0, squared = 0, splitStreets = 0;
    const leftStreets = new Map();
    for (let count = 1; count < n; count++) {
      const point = sorted[count - 1]; sx += point.px; sy += point.py; squared += point.px * point.px + point.py * point.py;
      if (streetMode) {
        const before = leftStreets.get(point.street) || 0, total = streetTotals.get(point.street), after = before + 1;
        leftStreets.set(point.street, after);
        if (total > 1 && before === 0) splitStreets++;
        if (total > 1 && after === total) splitStreets--;
      }
      if (count < minimum || count > maximum) continue;
      const cost = Math.max(0, squared - (sx * sx + sy * sy) / count)
        + Math.max(0, sum.xx + sum.yy - squared - ((sum.x - sx) ** 2 + (sum.y - sy) ** 2) / (n - count));
      candidates.push({ sorted, count, cost, splitStreets, balance: Math.abs(count - desired) });
    }
  }
  let best = candidates[0];
  for (const candidate of candidates) if (candidate.cost < best.cost - 1e-12 || (Math.abs(candidate.cost - best.cost) <= 1e-12 && candidate.balance < best.balance)) best = candidate;
  if (streetMode) {
    const bestGeographicCost = best.cost;
    for (const candidate of candidates) {
      if (candidate.cost > bestGeographicCost * 1.05 + 1e-12) continue;
      if (candidate.splitStreets < best.splitStreets || (candidate.splitStreets === best.splitStreets && (candidate.cost < best.cost - 1e-12 || (Math.abs(candidate.cost - best.cost) <= 1e-12 && candidate.balance < best.balance)))) best = candidate;
    }
  }
  return [best.sorted.slice(0, best.count), best.sorted.slice(best.count)];
}

function divide(nodes, target, maxSpanMiles, streetMode) {
  if (nodes.length <= target && !exceedsSpan(nodes, maxSpanMiles)) return [nodes];
  const groupCount = Math.max(2, Math.ceil(nodes.length / target));
  const halves = partition(nodes, groupCount, target, streetMode);
  return halves.flatMap(part => divide(part, target, maxSpanMiles, streetMode));
}

/**
 * Return groups of the original supplied address objects, each no larger than
 * target. Separate neighborhoods and long sparse chains may create smaller
 * territories. Limits are straight-line distances; road access is not inferred.
 */
export function groupNearbyHomes(items, target, {
  method = 'compact', maxGapMiles = DEFAULT_GROUPING_MAX_GAP_MILES,
  maxSpanMiles = DEFAULT_GROUPING_MAX_SPAN_MILES
} = {}) {
  if (!Array.isArray(items)) throw new TypeError('Addresses must be an array.');
  if (!items.length) return [];
  if (!Number.isFinite(Number(maxGapMiles)) || Number(maxGapMiles) <= 0 || !Number.isFinite(Number(maxSpanMiles)) || Number(maxSpanMiles) <= 0) {
    throw new RangeError('Grouping distance limits must be positive numbers.');
  }
  const numericTarget = Number(target), limit = Number.isFinite(numericTarget) ? Math.max(1, Math.min(200, Math.floor(numericTarget))) : 30;
  const nodes = nodesFor(items);
  const groups = connectedComponents(nodes, Number(maxGapMiles))
    .flatMap(component => divide(component, limit, Number(maxSpanMiles), method === 'street'))
    // A spatial split can remove the homes that connected two parts. Recheck
    // each result so no territory relies on another territory as its bridge.
    .flatMap(group => connectedComponents(group, Number(maxGapMiles)));
  groups.forEach(group => group.sort(compareNodes));
  groups.sort((a, b) => compareNodes(a[0], b[0]));
  return groups.map(group => group.map(node => node.item));
}
