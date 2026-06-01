import { execa } from 'execa';
import { resolve } from 'path';
import {
  CommitSchema,
  type Commit,
  type RecentChangesInput,
} from '../schemas/recent-changes.js';

const COMMIT_SEP = 'COMMIT_SEP';

function parseBlock(block: string): Commit | null {
  const lines = block.split('\n');

  // Skip any leading blank lines that may follow the separator
  let idx = 0;
  while (idx < lines.length && lines[idx]!.trim() === '') {
    idx++;
  }

  // Need at least hash + author + date + subject
  if (idx + 3 >= lines.length) return null;

  const hash = lines[idx]!.trim();
  const author = lines[idx + 1]!.trim();
  const date_iso = lines[idx + 2]!.trim();
  const subject = lines[idx + 3]!.trim();

  if (!hash || !/^[0-9a-f]{7,40}$/.test(hash)) return null;
  if (!author || !date_iso) return null;

  // --stat emits lines like " src/foo.ts | 10 ++++++----"
  // The summary line ("N files changed, ...") never contains " | "
  const files_changed: string[] = [];
  for (let i = idx + 4; i < lines.length; i++) {
    const line = lines[i]!;
    const pipeIdx = line.indexOf(' | ');
    if (pipeIdx > 0) {
      const filename = line.slice(0, pipeIdx).trim();
      if (filename) files_changed.push(filename);
    }
  }

  return CommitSchema.parse({ hash, author, date_iso, subject, files_changed });
}

export async function recentChanges(input: RecentChangesInput): Promise<Commit[]> {
  const rootDir = resolve(input.root_dir);

  const format = `${COMMIT_SEP}%H%n%aN%n%aI%n%s`;

  const args: string[] = [
    'log',
    `--format=${format}`,
    '--stat',
    '-n',
    String(input.limit),
  ];

  if (input.since !== undefined) {
    args.push(`--since=${input.since}`);
  }

  if (input.path_filter !== undefined) {
    args.push('--', input.path_filter);
  }

  const result = await execa('git', args, { cwd: rootDir, reject: false });

  if (result.exitCode !== 0) {
    throw new Error(
      `git log failed (exit code ${String(result.exitCode)}): ${result.stderr}`
    );
  }

  if (!result.stdout) return [];

  const commits: Commit[] = [];
  for (const block of result.stdout.split(COMMIT_SEP)) {
    if (block.trim() === '') continue;
    const commit = parseBlock(block);
    if (commit !== null) commits.push(commit);
  }

  return commits;
}
