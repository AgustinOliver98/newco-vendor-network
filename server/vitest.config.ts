import {defineConfig} from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'node',
        include: ['test/**/*.test.ts'],
        poolOptions: {forks: {execArgv: ['--disable-warning=ExperimentalWarning']}},
    },
});
