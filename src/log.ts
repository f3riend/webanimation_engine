/** Levelled logger. `debug`/`info` are no-ops unless enabled; never call these on the per-frame path. */
export interface Logger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

const noop = (): void => undefined;

export function createLogger(scope: string, enabled: boolean): Logger {
  const tag = `[allinone3d:${scope}]`;
  return {
    debug: enabled ? (...a: unknown[]) => console.warn(tag, ...a) : noop,
    info: enabled ? (...a: unknown[]) => console.warn(tag, ...a) : noop,
    warn: (...a: unknown[]) => console.warn(tag, ...a),
    error: (...a: unknown[]) => console.error(tag, ...a),
  };
}
