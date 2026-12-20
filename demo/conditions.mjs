import { verify } from './corpus.mjs';

// The reviewed facts supply meaning. The program only checks their source and scope.
function verdict(evidence) {
  const values = new Set(evidence.map(item => item.support));
  if (!values.size) return 'unknown';
  if (values.size > 1) return 'conflict';
  return values.has(true) ? 'supported' : 'contradicted';
}

function decide(conditions) {
  const hard = conditions.filter(c => c.kind !== 'preferred');
  if (hard.some(c => c.status === 'contradicted')) return 'contradicted';
  if (hard.some(c => c.status === 'conflict')) return 'conflict';
  if (!hard.length || hard.some(c => c.status === 'unknown')) return 'unknown';
  return 'supported';
}

export function assess(documents, reviews, request) {
  const { id, revision, subject } = request;
  if (![id, revision, subject].every(value => typeof value === 'string' && value.trim())) {
    throw new Error('Expected id, revision and subject');
  }
  const source = documents.find(d => d.id === id && d.revision === revision);
  const matches = reviews.filter(r => r.id === id && r.revision === revision);
  const result = { id, revision, subject, conditions: [], status: 'unknown' };
  if (!source) return { ...result, issue: 'revision_not_found' };
  if (!matches.length) return { ...result, issue: 'review_missing' };
  if (matches.length > 1) throw new Error('Duplicate review for document revision');
  const [{ sha256, facts }] = matches;

  // Simulate a preview ending at the first full stop in the fictional corpus.
  const stop = source.text.indexOf('。');
  const previewEnd = stop < 0 ? source.text.length : stop + 1;
  for (const kind of ['required', 'excluded', 'preferred']) {
    const claims = request[kind] ?? [];
    if (!Array.isArray(claims)) throw new Error('Expected a list of conditions');
    for (const claim of claims) {
      if (typeof claim !== 'string' || !claim.trim()) throw new Error('Expected a claim');
      const evidence = [];
      const issues = [];
      for (const fact of facts) {
        if (fact.subject !== subject || fact.claim !== claim) continue;
        if (typeof fact.support !== 'boolean') throw new Error('Expected a reviewed boolean');
        const match = verify(documents, id, revision, sha256, fact.quote);
        if (!match.verified) {
          issues.push(match.reason);
          continue;
        }
        const { start, end } = match;
        // For an exclusion the condition holds only with evidence against the claim.
        const support = kind === 'excluded' ? !fact.support : fact.support;
        evidence.push({ quote: fact.quote, start, end, support });
      }
      const initial = verdict(evidence.filter(e => e.end <= previewEnd));
      const status = issues.length ? 'unknown' : verdict(evidence);
      result.conditions.push({ kind, claim, initial, status, evidence, issues });
    }
  }
  result.status = decide(result.conditions);
  return result;
}
