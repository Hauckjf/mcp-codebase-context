import { z } from 'zod';

export const GitBlameInputSchema = z.object({
  root_dir: z.string().default('.'),
  file_path: z.string().min(1),
  line_start: z.number().int().min(1).optional(),
  line_end: z.number().int().min(1).optional(),
});

export type GitBlameInput = z.infer<typeof GitBlameInputSchema>;

export const BlameHunkSchema = z.object({
  commitHash: z.string().min(1),
  author: z.string(),
  authorEmail: z.string(),
  timestamp: z.string().datetime(),
  lineStart: z.number().int().min(1),
  lineEnd: z.number().int().min(1),
  lines: z.array(z.string()),
});

export type BlameHunk = z.infer<typeof BlameHunkSchema>;

export const GitBlameOutputSchema = z.array(BlameHunkSchema);

export type GitBlameOutput = z.infer<typeof GitBlameOutputSchema>;
