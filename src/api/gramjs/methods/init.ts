import type {
  ApiInitialArgs,
  ApiOnProgress,
  OnApiUpdate,
} from '../../types';
import type { LocalDb } from '../localDb';
import type { MethodArgs, MethodResponse, Methods } from './types';

import Deferred from '../../../util/Deferred';
import { updateFullLocalDb } from '../localDb';
import { init as initUpdateEmitter } from '../updates/apiUpdateEmitter';
// Nadwa provider: the app's network layer is this one seam, so the whole backend swap
// lives here. See src/api/nadwa/WIRING.md.
import { initApi as initNadwa, callApi as callNadwaApi } from '../../nadwa';

export function initApi(_onUpdate: OnApiUpdate, initialArgs: ApiInitialArgs, initialLocalDb?: LocalDb) {
  initUpdateEmitter(_onUpdate);

  if (initialLocalDb) updateFullLocalDb(initialLocalDb);

  return initNadwa(_onUpdate as any, initialArgs as any, initialLocalDb as any) as Promise<void>;
}

export function callApi<T extends keyof Methods>(fnName: T, ...args: MethodArgs<T>): MethodResponse<T> {
  return callNadwaApi(fnName as string, ...args) as unknown as MethodResponse<T>;
}

export function cancelApiProgress(progressCallback: ApiOnProgress) {
  progressCallback.isCanceled = true;
  progressCallback.abortController?.abort();
}
