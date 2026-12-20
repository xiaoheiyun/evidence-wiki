import { loadCorpus, search, verify } from './corpus.mjs';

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
