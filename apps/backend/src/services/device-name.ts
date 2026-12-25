const BROWSERS: [RegExp, string][] = [
  [/Edg(?:e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];
const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPad/, 'iPhone or iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Mac OS X|Macintosh/, 'Mac'],
  [/CrOS/, 'Chromebook'],
  [/Linux/, 'Linux'],
];
const pick = (list: [RegExp, string][], agent: string) => list.find(([look]) => look.test(agent))?.[1];

/** A few plain words for what a browser says it is, such as "Chrome on Windows". Browsers can lie, so it proves nothing. */
export function deviceName(agent: string): string {
  const [browser, system] = [pick(BROWSERS, agent), pick(SYSTEMS, agent)];
  return browser && system ? `${browser} on ${system}` : (browser ?? system ?? 'Something else');
}
