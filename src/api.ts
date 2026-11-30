import { ENGINE_VERSION } from './config';
import { analyzeCandles } from './engine/analyze';
import { pickCandidateState, runClassification } from './engine/classify';
import { validate } from './engine/validate';
import { exhaustionAt } from './filters/exhaustion';
import { hmmFilter } from './filters/hmm';
import { jumpStates } from './filters/jump';
import type { RegimenSnapshot, Timeframe } from './types';

export type RegimenEventType = 'snapshot' | 'alert' | 'close';

export interface RegimenAPI {
  version: string;
  engine: {
    analyzeCandles: typeof analyzeCandles;
    runClassification: typeof runClassification;
    pickCandidateState: typeof pickCandidateState;
    validate: typeof validate;
    exhaustionAt: typeof exhaustionAt;
    jumpStates: typeof jumpStates;
    hmmFilter: typeof hmmFilter;
  };
  snapshot: () => RegimenSnapshot | null;
  load: (instId: string, tf?: Timeframe) => void;
  on: (event: RegimenEventType, listener: (payload: unknown) => void) => () => void;
}

class RegimenApiRegistry {
  private snapshotGetter: (() => RegimenSnapshot | null) | null = null;
  private loader: ((instId: string, tf?: Timeframe) => void) | null = null;
  private listeners = new Map<RegimenEventType, Set<(payload: unknown) => void>>();

  bind(
    getSnapshot: () => RegimenSnapshot | null,
    loadInstrument: (instId: string, tf?: Timeframe) => void
  ): void {
    this.snapshotGetter = getSnapshot;
    this.loader = loadInstrument;
  }

  emit(event: RegimenEventType, payload: unknown): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(payload);
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  createPublicApi(): RegimenAPI {
    return {
      version: ENGINE_VERSION,
      engine: {
        analyzeCandles,
        runClassification,
        pickCandidateState,
        validate,
        exhaustionAt,
        jumpStates,
        hmmFilter,
      },
      snapshot: () => (this.snapshotGetter ? this.snapshotGetter() : null),
      load: (instId: string, tf?: Timeframe) => {
        if (this.loader) this.loader(instId, tf);
      },
      on: (event: RegimenEventType, listener: (payload: unknown) => void) => {
        let set = this.listeners.get(event);
        if (!set) {
          set = new Set();
          this.listeners.set(event, set);
        }
        set.add(listener);
        return () => {
          set?.delete(listener);
        };
      },
    };
  }
}

export const regimenRegistry = new RegimenApiRegistry();

export function installWindowRegimenAPI(): RegimenAPI {
  const api = regimenRegistry.createPublicApi();
  if (typeof window !== 'undefined') {
    (window as unknown as { RegimenAPI: RegimenAPI }).RegimenAPI = api;
  }
  return api;
}
