import { execa } from 'execa';
import { resolve, relative, isAbsolute } from 'path';
import { BlameHunkSchema, type BlameHunk, type GitBlameInput } from '../schemas/git-blame.js';

interface RawBlameEntry {
  sha: string;
  resultLine: number;
  author: string;
  authorEmail: string;
  authorTimestamp: number;
  content: string;
}

/**
 * Parses the output of `git blame --porcelain`.
 *
 * Porcelain format: each file line has a header (`<sha> <orig> <final> [<count>]`),
 * metadata lines, and a tab-prefixed content line. Metadata is emitted only for
 * the first occurrence of each SHA; subsequent occurrences reuse the cached values.
 */
function parsePorcelain(stdout: string): RawBlameEntry[] {
  const lines = stdout.split('\n');
  const entries: RawBlameEntry[] = [];
  // Cache populated on first occurrence of each SHA in this blame run
  const commitCache = new Map<string, { author: string; authorEmail: string; authorTimestamp: number }>();

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';

    // Header: 40-char hex SHA, then original-line, then final-line, optionally num-lines
    const headerMatch = /^([0-9a-f]{40}) \d+ (\d+)/.exec(line);
    if (headerMatch === null) {
      i++;
      continue;
    }

    const sha = headerMatch[1]!;
    const resultLine = parseInt(headerMatch[2]!, 10);
    i++;

    // Start from cached metadata; fresh metadata below overwrites as needed
    const cached = commitCache.get(sha);
    let currentAuthor = cached?.author ?? '';
    let currentAuthorEmail = cached?.authorEmail ?? '';
    let currentTimestamp = cached?.authorTimestamp ?? 0;

    // Consume metadata and the tab-prefixed content line
    while (i < lines.length) {
      const metaLine = lines[i] ?? '';

      if (metaLine.startsWith('\t')) {
        if (!commitCache.has(sha)) {
          commitCache.set(sha, {
            author: currentAuthor,
            authorEmail: currentAuthorEmail,
            authorTimestamp: currentTimestamp,
          });
        }
        entries.push({
          sha,
          resultLine,
          author: currentAuthor,
          authorEmail: currentAuthorEmail,
          authorTimestamp: currentTimestamp,
          content: metaLine.slice(1),
        });
        i++;
        break;
      }

      if (metaLine.startsWith('author ') && !metaLine.startsWith('author-')) {
        currentAuthor = metaLine.slice('author '.length);
      } else if (metaLine.startsWith('author-mail ')) {
        const raw = metaLine.slice('author-mail '.length).trim();
        currentAuthorEmail =
          raw.startsWith('<') && raw.endsWith('>') ? raw.slice(1, -1) : raw;
      } else if (metaLine.startsWith('author-time ')) {
        currentTimestamp = parseInt(metaLine.slice('author-time '.length), 10);
      }

      i++;
    }
  }

  return entries;
}

function groupIntoHunks(entries: RawBlameEntry[]): BlameHunk[] {
  const hunks: BlameHunk[] = [];
  let groupStart = 0;

  while (groupStart < entries.length) {
    const sha = entries[groupStart]!.sha;
    let groupEnd = groupStart;

    while (
      groupEnd + 1 < entries.length &&
      entries[groupEnd + 1]!.sha === sha
    ) {
      groupEnd++;
    }

    const first = entries[groupStart]!;
    const last = entries[groupEnd]!;
    const lines = entries.slice(groupStart, groupEnd + 1).map((e) => e.content);

    hunks.push(
      BlameHunkSchema.parse({
        commitHash: sha,
        author: first.author,
        authorEmail: first.authorEmail,
        timestamp: new Date(first.authorTimestamp * 1000).toISOString(),
        lineStart: first.resultLine,
        lineEnd: last.resultLine,
        lines,
      })
    );

    groupStart = groupEnd + 1;
  }

  return hunks;
}

export async function gitBlame(input: GitBlameInput): Promise<BlameHunk[]> {
  const rootDir = resolve(input.root_dir);
  const absFile = resolve(rootDir, input.file_path);
  const rel = relative(rootDir, absFile);

  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error('path outside root');
  }

  const blameArgs: string[] = ['blame', '--porcelain'];

  if (input.line_start !== undefined || input.line_end !== undefined) {
    const start = input.line_start !== undefined ? String(input.line_start) : '';
    const end = input.line_end !== undefined ? String(input.line_end) : '';
    blameArgs.push('-L', `${start},${end}`);
  }

  blameArgs.push('--', absFile);

  const result = await execa('git', blameArgs, { cwd: rootDir, reject: false });

  if (result.exitCode !== 0) {
    throw new Error(
      `git blame failed (exit code ${String(result.exitCode)}): ${result.stderr}`
    );
  }

  if (!result.stdout) {
    return [];
  }

  return groupIntoHunks(parsePorcelain(result.stdout));
}
