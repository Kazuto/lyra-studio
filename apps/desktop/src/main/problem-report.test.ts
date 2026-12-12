import { expect, test, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '/nonexistent', getVersion: () => '0.3.0' } }));
vi.mock('./ml/align-job', () => ({ lastAlignProvider: () => null }));
const { issueUrl, withoutHome } = await import('./problem-report');
const { prettyName } = await import('./system-info');

test('the home folder becomes ~, also written with forward slashes', () => {
  expect(withoutHome('/home/mira/Songs/a.lyra and /home/mira', '/home/mira')).toBe('~/Songs/a.lyra and ~');
  expect(withoutHome('C:\\Users\\Mira\\x and C:/Users/Mira/y', 'C:\\Users\\Mira')).toBe('~\\x and ~/y');
  expect(withoutHome('/etc/passwd', '/')).toBe('/etc/passwd');
});

test('the issue URL fills in the bug form and drops the oldest log lines to fit', () => {
  const fields = {
    version: '0.3.0',
    os: 'Arch Linux (kernel 6.18) x64',
    provider: 'cpu',
    logs: 'first\nsecond & third',
  };
  const { url, logs } = issueUrl(fields);
  const query = new URL(url).searchParams;

  expect(url.startsWith('https://github.com/Kazuto/lyra-studio/issues/new?')).toBe(true);
  expect(Object.fromEntries(query)).toEqual({ template: 'bug.yml', ...fields });
  expect(logs).toBe(fields.logs);

  const long = {
    ...fields,
    logs: Array.from({ length: 200 }, (_, i) => `line ${i} ${'x'.repeat(60)}`).join('\n'),
  };
  const cut = issueUrl(long, 7000);

  expect(cut.url.length).toBeLessThanOrEqual(7000);
  expect(cut.logs.endsWith(`line 199 ${'x'.repeat(60)}`)).toBe(true);
  expect(new URL(cut.url).searchParams.get('logs')).toBe(cut.logs);
});

test('the Linux distribution comes from os-release', () => {
  expect(prettyName('NAME="Ubuntu"\nPRETTY_NAME="Ubuntu 24.04.1 LTS"\nID=ubuntu\n')).toBe(
    'Ubuntu 24.04.1 LTS',
  );
  expect(prettyName('PRETTY_NAME=Arch\n')).toBe('Arch');
  expect(prettyName('NAME=Gentoo\n')).toBeNull();
});
