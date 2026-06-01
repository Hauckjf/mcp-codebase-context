import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('execa', () => ({
  execa: vi.fn(),
}));

import { execa } from 'execa';
import { gitBlame } from '../../src/tools/git-blame.js';

const mockedExeca = vi.mocked(execa);

// Two commits: SHA aaa... owns lines 1-2, SHA bbb... owns line 3
const PORCELAIN_TWO_COMMITS = [
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa 1 1 2',
  'author Alice Developer',
  'author-mail <alice@example.com>',
  'author-time 1700000000',
  'author-tz +0000',
  'committer Alice Developer',
  'committer-mail <alice@example.com>',
  'committer-time 1700000000',
  'committer-tz +0000',
  'summary initial commit',
  'filename src/index.ts',
  '\tconst x = 1;',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa 2 2',
  'filename src/index.ts',
  '\tconst y = 2;',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb 3 3 1',
  'author Bob Contributor',
  'author-mail <bob@example.com>',
  'author-time 1700100000',
  'author-tz +0000',
  'committer Bob Contributor',
  'committer-mail <bob@example.com>',
  'committer-time 1700100000',
  'committer-tz +0000',
  'summary add third line',
  'filename src/index.ts',
  '\tconst z = 3;',
].join('\n');

const ROOT = process.cwd();

beforeEach(() => {
  mockedExeca.mockReset();
});

describe('gitBlame', () => {
  it('returns BlameHunk[] with correct structure for a committed file', async () => {
    mockedExeca.mockResolvedValueOnce({
      exitCode: 0,
      stdout: PORCELAIN_TWO_COMMITS,
      stderr: '',
    } as never);

    const hunks = await gitBlame({ root_dir: ROOT, file_path: 'src/index.ts' });

    expect(hunks).toHaveLength(2);

    const first = hunks[0]!;
    expect(first.commitHash).toBe('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(first.author).toBe('Alice Developer');
    expect(first.authorEmail).toBe('alice@example.com');
    expect(first.timestamp).toBe('2023-11-14T22:13:20.000Z');
    expect(first.lineStart).toBe(1);
    expect(first.lineEnd).toBe(2);
    expect(first.lines).toEqual(['const x = 1;', 'const y = 2;']);

    const second = hunks[1]!;
    expect(second.commitHash).toBe('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
    expect(second.author).toBe('Bob Contributor');
    expect(second.authorEmail).toBe('bob@example.com');
    expect(second.lineStart).toBe(3);
    expect(second.lineEnd).toBe(3);
    expect(second.lines).toEqual(['const z = 3;']);
  });

  it('returns empty array when stdout is empty', async () => {
    mockedExeca.mockResolvedValueOnce({
      exitCode: 0,
      stdout: '',
      stderr: '',
    } as never);

    const hunks = await gitBlame({ root_dir: ROOT, file_path: 'src/index.ts' });
    expect(hunks).toEqual([]);
  });

  it('throws "path outside root" and does not spawn git for traversal attempt', async () => {
    await expect(
      gitBlame({ root_dir: ROOT, file_path: '../secret.env' })
    ).rejects.toThrow('path outside root');

    expect(mockedExeca).not.toHaveBeenCalled();
  });

  it('throws "path outside root" for absolute path outside rootDir', async () => {
    await expect(
      gitBlame({ root_dir: '/some/safe/root', file_path: '/etc/passwd' })
    ).rejects.toThrow('path outside root');

    expect(mockedExeca).not.toHaveBeenCalled();
  });

  it('throws when git exits with non-zero', async () => {
    mockedExeca.mockResolvedValueOnce({
      exitCode: 128,
      stdout: '',
      stderr: 'fatal: not a git repository',
    } as never);

    await expect(
      gitBlame({ root_dir: ROOT, file_path: 'src/index.ts' })
    ).rejects.toThrow('git blame failed (exit code 128)');
  });

  it('passes -L range when both line_start and line_end are provided', async () => {
    mockedExeca.mockResolvedValueOnce({
      exitCode: 0,
      stdout: '',
      stderr: '',
    } as never);

    await gitBlame({
      root_dir: ROOT,
      file_path: 'src/index.ts',
      line_start: 5,
      line_end: 10,
    });

    const callArgs = mockedExeca.mock.calls[0]!;
    const gitArgs = callArgs[1] as string[];
    const lIdx = gitArgs.indexOf('-L');
    expect(lIdx).not.toBe(-1);
    expect(gitArgs[lIdx + 1]).toBe('5,10');
  });

  it('passes -L with open end when only line_start is provided', async () => {
    mockedExeca.mockResolvedValueOnce({
      exitCode: 0,
      stdout: '',
      stderr: '',
    } as never);

    await gitBlame({
      root_dir: ROOT,
      file_path: 'src/index.ts',
      line_start: 3,
    });

    const callArgs = mockedExeca.mock.calls[0]!;
    const gitArgs = callArgs[1] as string[];
    const lIdx = gitArgs.indexOf('-L');
    expect(lIdx).not.toBe(-1);
    expect(gitArgs[lIdx + 1]).toBe('3,');
  });

  it('omits -L when no line range is specified', async () => {
    mockedExeca.mockResolvedValueOnce({
      exitCode: 0,
      stdout: '',
      stderr: '',
    } as never);

    await gitBlame({ root_dir: ROOT, file_path: 'src/index.ts' });

    const callArgs = mockedExeca.mock.calls[0]!;
    const gitArgs = callArgs[1] as string[];
    expect(gitArgs).not.toContain('-L');
  });
});
