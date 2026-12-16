import { afterAll } from 'vitest';
import { closePool } from '../src/db.js';

afterAll(async () => {
  await closePool();
});
