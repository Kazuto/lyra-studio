// "Report a problem…": what the GitHub bug form gets filled in with. The renderer shows all of it before the
// browser opens the issue, and the user can still change it there before submitting.
import { homedir } from 'node:os';
import { GITHUB_URL } from '../shared/github';
import type { ProblemReport } from '../shared/ipc-contract';
import { logTail } from './log';
import { lastAlignProvider } from './ml/align-job';
import { appInfo } from './system-info';

const LOG_LINES = 50;
/** GitHub turns longer new-issue URLs away. */
const MAX_URL_LENGTH = 7000;

export function problemReport(): ProblemReport {
  const fields = {
    ...appInfo(),
    provider: lastAlignProvider() ?? 'not used since the app started',
    logs: withoutHome(logTail(LOG_LINES).join('\n'), homedir()),
  };

  return { ...fields, ...issueUrl(fields) };
}

/** `text` with the home folder written as ~, since it usually holds the user's name. */
export function withoutHome(text: string, home: string): string {
  // A home of "/" would turn every path into nonsense.
  if (home.length < 2) return text;

  return [home, home.replaceAll('\\', '/')].reduce((out, h) => out.split(h).join('~'), text);
}

/** The new-issue URL with the bug form filled in; the oldest log lines go until it fits. */
export function issueUrl(
  fields: Omit<ProblemReport, 'url'>,
  maxLength = MAX_URL_LENGTH,
): { url: string; logs: string } {
  const build = (logs: string) => {
    const query = new URLSearchParams({
      template: 'bug.yml',
      version: fields.version,
      os: fields.os,
      provider: fields.provider,
      logs,
    });

    return `${GITHUB_URL}/issues/new?${query}`;
  };

  let lines = fields.logs.split('\n');

  while (lines.length > 0 && build(lines.join('\n')).length > maxLength) lines = lines.slice(1);

  const logs = lines.join('\n');

  return { url: build(logs), logs };
}
