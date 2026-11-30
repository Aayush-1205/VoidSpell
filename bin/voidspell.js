#!/usr/bin/env node
import { run } from '../src/commands.js';
import { UserError } from '../src/util.js';

run(process.argv.slice(2)).then(
  (code) => { process.exitCode = code ?? 0; },
  (error) => {
    const message = error instanceof UserError ? error.message : error.stack;
    process.stderr.write(`VoidSpell: ${message}\n`);
    process.exitCode = 1;
  },
);
