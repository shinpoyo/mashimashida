import { Database } from 'bun:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS = join(import.meta.dir, '../worker/migrations');

/** 本物と同じ表を作った、手元のデータベース */
export function newDb(): Database {
  const db = new Database(':memory:');
  for (const file of readdirSync(MIGRATIONS).sort()) db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
  return db;
}

/** D1 のかわりに、手元の SQLite を同じ呼び方で使う */
export function fakeD1(db: Database) {
  return {
    prepare(sql: string) {
      const bind = (...args: any[]) => {
        const run = async () => {
          // 本物は通信をはさむので、同時に来た送信の順番が入れかわる。それをまねる
          await new Promise((r) => setImmediate(r));
          const results = db.query(sql).all(...args);
          return { results, meta: { changes: db.query<{ c: number }, []>('SELECT changes() AS c').get()!.c } };
        };
        return { run, all: run, first: async () => (await run()).results[0] ?? null };
      };
      return { bind, ...bind() };
    },
    batch: (statements: { run(): Promise<unknown> }[]) => Promise.all(statements.map((s) => s.run())),
  };
}
