// Stops a publish that would ship an empty or broken library.
import fs from 'node:fs';
import { itemsIn } from '../src/catalog.js';
import { auditLibrary } from '../src/audit.js';

delete process.env.VOIDSPELL_LIBRARY;
const skills = itemsIn('builtin').filter((item) => item.kind === 'skill');
const private_ = ['library/sources.json', 'library/mcp_config.json', 'library/config.json', 'library/.env'].filter((f) => fs.existsSync(f));
if (!skills.length) {
  console.error('Publish stopped: library/ has no skills.');
  process.exit(1);
}
const { problems, warnings } = auditLibrary('builtin');
for (const warning of warnings) console.warn(`Warning: ${warning}`);
if (problems.length) {
  console.error(['Publish stopped:', ...problems.map((p) => `  ${p}`)].join('\n'));
  process.exit(1);
}
if (private_.length) console.error(`Note: ${private_.join(', ')} exists. Check "npm pack --dry-run" before publishing.`);
console.log(`Library check: ${skills.length} skills.`);
