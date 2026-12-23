import { defineConfig } from 'vitest/config';

// A test's time limit only catches a hang. The plugin-log tests run real shell writers
// racing for one lock; on a loaded host they pass the 5 s default: they time out in a
// whole run and pass alone.
export default defineConfig({ test: { testTimeout: 60_000 } });
