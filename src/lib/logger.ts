export interface Logger {
  info(message: string, extra?: Record<string, unknown>): void;
  warn(message: string, extra?: Record<string, unknown>): void;
  error(message: string, extra?: Record<string, unknown>): void;
}

export function createLogger(scope: string): Logger {
  const emit = (level: string, message: string, extra?: Record<string, unknown>) => {
    const line = { level, scope, message, at: new Date().toISOString(), ...extra };
    try {
      console.log(JSON.stringify(line));
    } catch {
      console.log(`${level} ${scope} ${message}`);
    }
  };
  return {
    info: (message, extra) => emit("info", message, extra),
    warn: (message, extra) => emit("warn", message, extra),
    error: (message, extra) => emit("error", message, extra),
  };
}
