/** The phone's ordinary storage, in memory. */
export const disk = new Map<string, string>();
export default {
  getItem: async (k: string) => disk.get(k) ?? null,
  setItem: async (k: string, v: string) => void disk.set(k, v),
  removeItem: async (k: string) => void disk.delete(k),
  getAllKeys: async () => [...disk.keys()],
};
