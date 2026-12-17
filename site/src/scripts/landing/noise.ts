/** A number between 0 and 1 that looks random and is always the same for a seed. */
export function noise(seed: number): number {
	const n = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
	return n - Math.floor(n);
}
