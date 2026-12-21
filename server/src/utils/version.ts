import { readFileSync } from 'node:fs';

// Works from both src/utils (tsx) and dist/utils (built): server/package.json is two levels up.
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export const APP_VERSION: string = pkg.version;
