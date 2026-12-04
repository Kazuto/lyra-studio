import { expect, test } from 'vitest';
import { isTrustedUrl, originOf } from './trust';

test('originOf handles custom schemes that Node calls opaque', () => {
  expect(new URL('lyra-app://app/index.html').origin).toBe('null'); // why originOf exists
  expect(originOf('lyra-app://app/index.html')).toBe('lyra-app://app');
  expect(originOf('http://localhost:5173/src/main.ts')).toBe('http://localhost:5173');
  expect(originOf('about:blank')).toBeNull();
  expect(originOf('not a url')).toBeNull();
});

test.each([
  ['lyra-app://app/index.html', undefined, true],
  ['lyra-app://app/export.html', undefined, true],
  ['lyra-app://evil/index.html', undefined, false],
  ['http://localhost:5173/', 'http://localhost:5173', true],
  ['http://localhost:5173/', undefined, false],
  ['http://localhost:5174/', 'http://localhost:5173', false],
  ['https://example.com/', 'http://localhost:5173', false],
  ['file:///etc/passwd', undefined, false],
  ['', undefined, false],
] as const)('isTrustedUrl(%s, dev=%s) = %s', (url, dev, expected) => {
  expect(isTrustedUrl(url, dev)).toBe(expected);
});
