import { State } from '../splat-state';

type BinaryMask = {
	data: Uint8Array;
	width: number;
	height: number;
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
};

type GaussianMaskProjectionInput = {
	positions: Float32Array;
	viewProjection: ArrayLike<number>;
	mask: BinaryMask;
	anchorNx: number;
	anchorNy: number;
	viewportWidth: number;
	viewportHeight: number;
	coreRadiusPixels: number;
	state?: Uint8Array;
	depthGridMaxDimension?: number;
	depthTolerance?: number;
};

type ProjectedEvidence = {
	foregroundHits: Uint32Array;
	backgroundHits: Uint32Array;
	foregroundSeeds: Uint8Array;
	backgroundSeeds: Uint8Array;
	maskSupport: Uint8Array;
	seedId: number;
	seedDistanceSq: number;
	visibleCount: number;
};

const project = (positions: Float32Array, id: number, matrix: ArrayLike<number>) => {
	const x = positions[id * 3];
	const y = positions[id * 3 + 1];
	const z = positions[id * 3 + 2];
	const clipX = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
	const clipY = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
	const clipZ = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14];
	const clipW = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
	if (!Number.isFinite(clipX + clipY + clipZ + clipW) || clipW <= 1e-8) return undefined;
	return {
		nx: clipX / clipW * 0.5 + 0.5,
		ny: -clipY / clipW * 0.5 + 0.5,
		depth: clipZ / clipW
	};
};

/**
 * Lifts a 2D mask to approximately visible Gaussian centers without a GPU
 * readback. A coarse screen-space depth grid rejects centers hidden behind
 * the first surface, while preserving several nearby Gaussian layers.
 * @param {GaussianMaskProjectionInput} input - Projection, mask, and Gaussian data.
 * @returns {ProjectedEvidence} Per-Gaussian foreground/background evidence.
 */
const projectMaskToGaussianEvidence = (input: GaussianMaskProjectionInput): ProjectedEvidence => {
	const {
		positions,
		viewProjection,
		mask,
		anchorNx,
		anchorNy,
		viewportWidth,
		viewportHeight,
		coreRadiusPixels,
		state
	} = input;
	const count = Math.floor(positions.length / 3);
	const foregroundHits = new Uint32Array(count);
	const backgroundHits = new Uint32Array(count);
	const foregroundSeeds = new Uint8Array(count);
	const backgroundSeeds = new Uint8Array(count);
	const maskSupport = new Uint8Array(count);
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

	for (let id = 0; id < count; id++) {
		if (state && (state[id] & (State.locked | State.deleted)) !== 0) continue;
		const point = project(positions, id, viewProjection);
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
	const depthTolerance = Math.max(0, input.depthTolerance ?? 0.008);
	const anchorX = anchorNx * viewportWidth;
	const anchorY = anchorNy * viewportHeight;
	let seedId = -1;
	let seedDistanceSq = Infinity;
	let visibleCount = 0;

	for (let id = 0; id < count; id++) {
		if (state && (state[id] & (State.locked | State.deleted)) !== 0) continue;
		const point = project(positions, id, viewProjection);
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
			// Visible centers immediately around the SAM silhouette are reliable
			// negatives. Making that ring hard prevents the 3D smoothness term
			// from spilling from a small object into an adjacent wall or floor.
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
		foregroundHits[seedId] = Math.max(foregroundHits[seedId], 10_000);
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

export { projectMaskToGaussianEvidence };
export type { BinaryMask, GaussianMaskProjectionInput, ProjectedEvidence };
