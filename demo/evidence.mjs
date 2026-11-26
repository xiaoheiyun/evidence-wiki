import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const digest = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

function loadCorpus(path) {
  const documents = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  if (!Array.isArray(documents)) throw new Error('Expected an array of document revisions');
  const revisions = new Set();
  for (const doc of documents) {
    if (!doc || !['id', 'revision', 'text'].every(
      (key) => typeof doc[key] === 'string' && doc[key].trim()
    )) throw new Error('Each row needs a nonempty id, revision and text');
    const key = JSON.stringify([doc.id, doc.revision]);
    if (revisions.has(key)) throw new Error('Duplicate document revision');
    revisions.add(key);
  }
  return documents;
}

function search(documents, query) {
  const terms = query.trim().toLowerCase().split(/\s+/u);
  return documents.filter((doc) => terms.every(
    (term) => `${doc.title ?? ''}\n${doc.text}`.toLowerCase().includes(term)
  )).map((doc) => ({ ...doc, sha256: digest(doc.text) }));
}

function verify(documents, id, revision, sha256, quote) {
  const doc = documents.find((row) => row.id === id && row.revision === revision);
  if (!doc) return { verified: false, reason: 'revision_not_found' };
  if (digest(doc.text) !== sha256) return { verified: false, reason: 'hash_mismatch' };
  const start = doc.text.indexOf(quote);
  if (start < 0) return { verified: false, reason: 'quote_not_found' };
  return { verified: true, start, end: start + quote.length };
}

try {
  const [command, path, ...args] = process.argv.slice(2);
  const expectedArguments = command === 'search' ? 1 : command === 'verify' ? 4 : -1;
  if (!path || args.length !== expectedArguments || args.some((arg) => !arg.trim())) {
    throw new Error('Usage: search <corpus.json> <query> | verify <corpus.json> <id> <revision> <sha256> <quote>');
  }
  const documents = loadCorpus(path);
  const result = command === 'search' ? search(documents, args[0]) : verify(documents, ...args);
  console.log(JSON.stringify(result, null, 2));
  if (result.verified === false) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
