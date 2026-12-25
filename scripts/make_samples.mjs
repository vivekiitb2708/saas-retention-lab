// Writes the made-up files used by the demo, so people can try the command line with them.
import { writeFileSync, mkdirSync } from 'node:fs';
import { makeSample } from '../src/sample.js';
const dir = new URL('../samples/', import.meta.url); mkdirSync(dir, { recursive: true });
const s = makeSample();
writeFileSync(new URL('synthetic-stripe-subscriptions.csv', dir), s.subscriptions);
writeFileSync(new URL('synthetic-stripe-payments.csv', dir), s.payments);
