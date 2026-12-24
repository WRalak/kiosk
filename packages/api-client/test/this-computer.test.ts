import { expect, it } from 'vitest';
import { onThisComputer } from '../src/this-computer';

it('lets a real phone reach the API on the developer’s computer', () => {
  expect(onThisComputer('http://localhost:8787', '192.168.1.20:8081')).toBe('http://192.168.1.20:8787');
  expect(onThisComputer('http://localhost:8787/v1/files/a?b=1', '192.168.1.20:8081')).toBe(
    'http://192.168.1.20:8787/v1/files/a?b=1',
  );
});
it('changes nothing in a finished app, in a browser, through a tunnel or for a real address', () => {
  for (const from of [undefined, 'localhost:8081', '127.0.0.1:8081', 'abc.exp.direct'])
    expect(onThisComputer('http://localhost:8787', from)).toBe('http://localhost:8787');
  for (const url of ['https://api.example.test', 'http://localhost.example.test'])
    expect(onThisComputer(url, '192.168.1.20:8081')).toBe(url);
});
