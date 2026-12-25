import { statfs } from 'node:fs/promises';
import { availableParallelism, loadavg, totalmem } from 'node:os';

/** The machine this copy of the API runs on, as the system itself reports it. A container's own limit counts first. */
export async function machineNow() {
  const limit = process.constrainedMemory();
  const memory = limit && limit < totalmem() ? limit : totalmem();
  const free = Math.min(process.availableMemory(), memory);
  const disk = await statfs('.').catch(() => null);
  const share = (used: number, of: number) => (of > 0 ? Math.round((used / of) * 100) : null);
  return {
    memoryUsed: share(memory - free, memory),
    /** Over the last 5 minutes. Windows doesn't measure this. */
    processor: process.platform === 'win32' ? null : share(loadavg()[1]!, availableParallelism()),
    diskUsed: disk && share(disk.blocks - disk.bavail, disk.blocks),
  };
}
