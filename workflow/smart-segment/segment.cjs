// scripts/cs172_replica_segment.ts
var import_node_fs = require("node:fs");

// src/tools/gaussian-mask-projection.ts
var project = (positions2, id, matrix) => {
  const x = positions2[id * 3];
  const y = positions2[id * 3 + 1];
  const z = positions2[id * 3 + 2];
  const clipX = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
  const clipY = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
  const clipZ = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14];
  const clipW = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
  if (!Number.isFinite(clipX + clipY + clipZ + clipW) || clipW <= 1e-8) return void 0;
  return {
    nx: clipX / clipW * 0.5 + 0.5,
    ny: -clipY / clipW * 0.5 + 0.5,
    depth: clipZ / clipW
  };
};
var projectMaskToGaussianEvidence = (input) => {
  const {
    positions: positions2,
    viewProjection,
    mask,
    anchorNx,
    anchorNy,
    viewportWidth,
    viewportHeight,
    coreRadiusPixels,
    state
  } = input;
  const count2 = Math.floor(positions2.length / 3);
  const foregroundHits = new Uint32Array(count2);
  const backgroundHits = new Uint32Array(count2);
  const foregroundSeeds = new Uint8Array(count2);
  const backgroundSeeds = new Uint8Array(count2);
  const maskSupport = new Uint8Array(count2);
  const maskBufferRadius = 2;
  const bufferedMask = new Uint8Array(mask.data.length);
  for (let y = mask.minY; y <= mask.maxY; y++) {
    for (let x = mask.minX; x <= mask.maxX; x++) {
      if (!mask.data[y * mask.width + x]) continue;
      const y0 = Math.max(0, y - maskBufferRadius);
      const y1 = Math.min(mask.height - 1, y + maskBufferRadius);
      const x0 = Math.max(0, x - maskBufferRadius);
      const x1 = Math.min(mask.width - 1, x + maskBufferRadius);
      for (let by = y0; by <= y1; by++) {
        bufferedMask.fill(1, by * mask.width + x0, by * mask.width + x1 + 1);
      }
    }
  }
  const maxGridDimension = Math.max(64, input.depthGridMaxDimension ?? 512);
  const gridScale = Math.min(1, maxGridDimension / Math.max(mask.width, mask.height));
  const gridWidth = Math.max(1, Math.round(mask.width * gridScale));
  const gridHeight = Math.max(1, Math.round(mask.height * gridScale));
  const minDepth = new Float32Array(gridWidth * gridHeight);
  minDepth.fill(Infinity);
  for (let id = 0; id < count2; id++) {
    if (state && (state[id] & (2 /* locked */ | 4 /* deleted */)) !== 0) continue;
    const point = project(positions2, id, viewProjection);
    if (!point || point.nx < 0 || point.nx >= 1 || point.ny < 0 || point.ny >= 1) continue;
    const gx = Math.min(gridWidth - 1, Math.floor(point.nx * gridWidth));
    const gy = Math.min(gridHeight - 1, Math.floor(point.ny * gridHeight));
    const pixel = gy * gridWidth + gx;
    if (point.depth < minDepth[pixel]) minDepth[pixel] = point.depth;
  }
  const bandX = Math.max(3, Math.ceil(Math.max(1, mask.maxX - mask.minX + 1) * 0.3));
  const bandY = Math.max(3, Math.ceil(Math.max(1, mask.maxY - mask.minY + 1) * 0.3));
  const minX = Math.max(0, mask.minX - bandX);
  const maxX = Math.min(mask.width - 1, mask.maxX + bandX);
  const minY = Math.max(0, mask.minY - bandY);
  const maxY = Math.min(mask.height - 1, mask.maxY + bandY);
  const depthTolerance = Math.max(0, input.depthTolerance ?? 8e-3);
  const anchorX = anchorNx * viewportWidth;
  const anchorY = anchorNy * viewportHeight;
  let seedId = -1;
  let seedDistanceSq = Infinity;
  let visibleCount = 0;
  for (let id = 0; id < count2; id++) {
    if (state && (state[id] & (2 /* locked */ | 4 /* deleted */)) !== 0) continue;
    const point = project(positions2, id, viewProjection);
    if (!point || point.nx < 0 || point.nx >= 1 || point.ny < 0 || point.ny >= 1) continue;
    const mx = Math.min(mask.width - 1, Math.floor(point.nx * mask.width));
    const my = Math.min(mask.height - 1, Math.floor(point.ny * mask.height));
    if (mask.data[my * mask.width + mx]) maskSupport[id] = 1;
    const gx = Math.min(gridWidth - 1, Math.floor(point.nx * gridWidth));
    const gy = Math.min(gridHeight - 1, Math.floor(point.ny * gridHeight));
    if (point.depth > minDepth[gy * gridWidth + gx] + depthTolerance) continue;
    if (mx < minX || mx > maxX || my < minY || my > maxY) continue;
    visibleCount++;
    const insideMask = mask.data[my * mask.width + mx] !== 0;
    if (insideMask) {
      foregroundHits[id] = 1;
    } else {
      backgroundHits[id] = 1;
      if (!bufferedMask[my * mask.width + mx]) backgroundSeeds[id] = 1;
    }
    const cssX = point.nx * viewportWidth;
    const cssY = point.ny * viewportHeight;
    const distanceSq = (cssX - anchorX) ** 2 + (cssY - anchorY) ** 2;
    if (insideMask && distanceSq <= coreRadiusPixels ** 2) foregroundSeeds[id] = 1;
    if (insideMask && distanceSq < seedDistanceSq) {
      seedId = id;
      seedDistanceSq = distanceSq;
    }
  }
  if (seedId >= 0) {
    foregroundSeeds[seedId] = 1;
    foregroundHits[seedId] = Math.max(foregroundHits[seedId], 1e4);
  }
  return {
    foregroundHits,
    backgroundHits,
    foregroundSeeds,
    backgroundSeeds,
    maskSupport,
    seedId,
    seedDistanceSq,
    visibleCount
  };
};

// src/tools/gaussian-cut-core.ts
var SH_C0 = 0.28209479177387814;
var EPSILON = 1e-8;
var clamp = (value, min, max) => Math.max(min, Math.min(max, value));
var DinicMaxFlow = class {
  graph;
  level;
  cursor;
  constructor(size) {
    this.graph = Array.from({ length: size }, () => []);
    this.level = new Int32Array(size);
    this.cursor = new Int32Array(size);
  }
  addDirected(from, to, capacity) {
    const forward = { to, reverse: this.graph[to].length, capacity };
    const reverse = { to: from, reverse: this.graph[from].length, capacity: 0 };
    this.graph[from].push(forward);
    this.graph[to].push(reverse);
  }
  addUndirected(a, b, capacity) {
    const ab = { to: b, reverse: this.graph[b].length, capacity };
    const ba = { to: a, reverse: this.graph[a].length, capacity };
    this.graph[a].push(ab);
    this.graph[b].push(ba);
  }
  buildLevels(source, sink) {
    this.level.fill(-1);
    const queue = new Int32Array(this.graph.length);
    let head = 0;
    let tail = 0;
    queue[tail++] = source;
    this.level[source] = 0;
    while (head < tail) {
      const node = queue[head++];
      for (const edge of this.graph[node]) {
        if (edge.capacity > EPSILON && this.level[edge.to] < 0) {
          this.level[edge.to] = this.level[node] + 1;
          queue[tail++] = edge.to;
        }
      }
    }
    return this.level[sink] >= 0;
  }
  push(node, sink, available) {
    if (node === sink) return available;
    for (let i = this.cursor[node]; i < this.graph[node].length; i++, this.cursor[node]++) {
      const edge = this.graph[node][i];
      if (edge.capacity <= EPSILON || this.level[edge.to] !== this.level[node] + 1) continue;
      const flow = this.push(edge.to, sink, Math.min(available, edge.capacity));
      if (flow > EPSILON) {
        edge.capacity -= flow;
        this.graph[edge.to][edge.reverse].capacity += flow;
        return flow;
      }
    }
    return 0;
  }
  maxFlow(source, sink) {
    while (this.buildLevels(source, sink)) {
      this.cursor.fill(0);
      while (this.push(source, sink, Number.MAX_SAFE_INTEGER) > EPSILON) {
      }
    }
  }
  sourceSide(source) {
    const reachable = new Uint8Array(this.graph.length);
    const queue = new Int32Array(this.graph.length);
    let head = 0;
    let tail = 0;
    queue[tail++] = source;
    reachable[source] = 1;
    while (head < tail) {
      const node = queue[head++];
      for (const edge of this.graph[node]) {
        if (edge.capacity > EPSILON && !reachable[edge.to]) {
          reachable[edge.to] = 1;
          queue[tail++] = edge.to;
        }
      }
    }
    return reachable;
  }
};
var displayColor = (value) => clamp(0.5 + SH_C0 * (Number.isFinite(value) ? value : 0), 0, 1);
var medianGaussianRadius = (input) => {
  const { scale0, scale1, scale2, positions: positions2 } = input;
  if (!scale0 || !scale1 || !scale2) return 0;
  const values = [];
  const count2 = positions2.length / 3;
  const step = Math.max(1, Math.floor(count2 / 4096));
  for (let i = 0; i < count2; i += step) {
    const radius = Math.exp(Math.max(scale0[i], scale1[i], scale2[i]));
    if (Number.isFinite(radius) && radius > 0) values.push(radius);
  }
  if (values.length === 0) return 0;
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)];
};
var createCells = (input, bounds, cellSize) => {
  const {
    positions: positions2,
    colorR,
    colorG,
    colorB,
    state,
    foregroundHits,
    backgroundHits,
    foregroundSeeds,
    backgroundSeeds
  } = input;
  const cells = /* @__PURE__ */ new Map();
  for (let id = 0; id < positions2.length / 3; id++) {
    if (state && (state[id] & (2 /* locked */ | 4 /* deleted */)) !== 0) continue;
    const x = positions2[id * 3];
    const y = positions2[id * 3 + 1];
    const z = positions2[id * 3 + 2];
    if (!Number.isFinite(x + y + z) || x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY || z < bounds.minZ || z > bounds.maxZ) continue;
    const gx = Math.floor((x - bounds.minX) / cellSize);
    const gy = Math.floor((y - bounds.minY) / cellSize);
    const gz = Math.floor((z - bounds.minZ) / cellSize);
    const key = `${gx},${gy},${gz}`;
    let cell = cells.get(key);
    if (!cell) {
      cell = {
        gx,
        gy,
        gz,
        ids: [],
        x: 0,
        y: 0,
        z: 0,
        r: 0,
        g: 0,
        b: 0,
        foregroundHits: 0,
        backgroundHits: 0,
        foregroundSeeds: 0,
        backgroundSeeds: 0,
        neighbors: []
      };
      cells.set(key, cell);
    }
    cell.ids.push(id);
    cell.x += x;
    cell.y += y;
    cell.z += z;
    cell.r += displayColor(colorR?.[id] ?? 0);
    cell.g += displayColor(colorG?.[id] ?? 0);
    cell.b += displayColor(colorB?.[id] ?? 0);
    cell.foregroundHits += foregroundHits[id];
    cell.backgroundHits += backgroundHits[id];
    cell.foregroundSeeds += foregroundSeeds?.[id] ?? 0;
    cell.backgroundSeeds += backgroundSeeds?.[id] ?? 0;
  }
  for (const cell of cells.values()) {
    const inv = 1 / cell.ids.length;
    cell.x *= inv;
    cell.y *= inv;
    cell.z *= inv;
    cell.r *= inv;
    cell.g *= inv;
    cell.b *= inv;
  }
  return cells;
};
var segmentGaussianGraph = (input) => {
  const count2 = input.positions.length / 3;
  if (input.seedId < 0 || input.seedId >= count2 || input.foregroundHits.length < count2 || input.backgroundHits.length < count2) {
    return new Uint32Array();
  }
  if (input.state && (input.state[input.seedId] & (2 /* locked */ | 4 /* deleted */)) !== 0) return new Uint32Array();
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let foregroundCount = 0;
  for (let id = 0; id < count2; id++) {
    if (input.foregroundHits[id] === 0 && id !== input.seedId) continue;
    const x = input.positions[id * 3];
    const y = input.positions[id * 3 + 1];
    const z = input.positions[id * 3 + 2];
    if (!Number.isFinite(x + y + z)) continue;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    maxZ = Math.max(maxZ, z);
    foregroundCount++;
  }
  if (foregroundCount === 0) return new Uint32Array([input.seedId]);
  const largestExtent = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
  const typicalRadius = medianGaussianRadius(input);
  const margin = Math.max(largestExtent * 0.4, typicalRadius * 12, largestExtent * 0.05, 1e-4);
  const bounds = {
    minX: minX - margin,
    minY: minY - margin,
    minZ: minZ - margin,
    maxX: maxX + margin,
    maxY: maxY + margin,
    maxZ: maxZ + margin
  };
  const diagonal = Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, bounds.maxZ - bounds.minZ);
  const maxGraphNodes = input.maxGraphNodes ?? 12e3;
  let cellSize = Math.max(typicalRadius * 3.5, diagonal / Math.cbrt(maxGraphNodes) * 0.55, 1e-5);
  let cellMap = createCells(input, bounds, cellSize);
  for (let attempt = 0; attempt < 4 && cellMap.size > maxGraphNodes; attempt++) {
    cellSize *= Math.cbrt(cellMap.size / maxGraphNodes) * 1.08;
    cellMap = createCells(input, bounds, cellSize);
  }
  const cells = Array.from(cellMap.values());
  if (cells.length === 0) return new Uint32Array([input.seedId]);
  const cellIndices = /* @__PURE__ */ new Map();
  let seedCell = -1;
  for (let index = 0; index < cells.length; index++) {
    const cell = cells[index];
    cellIndices.set(`${cell.gx},${cell.gy},${cell.gz}`, index);
    if (cell.ids.includes(input.seedId)) seedCell = index;
  }
  if (seedCell < 0) return new Uint32Array([input.seedId]);
  const source = cells.length;
  const sink = source + 1;
  const flow = new DinicMaxFlow(cells.length + 2);
  const colorSigma = input.colorSigma ?? 0.22;
  const smoothness = input.smoothness ?? 2.5;
  for (let index = 0; index < cells.length; index++) {
    const cell = cells[index];
    const hardForeground = index === seedCell || cell.foregroundSeeds > cell.backgroundSeeds;
    const hardBackground = index !== seedCell && cell.backgroundSeeds > cell.foregroundSeeds;
    if (hardForeground) {
      flow.addDirected(source, index, 1e6);
      flow.addDirected(index, sink, 0);
      continue;
    }
    if (hardBackground) {
      flow.addDirected(source, index, 0);
      flow.addDirected(index, sink, 1e6);
      continue;
    }
    const totalHits = cell.foregroundHits + cell.backgroundHits;
    const probability = totalHits > 0 ? clamp((cell.foregroundHits + 1) / (totalHits + 2), 0.02, 0.98) : 0.5;
    const confidence = totalHits > 0 ? Math.min(6, 1 + Math.log1p(totalHits) * 0.35) : 0.35;
    flow.addDirected(source, index, -Math.log(1 - probability) * confidence);
    flow.addDirected(index, sink, -Math.log(probability) * confidence);
  }
  for (let index = 0; index < cells.length; index++) {
    const cell = cells[index];
    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0 && dz === 0) continue;
          if (dz < 0 || dz === 0 && dy < 0 || dz === 0 && dy === 0 && dx <= 0) continue;
          const neighbor = cellIndices.get(`${cell.gx + dx},${cell.gy + dy},${cell.gz + dz}`);
          if (neighbor === void 0) continue;
          const other = cells[neighbor];
          const distance = Math.hypot(cell.x - other.x, cell.y - other.y, cell.z - other.z);
          const spatialSimilarity = Math.exp(-distance / Math.max(cellSize, EPSILON));
          const dr = cell.r - other.r;
          const dg = cell.g - other.g;
          const db = cell.b - other.b;
          const colorSimilarity = Math.exp(-(dr * dr + dg * dg + db * db) / (2 * colorSigma * colorSigma));
          flow.addUndirected(index, neighbor, smoothness * spatialSimilarity * (0.25 + 0.75 * colorSimilarity));
          cell.neighbors.push(neighbor);
          other.neighbors.push(index);
        }
      }
    }
  }
  flow.maxFlow(source, sink);
  const foregroundSide = flow.sourceSide(source);
  const connected = new Uint8Array(cells.length);
  const queue = new Int32Array(cells.length);
  let head = 0;
  let tail = 0;
  queue[tail++] = seedCell;
  connected[seedCell] = 1;
  while (head < tail) {
    const index = queue[head++];
    for (const neighbor of cells[index].neighbors) {
      if (!connected[neighbor] && foregroundSide[neighbor]) {
        connected[neighbor] = 1;
        queue[tail++] = neighbor;
      }
    }
  }
  const selected = [];
  for (let index = 0; index < cells.length; index++) {
    if (connected[index]) for (const id of cells[index].ids) selected.push(id);
  }
  selected.sort((a, b) => a - b);
  return Uint32Array.from(selected);
};

// scripts/cs172_replica_segment.ts
var folder = process.argv[2];
var { width, height, fx, fy } = JSON.parse((0, import_node_fs.readFileSync)(folder + "/camera.json", "utf8"));
var raw = (0, import_node_fs.readFileSync)(folder + "/graph.f32");
var floats = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
var count = floats.length / 9;
var column = (i) => floats.subarray(i * count, (i + 1) * count);
var positions = floats.subarray(0, count * 3);
for (const name of process.argv.slice(3)) {
  const prompt = JSON.parse((0, import_node_fs.readFileSync)(folder + "/" + name + ".json", "utf8"));
  const mask = { ...prompt, width, height, data: new Uint8Array((0, import_node_fs.readFileSync)(folder + "/" + name + ".u8")) };
  const inputs = {
    positions,
    mask,
    anchorNx: prompt.x / width,
    anchorNy: prompt.y / height,
    viewProjection: [2 * fx / width, 0, 0, 0, 0, -2 * fy / height, 0, 0, 0, 0, 1, 1, 0, 0, -0.2, 0],
    viewportWidth: width,
    viewportHeight: height,
    coreRadiusPixels: 6
  };
  const { seedId, foregroundHits, backgroundHits, foregroundSeeds, maskSupport } = projectMaskToGaussianEvidence(inputs);
  if (seedId < 0) throw Error("Empty projection: " + name);
  const ids = segmentGaussianGraph({
    positions,
    seedId,
    foregroundHits,
    backgroundHits,
    foregroundSeeds,
    colorR: column(3),
    colorG: column(4),
    colorB: column(5),
    scale0: column(6),
    scale1: column(7),
    scale2: column(8),
    maxGraphNodes: 12e3,
    colorSigma: 0.14,
    smoothness: 1.7
  });
  const cut = ids.filter((i) => maskSupport[i] !== 0);
  (0, import_node_fs.writeFileSync)(folder + "/" + name + "-ids.bin", cut);
  console.log(name, cut.length, "selected of", maskSupport.reduce((s, x) => s + x, 0), "projected");
}
