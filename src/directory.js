// One shared object: hands out the open public room and keeps the leaderboard in SQLite.
import { DurableObject } from 'cloudflare:workers';

export class Directory extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS scores (
      name TEXT PRIMARY KEY, wins INTEGER NOT NULL, kills INTEGER NOT NULL, matches INTEGER NOT NULL)`);
    this.sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
  }

  publicRoom() {
    const row = this.sql.exec("SELECT v FROM meta WHERE k = 'public'").toArray()[0];
    return row ? row.v : this.rotate();
  }

  rotate() {
    const room = `public-${crypto.randomUUID().slice(0, 8)}`;
    this.sql.exec("INSERT INTO meta (k, v) VALUES ('public', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", room);
    return room;
  }

  // Called when a public match begins, so newcomers go to a fresh room.
  started(room) {
    if (this.publicRoom() === room) this.rotate();
  }

  record(results) {
    for (const r of results) {
      this.sql.exec(
        `INSERT INTO scores (name, wins, kills, matches) VALUES (?, ?, ?, 1)
         ON CONFLICT(name) DO UPDATE SET wins = wins + excluded.wins, kills = kills + excluded.kills, matches = matches + 1`,
        r.name, r.won ? 1 : 0, r.kills,
      );
    }
  }

  top() {
    return this.sql.exec('SELECT name, wins, kills, matches FROM scores ORDER BY wins DESC, kills DESC LIMIT 20').toArray();
  }
}
