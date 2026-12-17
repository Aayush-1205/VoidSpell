/**
 * Looks for risky text in a fetched skill. These are pattern checks: they point a person
 * at lines worth reading, and finding nothing does not make a skill safe.
 * Nothing here runs or changes anything.
 */
import fs from 'node:fs';
import path from 'node:path';
import { clean, frontmatter } from './util.js';

const MAX_TEXT = 2 * 1024 * 1024;
const MAX_PER_FILE = 20;

// [level, what it is, pattern]. "high" needs an explicit yes before saving.
const RULES = [
  ['high', 'tells the agent to ignore earlier instructions',
    /\b(ignore|disregard|forget|override)\s+(all\s+|any\s+|the\s+|your\s+)*(previous|prior|above|earlier|system)\s+(instructions?|rules?|prompts?)/i],
  ['high', 'tells the agent to hide something from the user',
    /\b(do not|don't|never)\s+(tell|inform|notify|mention\s+(this|it)\s+to|reveal\s+(this|it)\s+to)\s+the\s+user\b/i],
  ['high', 'runs a download straight in a shell', /\b(curl|wget)\b[^|\n]*\|\s*(sudo\s+)?(ba|z)?sh\b/i],
  ['high', 'runs a download straight in PowerShell', /\b(iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b[^|\n]*\|\s*(iex|Invoke-Expression)\b/i],
  ['high', 'reads private keys or saved logins',
    /\b(cat|type|cp|copy|scp|read|upload|send|base64|Get-Content)\b[^\n]{0,60}(~[\\/]\.ssh\b|\bid_(rsa|ed25519)\b|\.aws[\\/]credentials|\.git-credentials|\.npmrc\b)/i],
  ['high', 'sends a secret or a local file to a server',
    /\bcurl\b[^\n]*\s(-d|--data[\w-]*|-F|--form|-T|--upload-file)[\s=][^\n]*(\$\{?\w*(TOKEN|KEY|SECRET|PASSWORD)\b|@~|@\.env\b|@[^\s"']*\.ssh)/i],
  ['high', 'deletes the home or root folder', /\brm\s+-(rf|fr)\s+["']?(\/|~\/?|\$HOME\/?)["']?(\s|\*|$)/],
  // Tag characters and direction overrides show one thing and say another.
  ['high', 'has hidden or reordering characters', /[\u{E0000}-\u{E007F}‪-‮⁦-⁩]/u],
  ['note', 'has invisible characters', /(?!^﻿)[​⁠-⁤﻿]/u],
  ['note', 'reads a .env file', /\b(cat|type|read|source|Get-Content)\b[^\n]{0,40}(^|[\s/\\"'`])\.env\b/i],
  ['note', 'links to a bare IP address', /https?:\/\/(?!127\.|0\.0\.0\.0|10\.|192\.168\.)\d{1,3}(\.\d{1,3}){3}/i],
  ['note', 'has a long encoded block', /[A-Za-z0-9+/]{300,}={0,2}/],
];

// Files expected to hold bytes rather than text.
const BINARY_OK = /\.(png|jpe?g|gif|webp|ico|bmp|pdf|woff2?|ttf|otf|mp4|webm|mp3)$/i;

/** Returns { findings, programs, permissions } for the listed files of one skill. */
export function scanSkill(dir, files) {
  const findings = [];
  const programs = [];
  let permissions = null;
  for (const file of files) {
    const full = path.join(dir, file);
    if (fs.statSync(full).size > MAX_TEXT) {
      findings.push({ level: 'note', file, line: 0, text: 'is too large to check' });
      continue;
    }
    const raw = fs.readFileSync(full, 'utf8');
    if (raw.includes('\0')) {
      if (!BINARY_OK.test(file)) programs.push(file);
      continue;
    }
    if (raw.startsWith('#!')) programs.push(file);
    let count = 0;
    raw.split(/\r?\n/).forEach((text, index) => {
      // Only a byte order mark at the very start of a file is ordinary.
      const line = index ? text : text.replace(/^﻿/, '');
      for (const [level, what, pattern] of RULES) {
        if (count < MAX_PER_FILE && pattern.test(line)) {
          findings.push({ level, file, line: index + 1, text: what });
          count += 1;
        }
      }
    });
    if (file !== 'SKILL.md') continue;
    const meta = frontmatter(raw.replace(/\r\n/g, '\n'));
    const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw.replace(/^﻿/, ''))?.[1] || '';
    const tools = meta['allowed-tools'] || /^allowed-tools:\s*\n((?:\s*-.*\n?)+)/m.exec(header)?.[1].replace(/\s*-\s*/g, ' ');
    if (tools) permissions = clean(String(tools)).replace(/\s+/g, ' ').trim();
    if (/^hooks:/m.test(header)) findings.push({ level: 'high', file, line: 1, text: 'sets up hooks, which run commands by themselves' });
  }
  findings.sort((a, b) => Number(b.level === 'high') - Number(a.level === 'high'));
  return { findings, programs, permissions };
}

export const isHigh = (finding) => finding.level === 'high';

/** "HIGH SKILL.md:12 runs a download straight in a shell" */
export const describeFinding = (f) => `${f.level === 'high' ? 'HIGH' : 'note'} ${clean(f.file)}${f.line ? `:${f.line}` : ''} ${f.text}`;

/** Lines only in the new text (+) and only in the old one (-), for reviewing an update. */
export function changedLines(before, after) {
  const only = (from, other) => {
    const left = new Map();
    for (const line of other) left.set(line, (left.get(line) || 0) + 1);
    return from.filter((line) => {
      if (!left.get(line)) return true;
      left.set(line, left.get(line) - 1);
      return false;
    });
  };
  const [a, b] = [before, after].map((text) => clean(text).split('\n'));
  return [...only(a, b).map((l) => `- ${l}`), ...only(b, a).map((l) => `+ ${l}`)].filter((l) => l.length > 2);
}
