import { AdapterRegistry } from './base/adapterRegistry';
import { CodeforcesAdapter } from './codeforces';
import { GeeksforGeeksAdapter } from './geeksforgeeks';
import { LeetCodeAdapter } from './leetcode';

export { AdapterRegistry } from './base/adapterRegistry';
export {
  createNormalizedSubmission,
  getMissingSyncFields,
  isSyncableSubmission,
  metadataToProblemContext,
} from './base/normalizeSubmission';
export { CodeforcesAdapter } from './codeforces';
export { GeeksforGeeksAdapter } from './geeksforgeeks';
export { LeetCodeAdapter } from './leetcode';

export function createDefaultAdapterRegistry(): AdapterRegistry {
  const registry = new AdapterRegistry();
  registry.register(new LeetCodeAdapter());
  registry.register(new CodeforcesAdapter());
  registry.register(new GeeksforGeeksAdapter());
  return registry;
}

export const defaultAdapterRegistry = createDefaultAdapterRegistry();
