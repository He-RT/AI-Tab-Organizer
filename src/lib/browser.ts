export const ext = chrome;

export function getRuntimeErrorMessage(): string | null {
  return ext.runtime.lastError?.message ?? null;
}
