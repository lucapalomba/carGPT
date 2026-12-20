#!/usr/bin/env node

/**
 * Validates a git commit message against the Conventional Commits specification.
 *
 * Two layers (issue #249):
 * 1. Format check — deterministic regex, BLOCKING. Type must be one of the
 *    allowed types, the description must be present, must not end with a period
 *    and the subject must stay within 100 characters.
 * 2. Grammar/typo pass — local Ollama model, ADVISORY only: it prints warnings
 *    and never blocks the commit (the model is non-deterministic and was
 *    rejecting valid messages). Skipped when Ollama is unavailable or when
 *    COMMIT_MSG_SKIP_AI=1 is set.
 */

import { readFileSync } from 'fs';

const TYPES = ['feat', 'fix', 'docs', 'style', 'refactor', 'test', 'chore', 'perf', 'build', 'ci'];
const HEADER = /^(?<type>[a-z]+)(?:\((?<scope>[^()]+)\))?!?: (?<description>.+)$/;
const MAX_SUBJECT = 100;

const commitMsgFile = process.argv[2] || '.git/COMMIT_EDITMSG';
let commitMsg;

try {
  commitMsg = readFileSync(commitMsgFile, 'utf8').trim();
} catch {
  console.error('Could not read commit message file.');
  process.exit(1);
}

// Skip empty messages, comment-only messages (rebase) and git-generated ones
if (!commitMsg) process.exit(0);
const subject = commitMsg.split(/\r?\n/)[0].trim();
if (subject.startsWith('#') || /^(Merge |Revert ")/.test(subject)) {
  process.exit(0);
}

const fail = (reason) => {
  console.error('\x1b[31m%s\x1b[0m', '✖ Commit message rejected.');
  console.error('\x1b[33m%s\x1b[0m', `Reason: ${reason}`);
  console.error(`Expected: <type>(optional scope): <description>`);
  console.error(`Valid types: ${TYPES.join(', ')}`);
  console.error('Example: feat(search): add budget filter');
  console.error('\nUse "git commit --no-verify" to skip this check if necessary.');
  process.exit(1);
};

const match = HEADER.exec(subject);
if (!match) {
  fail(`"${subject}" does not match "<type>(optional scope): <description>"`);
}
if (!TYPES.includes(match.groups.type)) {
  fail(`type "${match.groups.type}" is not valid`);
}
const description = match.groups.description.trim();
if (!description) {
  fail('the description after ": " is empty');
}
if (description.endsWith('.')) {
  fail('the description must not end with a period');
}
if (subject.length > MAX_SUBJECT) {
  fail(`the subject is ${subject.length} characters long (max ${MAX_SUBJECT})`);
}

console.log('\x1b[32m%s\x1b[0m', '✔ Commit message follows Conventional Commits (format check).');

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'ministral-3:3b';

async function advisoryGrammarCheck() {
  if (process.env.COMMIT_MSG_SKIP_AI === '1') return;

  try {
    const response = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        messages: [
          {
            role: 'system',
            content:
              'You check English grammar and typos in git commit messages. You never judge the format: the format has already been validated.'
          },
          {
            role: 'user',
            content: `Check this commit message for English grammar errors and typos: "${commitMsg}"

Respond ONLY with JSON:
{
  "grammar_issues": ["string"],
  "typos": ["string"],
  "suggestion": "string"
}`
          }
        ],
        stream: false,
        options: { temperature: 0, num_predict: 200 },
        format: 'json'
      })
    });

    if (!response.ok) {
      console.warn('AI grammar check unavailable (HTTP %d). Skipping.', response.status);
      return;
    }

    const data = await response.json();
    let content = data.message.content.trim();
    if (content.startsWith('```')) {
      content = content.replace(/^```json\s*/, '').replace(/^```\s*/, '').replace(/\s*```$/, '');
    }

    const result = JSON.parse(content);
    const grammar = result.grammar_issues || [];
    const typos = result.typos || [];
    if (grammar.length === 0 && typos.length === 0) {
      console.log('\x1b[32m%s\x1b[0m', '✔ No grammar issues or typos reported by the local model.');
      return;
    }

    console.warn('\x1b[33m%s\x1b[0m', '⚠ AI grammar check (advisory, commit not blocked):');
    if (grammar.length > 0) console.warn('  Grammar: %s', grammar.join(', '));
    if (typos.length > 0) console.warn('  Typos: %s', typos.join(', '));
    if (result.suggestion) console.warn('  Suggestion: %s', result.suggestion);
  } catch (error) {
    console.warn('AI grammar check skipped (%s).', error instanceof Error ? error.message : String(error));
  }
}

await advisoryGrammarCheck();
