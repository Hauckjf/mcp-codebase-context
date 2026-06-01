#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { checkDependencies } from './preflight.js';
import { createServer } from './server.js';

export async function main(): Promise<void> {
  await checkDependencies();
  const transport = new StdioServerTransport();
  const server = createServer(transport, process.cwd());
  await server.start();
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
