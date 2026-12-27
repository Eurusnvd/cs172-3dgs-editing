import { State } from '../splat-state';

const SH_C0 = 0.28209479177387814;
const EPSILON = 1e-8;

type FloodMask = {
	data: Uint8Array;
	width: number;
	height: number;
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
	pixelCount: number;
};

type GaussianCutInput = {
	positions: Float32Array;
	colorR?: Float32Array;
	colorG?: Float32Array;
	colorB?: Float32Array;
	scale0?: Float32Array;
	scale1?: Float32Array;
	scale2?: Float32Array;
	state?: Uint8Array;
	seedId: number;
	foregroundHits: Uint32Array;
	backgroundHits: Uint32Array;
	foregroundSeeds?: Uint8Array;
	backgroundSeeds?: Uint8Array;
	maxGraphNodes?: number;
	colorSigma?: number;
	smoothness?: number;
};

type Cell = {
	gx: number;
	gy: number;
	gz: number;
	ids: number[];
	x: number;
	y: number;
	z: number;
	r: number;
	g: number;
	b: number;
	foregroundHits: number;
	backgroundHits: number;
	foregroundSeeds: number;
	backgroundSeeds: number;
	neighbors: number[];
};

type FlowEdge = {
	to: number;
	reverse: number;
	capacity: number;
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const colorDistance = (data: Uint8Array, a: number, b: number) => {
	const dr = data[a] - data[b];
	const dg = data[a + 1] - data[b + 1];
	const db = data[a + 2] - data[b + 2];
	return Math.sqrt(dr * dr + dg * dg + db * db) / 441.67295593;
};

/**
 * Returns the connected image region containing the click. This is the
 * training-free mask provider used by the first version; SAM can replace it
 * without changing the 2D-to-3D or graph-cut stages.
 * @param {Uint8Array} rgba - Top-left-origin RGBA render of the current viewport.
 * @param {number} width - Image width in pixels.
 * @param {number} height - Image height in pixels.
 * @param {number} seedX - Click X coordinate in image pixels.
 * @param {number} seedY - Click Y coordinate in image pixels.
 * @param {number} sensitivity - Normalized color-distance threshold.
 * @returns {FloodMask} The connected coarse foreground mask and its bounds.
 */
const buildAppearanceFloodMask = (
	rgba: Uint8Array,
	width: number,
	height: number,
	seedX: number,
	seedY: number,
	sensitivity = 0.16
): FloodMask => {
	const data = new Uint8Array(Math.max(0, width * height));
	const empty: FloodMask = {
		data,
		width,
		height,
		minX: 0,
		minY: 0,
		maxX: -1,
		maxY: -1,
		pixelCount: 0
	};

	if (width <= 0 || height <= 0 || rgba.length < width * height * 4) return empty;

	const x0 = clamp(Math.floor(seedX), 0, width - 1);
	const y0 = clamp(Math.floor(seedY), 0, height - 1);
	const seedPixel = y0 * width + x0;
	const seedOffset = seedPixel * 4;
	const seedAlpha = rgba[seedOffset + 3];
	if (seedAlpha < 4) return empty;

	const queue = new Int32Array(width * height);
	const visited = new Uint8Array(width * height);
	let head = 0;
	let tail = 0;
	let minX = x0;
	let minY = y0;
	let maxX = x0;
	let maxY = y0;
	let pixelCount = 0;
	queue[tail++] = seedPixel;
	visited[seedPixel] = 1;

	const seedLimit = sensitivity * 2.4;
	const localLimit = sensitivity * 0.7;
	const alphaLimit = Math.max(20, sensitivity * 255 * 1.5);
	while (head < tail) {
		const pixel = queue[head++];
		const x = pixel % width;
		const y = Math.floor(pixel / width);
		const offset = pixel * 4;
		data[pixel] = 1;
		pixelCount++;
		minX = Math.min(minX, x);
		minY = Math.min(minY, y);
		maxX = Math.max(maxX, x);
		maxY = Math.max(maxY, y);

		// eslint-disable-next-line no-loop-func
		const visit = (next: number) => {
			if (visited[next]) return;
			visited[next] = 1;
			const nextOffset = next * 4;
			if (rgba[nextOffset + 3] < 4 || Math.abs(rgba[nextOffset + 3] - seedAlpha) > alphaLimit) return;
			const fromSeed = colorDistance(rgba, seedOffset, nextOffset);
			const fromCurrent = colorDistance(rgba, offset, nextOffset);
			if (fromSeed <= sensitivity || (fromSeed <= seedLimit && fromCurrent <= localLimit)) {
				queue[tail++] = next;
			}
		};

		if (x > 0) visit(pixel - 1);
		if (x + 1 < width) visit(pixel + 1);
		if (y > 0) visit(pixel - width);
		if (y + 1 < height) visit(pixel + width);
	}

	return { data, width, height, minX, minY, maxX, maxY, pixelCount };
};

class DinicMaxFlow {
	private graph: FlowEdge[][];
	private level: Int32Array;
	private cursor: Int32Array;

	constructor(size: number) {
		this.graph = Array.from({ length: size }, (): FlowEdge[] => []);
		this.level = new Int32Array(size);
		this.cursor = new Int32Array(size);
	}

	addDirected(from: number, to: number, capacity: number) {
		const forward: FlowEdge = { to, reverse: this.graph[to].length, capacity };
		const reverse: FlowEdge = { to: from, reverse: this.graph[from].length, capacity: 0 };
		this.graph[from].push(forward);
		this.graph[to].push(reverse);
	}

	addUndirected(a: number, b: number, capacity: number) {
		const ab: FlowEdge = { to: b, reverse: this.graph[b].length, capacity };
		const ba: FlowEdge = { to: a, reverse: this.graph[a].length, capacity };
		this.graph[a].push(ab);
		this.graph[b].push(ba);
	}

	private buildLevels(source: number, sink: number) {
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

	private push(node: number, sink: number, available: number): number {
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

	maxFlow(source: number, sink: number) {
		while (this.buildLevels(source, sink)) {
			this.cursor.fill(0);
			while (this.push(source, sink, Number.MAX_SAFE_INTEGER) > EPSILON) {
				// Drain the current level graph.
			}
		}
	}

	sourceSide(source: number) {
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
}

const displayColor = (value: number) => clamp(0.5 + SH_C0 * (Number.isFinite(value) ? value : 0), 0, 1);

const medianGaussianRadius = (input: GaussianCutInput) => {
	const { scale0, scale1, scale2, positions } = input;
	if (!scale0 || !scale1 || !scale2) return 0;
	const values: number[] = [];
	const count = positions.length / 3;
	const step = Math.max(1, Math.floor(count / 4096));
	for (let i = 0; i < count; i += step) {
		const radius = Math.exp(Math.max(scale0[i], scale1[i], scale2[i]));
		if (Number.isFinite(radius) && radius > 0) values.push(radius);
	}
	if (values.length === 0) return 0;
	values.sort((a, b) => a - b);
	return values[Math.floor(values.length / 2)];
};

const createCells = (
	input: GaussianCutInput,
	bounds: { minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number },
	cellSize: number
) => {
	const {
		positions,
		colorR,
		colorG,
		colorB,
		state,
		foregroundHits,
		backgroundHits,
		foregroundSeeds,
		backgroundSeeds
	} = input;
	const cells = new Map<string, Cell>();
	for (let id = 0; id < positions.length / 3; id++) {
		if (state && (state[id] & (State.locked | State.deleted)) !== 0) continue;
		const x = positions[id * 3];
		const y = positions[id * 3 + 1];
		const z = positions[id * 3 + 2];
		if (!Number.isFinite(x + y + z) || x < bounds.minX || x > bounds.maxX ||
			y < bounds.minY || y > bounds.maxY || z < bounds.minZ || z > bounds.maxZ) continue;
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

/**
 * Runs a voxel-coarsened local s/t graph cut.
 * @param {GaussianCutInput} input - Gaussian attributes plus screen-derived foreground evidence.
 * @returns {Uint32Array} Original Gaussian IDs belonging to the clicked foreground component.
 */
const segmentGaussianGraph = (input: GaussianCutInput): Uint32Array => {
	const count = input.positions.length / 3;
	if (input.seedId < 0 || input.seedId >= count || input.foregroundHits.length < count || input.backgroundHits.length < count) {
		return new Uint32Array();
	}
	if (input.state && (input.state[input.seedId] & (State.locked | State.deleted)) !== 0) return new Uint32Array();

	let minX = Infinity;
	let minY = Infinity;
	let minZ = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	let maxZ = -Infinity;
	let foregroundCount = 0;
	for (let id = 0; id < count; id++) {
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
	const maxGraphNodes = input.maxGraphNodes ?? 12_000;
	let cellSize = Math.max(typicalRadius * 3.5, diagonal / Math.cbrt(maxGraphNodes) * 0.55, 1e-5);
	let cellMap = createCells(input, bounds, cellSize);
	for (let attempt = 0; attempt < 4 && cellMap.size > maxGraphNodes; attempt++) {
		cellSize *= Math.cbrt(cellMap.size / maxGraphNodes) * 1.08;
		cellMap = createCells(input, bounds, cellSize);
	}

	const cells = Array.from(cellMap.values());
	if (cells.length === 0) return new Uint32Array([input.seedId]);
	const cellIndices = new Map<string, number>();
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
			flow.addDirected(source, index, 1_000_000);
			flow.addDirected(index, sink, 0);
			continue;
		}
		if (hardBackground) {
			flow.addDirected(source, index, 0);
			flow.addDirected(index, sink, 1_000_000);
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
					if (dz < 0 || (dz === 0 && dy < 0) || (dz === 0 && dy === 0 && dx <= 0)) continue;
					const neighbor = cellIndices.get(`${cell.gx + dx},${cell.gy + dy},${cell.gz + dz}`);
					if (neighbor === undefined) continue;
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

	const selected: number[] = [];
	for (let index = 0; index < cells.length; index++) {
		// Dense cells can exceed the engine's function argument limit.
		if (connected[index]) for (const id of cells[index].ids) selected.push(id);
	}
	selected.sort((a, b) => a - b);
	return Uint32Array.from(selected);
};

export { buildAppearanceFloodMask, segmentGaussianGraph };
export type { FloodMask, GaussianCutInput };
