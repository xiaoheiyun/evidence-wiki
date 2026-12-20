import { readFileSync } from 'node:fs';
import { loadCorpus } from './corpus.mjs';
import { assess } from './conditions.mjs';

const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const documents = loadCorpus(new URL('corpus.json', import.meta.url));
const reviews = read('reviewed.json');
const outcome = { supported: '符合', contradicted: '不符合', unknown: '未知', conflict: '冲突' };
const labels = { required: '必要', preferred: '偏好', excluded: '排除' };

console.log('每项条件显示首句判断 → 核对同版原文后的判断。偏好单独列出。');
for (const question of read('cases.json')) {
  const result = assess(documents, reviews, question);
  console.log(`\n${question.question}  ${outcome[result.status]}`);
  console.log(`${result.id} @ ${result.revision} · ${result.subject}`);
  if (result.issue) console.log('  ' + result.issue);
  for (const c of result.conditions) {
    const citations = c.evidence.map(e => `「${e.quote}」[${e.start}, ${e.end})`);
    console.log(`  ${labels[c.kind]}「${c.claim}」  ${outcome[c.initial]} → ${outcome[c.status]}`,
      ...citations, ...c.issues);
  }
}
