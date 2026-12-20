import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { assess } from '../demo/conditions.mjs';
import { loadCorpus, search, verify } from '../demo/corpus.mjs';

const path = name => fileURLToPath(new URL(`../demo/${name}`, import.meta.url));
const fixture = name => JSON.parse(readFileSync(path(name), 'utf8'));
const docs = loadCorpus(path('corpus.json'));
const reviews = fixture('reviewed.json');
const cases = fixture('cases.json');
const loan = cases[0];
const hash = reviews[0].sha256;
const run = (...args) => spawnSync(process.execPath, [path('evidence.mjs'), ...args], { encoding: 'utf8' });

test('search returns a usable revision and hash and requires all terms', () => {
  const response = run('search', path('corpus.json'), '借用 七天');
  assert.equal(response.status, 0);
  const [found] = JSON.parse(response.stdout);
  assert.equal(found.sha256, hash);
  const proof = run('verify', path('corpus.json'), found.id, found.revision, found.sha256, '普通设备可借用七天。');
  assert.equal(proof.status, 0);
  assert.deepEqual(JSON.parse(proof.stdout), { verified: true, start: 0, end: 10 });
  assert.deepEqual(search(docs, '借用 研讨室'), []);
});

test('CLI distinguishes rejected proof from invalid input', () => {
  const args = ['verify', path('corpus.json'), loan.id, loan.revision, hash];
  const failure = run(...args, '普通设备可借用十四天。');
  assert.equal(failure.status, 1);
  assert.equal(JSON.parse(failure.stdout).reason, 'quote_not_found');
  assert.equal(run(...args).status, 2);
  assert.equal(run(...args, '  ').status, 2);
});

test('all reviewed quotes can be located in the declared source', () => {
  for (const { id, revision, sha256, facts } of reviews) {
    for (const { quote } of facts) {
      const span = verify(docs, id, revision, sha256, quote);
      assert.equal(span.verified, true);
      const doc = docs.find(d => d.id === id && d.revision === revision);
      assert.equal(doc.text.slice(span.start, span.end), quote);
    }
  }
});

test('the documented read-only API example agrees with the offline revision', () => {
  const contract = readFileSync(new URL('../references/api-contract.md', import.meta.url), 'utf8');
  const [example] = JSON.parse(contract.split('```json')[1].split('```')[0]).documents;
  const { id, revision, sha256 } = example;
  const text = example.passages[0].text;
  assert.equal(example.hash_scope, 'body');
  assert.deepEqual(verify(docs, id, revision, sha256, text), { verified: true, start: 0, end: text.length });
  assert.equal(docs.find(d => d.id === id && d.revision === revision).text, text);
});

test('string match and co-occurrence cannot transfer a term to another subject', () => {
  assert.equal(search(docs, '特殊设备 七天').length, 1);
  assert.equal(verify(docs, loan.id, loan.revision, hash, '可借用七天。').verified, true);
  assert.equal(assess(docs, reviews, loan).status, 'supported');
  const special = assess(docs, reviews, cases[1]);
  assert.equal(special.status, 'unknown');
  assert.deepEqual(special.conditions[0].evidence, []);
});

test('an exclusion needs evidence, silence does not establish an exemption', () => {
  assert.equal(assess(docs, reviews, cases[2]).status, 'contradicted');
  assert.equal(assess(docs, reviews, { ...cases[2], subject: '普通设备' }).status, 'unknown');
  const noWeekend = { ...cases[3], excluded: ['周末开放'], preferred: [] };
  assert.equal(assess(docs, reviews, noWeekend).status, 'supported');
});

test('same-revision follow-up recovers missing duration and keeps the earlier proof', () => {
  const { conditions } = assess(docs, reviews, cases[3]);
  assert.deepEqual(conditions.map(c => [c.initial, c.status]), [
    ['supported', 'supported'], ['unknown', 'supported'], ['unknown', 'contradicted']
  ]);
  assert.equal(conditions[1].evidence[0].quote, '每次最多使用两小时。');
});

test('a preference does not filter, the same hard condition does', () => {
  assert.equal(assess(docs, reviews, cases[3]).status, 'supported');
  assert.equal(assess(docs, reviews, cases[4]).status, 'contradicted');
  assert.equal(assess(docs, reviews, cases[5]).status, 'contradicted');
  assert.equal(assess(docs, reviews, { ...loan, required: [], preferred: ['可借用七天'] }).status, 'unknown');
});

test('one supported requirement cannot fill a second gap', () => {
  const request = { ...loan, required: ['可借用七天', '允许续借'] };
  assert.equal(assess(docs, reviews, request).status, 'unknown');
});

test('a changed body invalidates evidence even if its quote still occurs', () => {
  const changed = docs.map(d => ({ ...d, text: d.text + '修订说明。' }));
  const result = assess(changed, reviews, loan);
  assert.equal(result.status, 'unknown');
  assert.deepEqual(result.conditions[0].issues, ['hash_mismatch']);
});

test('withdrawal from the readable corpus or a new revision cannot reuse the old review', () => {
  const next = { ...docs.find(d => d.id === loan.id), revision: '3', text: '普通设备可借用三天。' };
  const current = { ...loan, revision: '3' };
  assert.equal(assess([], reviews, loan).issue, 'revision_not_found');
  assert.equal(assess([next], reviews, loan).status, 'unknown');
  assert.equal(assess([...docs, next], reviews, current).issue, 'review_missing');
  assert.equal(verify([next], loan.id, loan.revision, hash, '七天').reason, 'revision_not_found');
});

test('an edited citation is rejected even if marked as supporting', () => {
  const edited = structuredClone(reviews);
  edited[0].facts[0].quote = '普通设备可借用十四天。';
  const result = assess(docs, edited, loan);
  assert.equal(result.status, 'unknown');
  assert.deepEqual(result.conditions[0].issues, ['quote_not_found']);
});

test('a fresh review changes the current answer and leaves the historical one intact', () => {
  const next = { id: loan.id, revision: '3', text: '普通设备最多可借用三天。特殊设备须单独审批。' };
  const updated = [...docs, next];
  const [found] = search(updated, '三天');
  const all = [...reviews, {
    id: next.id, revision: next.revision, sha256: found.sha256,
    facts: [{ subject: loan.subject, claim: '可借用七天', support: false, quote: '普通设备最多可借用三天。' }]
  }];
  assert.equal(assess(updated, all, loan).status, 'supported');
  assert.equal(assess(updated, all, { ...loan, revision: '3' }).status, 'contradicted');
  assert.equal(assess(updated, all, { ...cases[1], revision: '3' }).status, 'unknown');
});

test('conflicting annotations are surfaced rather than decided by order', () => {
  const mixed = structuredClone(reviews);
  mixed[0].facts.push({ ...mixed[0].facts[0], support: false });
  assert.equal(assess(docs, mixed, loan).status, 'conflict');
  mixed[0].facts.reverse();
  assert.equal(assess(docs, mixed, loan).status, 'conflict');
});

test('untyped annotations and duplicate review sets are rejected', () => {
  const invalid = structuredClone(reviews);
  invalid[0].facts[0].support = 'false';
  assert.throws(() => assess(docs, invalid, loan), /boolean/);
  assert.throws(() => assess(docs, [...reviews, reviews[0]], loan), /Duplicate/);
});
