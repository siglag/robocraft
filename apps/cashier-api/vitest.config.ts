import { defineConfig, mergeConfig } from 'vitest/config';
import shared from '../../packages/tooling/vitest.shared.ts';

export default mergeConfig(shared, defineConfig({ test: { include: ['src/**/*.test.ts'] } }));
