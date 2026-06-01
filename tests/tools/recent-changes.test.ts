import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('execa', () => ({
  execa: vi.fn(),
}));

import { execa } from 'execa';
import { recentChanges } from '../../src/tools/recent-changes.js';

const mockedExeca = vi.mocked(execa);

const SEP = 'COMMIT_SEP';

/** Build a realistic git log --stat --format=... output for the given commits. */
function buildGitOutput(
  commits: Array<{
    hash: string;
    author: string;
    date: string;
    subject: string;
    files: Array<{ name: string; stat: string }>;
  }>
): string {
  return commits
    .map((c) => {
      const fileLines = c.files
        .map((f) => ` ${f.name} | ${f.stat}`)
        .join('\n');
      const summary = `${c.files.length} file${c.files.length !== 1 ? 's' : ''} changed`;
      const statSection =
        c.files.length > 0 ? `\n${fileLines}\n ${summary}\n` : '\n';
      return `${SEP}${c.hash}\n${c.author}\n${c.date}\n${c.subject}${statSection}`;
    })
    .join('\n');
}

const ROOT = process.cwd();

beforeEach(() => {
  mockedExeca.mockReset();
});

describe('recentChanges', () => {
  it('returns a Commit with correct fields and files_changed for a single commit', async () => {
    const stdout = buildGitOutput([
      {
        hash: 'abc1234567890123456789012345678901234567',
        author: 'Alice Developer',
        date: '2024-01-15T10:00:00+00:00',
        subject: 'feat: add recent_changes tool',
        files: [
          { name: 'src/tools/recent-changes.ts', stat: '52 ++++++++++++++' },
          { name: 'src/server.ts', stat: '12 +++' },
        ],
      },
    ]);

    mockedExeca.mockResolvedValueOnce({ exitCode: 0, stdout, stderr: '' } as never);

    const commits = await recentChanges({ root_dir: ROOT, limit: 20 });

    expect(commits).toHaveLength(1);
    const c = commits[0]!;
    expect(c.hash).toBe('abc1234567890123456789012345678901234567');
    expect(c.author).toBe('Alice Developer');
    expect(c.date_iso).toBe('2024-01-15T10:00:00+00:00');
    expect(c.subject).toBe('feat: add recent_changes tool');
    expect(c.files_changed).toEqual([
      'src/tools/recent-changes.ts',
      'src/server.ts',
    ]);
  });

  it('returns empty array when stdout is empty (no commits in repo)', async () => {
    mockedExeca.mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' } as never);

    const commits = await recentChanges({ root_dir: ROOT, limit: 20 });
    expect(commits).toEqual([]);
  });

  it('returns at most `limit` commits and passes -n to git', async () => {
    // Mock returns empty output — we only care about the git invocation args
    mockedExeca.mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' } as never);

    await recentChanges({ root_dir: ROOT, limit: 10 });

    const args = mockedExeca.mock.calls[0]![1] as string[];
    const nIdx = args.indexOf('-n');
    expect(nIdx).not.toBe(-1);
    expect(args[nIdx + 1]).toBe('10');
  });

  it('passes --since=<date> when since is provided', async () => {
    mockedExeca.mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' } as never);

    await recentChanges({
      root_dir: ROOT,
      limit: 20,
      since: '2024-06-01T00:00:00Z',
    });

    const args = mockedExeca.mock.calls[0]![1] as string[];
    expect(args.some((a) => a === '--since=2024-06-01T00:00:00Z')).toBe(true);
  });

  it('returns [] when since is set to a far-future date (git returns no output)', async () => {
    mockedExeca.mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' } as never);

    const commits = await recentChanges({
      root_dir: ROOT,
      limit: 20,
      since: '2099-01-01T00:00:00Z',
    });

    expect(commits).toEqual([]);
  });

  it('passes -- path_filter when path_filter is provided', async () => {
    mockedExeca.mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' } as never);

    await recentChanges({ root_dir: ROOT, limit: 20, path_filter: 'src/' });

    const args = mockedExeca.mock.calls[0]![1] as string[];
    const ddIdx = args.indexOf('--');
    expect(ddIdx).not.toBe(-1);
    expect(args[ddIdx + 1]).toBe('src/');
  });

  it('omits -- separator when path_filter is not provided', async () => {
    mockedExeca.mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' } as never);

    await recentChanges({ root_dir: ROOT, limit: 20 });

    const args = mockedExeca.mock.calls[0]![1] as string[];
    expect(args).not.toContain('--');
  });

  it('throws when git exits with a non-zero code', async () => {
    mockedExeca.mockResolvedValueOnce({
      exitCode: 128,
      stdout: '',
      stderr: 'fatal: not a git repository',
    } as never);

    await expect(
      recentChanges({ root_dir: ROOT, limit: 20 })
    ).rejects.toThrow('git log failed (exit code 128)');
  });

  it('returns multiple commits preserving git log order', async () => {
    const stdout = buildGitOutput([
      {
        hash: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        author: 'Alice',
        date: '2024-02-01T12:00:00+00:00',
        subject: 'first commit',
        files: [{ name: 'a.ts', stat: '1 +' }],
      },
      {
        hash: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        author: 'Bob',
        date: '2024-02-02T12:00:00+00:00',
        subject: 'second commit',
        files: [{ name: 'b.ts', stat: '2 ++' }],
      },
    ]);

    mockedExeca.mockResolvedValueOnce({ exitCode: 0, stdout, stderr: '' } as never);

    const commits = await recentChanges({ root_dir: ROOT, limit: 20 });

    expect(commits).toHaveLength(2);
    expect(commits[0]!.hash).toBe('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(commits[0]!.files_changed).toEqual(['a.ts']);
    expect(commits[1]!.hash).toBe('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
    expect(commits[1]!.files_changed).toEqual(['b.ts']);
  });

  it('returns empty files_changed for a commit with no stat lines (e.g. merge commit)', async () => {
    const stdout = `${SEP}cccccccccccccccccccccccccccccccccccccccc\nCharlie\n2024-03-01T00:00:00+00:00\nMerge branch 'main'\n`;

    mockedExeca.mockResolvedValueOnce({ exitCode: 0, stdout, stderr: '' } as never);

    const commits = await recentChanges({ root_dir: ROOT, limit: 20 });

    expect(commits).toHaveLength(1);
    expect(commits[0]!.files_changed).toEqual([]);
  });

  it('uses --format string that embeds COMMIT_SEP as a block delimiter', async () => {
    mockedExeca.mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' } as never);

    await recentChanges({ root_dir: ROOT, limit: 5 });

    const args = mockedExeca.mock.calls[0]![1] as string[];
    const formatArg = args.find((a) => a.startsWith('--format='));
    expect(formatArg).toBeDefined();
    expect(formatArg).toContain('COMMIT_SEP');
    expect(formatArg).toContain('%H');
    expect(formatArg).toContain('%aN');
    expect(formatArg).toContain('%aI');
    expect(formatArg).toContain('%s');
  });
});
