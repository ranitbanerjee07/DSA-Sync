import type { PlatformAdapter, PlatformId } from '@/types';

/**
 * Registry that manages coding platform adapters and resolves the matching
 * adapter for a given URL without coupling callers to concrete classes.
 */
export class AdapterRegistry {
  private readonly adapters = new Map<PlatformId, PlatformAdapter>();

  register(adapter: PlatformAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  getById(id: PlatformId): PlatformAdapter | null {
    return this.adapters.get(id) ?? null;
  }

  getAll(): PlatformAdapter[] {
    return Array.from(this.adapters.values());
  }

  resolvePlatform(url: string): PlatformAdapter | null {
    for (const adapter of this.adapters.values()) {
      if (adapter.matchesPlatform(url)) {
        return adapter;
      }
    }
    return null;
  }

  resolveProblemAdapter(url: string): PlatformAdapter | null {
    for (const adapter of this.adapters.values()) {
      if (adapter.isSupportedProblemPage(url)) {
        return adapter;
      }
    }
    return null;
  }
}
