import type { AdminAssessment } from '@kiosk/validation';
import { Chip } from './parts';

const LEVEL = { high: ['High', 'red'], look: ['Worth a look', 'orange'], low: ['Low', 'grey'] } as const;
export const Score = ({ of: a }: { of: Pick<AdminAssessment, 'score' | 'level'> }) => (
  <span className="flex items-center gap-2 whitespace-nowrap">
    <strong className="tabular-nums">{a.score}</strong>
    <Chip tone={LEVEL[a.level][1]}>{LEVEL[a.level][0]}</Chip>
  </span>
);
