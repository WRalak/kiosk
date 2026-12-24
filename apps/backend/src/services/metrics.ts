/** How this running copy of the API has been answering. Kept in memory: a restart starts it again. */
const MINUTES = 15;
const MOST = 20_000;
interface Answer {
  at: number;
  route: string;
  ms: number;
  status: number;
}
let answers: Answer[] = [];

export function answered(route: string, ms: number, status: number, at = Date.now()): void {
  answers.push({ at, route, ms, status });
  if (answers.length > MOST) answers = answers.slice(-MOST / 2);
}

const point = (sorted: number[], share: number) =>
  sorted.length
    ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]! * 10) / 10
    : null;

export function answersLately(now = Date.now()) {
  answers = answers.filter((a) => a.at >= now - MINUTES * 60_000);
  const times = (of: Answer[]) => of.map((a) => a.ms).sort((x, y) => x - y);
  const byRoute = new Map<string, Answer[]>();
  for (const a of answers) byRoute.set(a.route, [...(byRoute.get(a.route) ?? []), a]);
  const all = times(answers);
  return {
    minutes: MINUTES,
    requests: answers.length,
    errors: answers.filter((a) => a.status >= 500).length,
    refused: answers.filter((a) => a.status >= 400 && a.status < 500).length,
    half: point(all, 0.5),
    slowest: point(all, 0.95),
    routes: [...byRoute]
      .map(([route, of]) => ({
        route,
        requests: of.length,
        errors: of.filter((a) => a.status >= 500).length,
        p95: point(times(of), 0.95) ?? 0,
      }))
      .sort((a, b) => b.p95 - a.p95)
      .slice(0, 15),
  };
}
