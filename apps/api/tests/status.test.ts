import { describe, expect, it, vi } from 'vitest';
import { StatusService, buildPublicStatus, type StatusDayRow, type StatusLatestRow } from '../src/modules/status/status.service';

const now = new Date('2026-10-22T12:00:30Z');
const minutesSoFarToday = 12 * 60;

function day(component: StatusDayRow['component'], date: string, operational: number, degraded = 0, down = 0): StatusDayRow {
  return { component, day: date, operational: String(operational), degraded: String(degraded), down: String(down) };
}

function latest(minute = '2026-10-22T12:00:00Z'): StatusLatestRow[] {
  return (['api', 'database', 'ingestion'] as const).map((component) => ({ component, minute, status: 'operational' }));
}

describe('public status summary', () => {
  it('reports full uptime when every elapsed minute was recorded and ignores the unchecked current minute', () => {
    const status = buildPublicStatus({
      dayRows: [day('api', '2026-10-21', 1_440), day('api', '2026-10-22', minutesSoFarToday)],
      latestRows: latest(),
      monitoringStart: new Date('2026-10-21T00:00:00Z'),
      now,
      days: 3
    });
    const api = status.components.find((component) => component.key === 'api')!;
    expect(api.history).toEqual([
      { date: '2026-10-20', level: 'none', uptimePercent: null },
      { date: '2026-10-21', level: 'operational', uptimePercent: 100 },
      { date: '2026-10-22', level: 'operational', uptimePercent: 100 }
    ]);
    expect(api.status).toBe('operational');
    expect(api.uptimePercent).toBe(100);
  });

  it('counts unrecorded minutes as API and ingestion downtime but not database downtime', () => {
    const status = buildPublicStatus({
      dayRows: [day('api', '2026-10-21', 1_380), day('ingestion', '2026-10-21', 1_380), day('database', '2026-10-21', 1_380)],
      latestRows: latest(),
      monitoringStart: new Date('2026-10-21T00:00:00Z'),
      now,
      days: 2
    });
    const [api, ingestion, database] = status.components;
    expect(api.history[0]).toEqual({ date: '2026-10-21', level: 'down', uptimePercent: 95.83 });
    expect(ingestion.history[0].level).toBe('down');
    expect(database.history[0]).toEqual({ date: '2026-10-21', level: 'operational', uptimePercent: 100 });
  });

  it('marks short or degraded days amber and never rounds downtime up to 100%', () => {
    const status = buildPublicStatus({
      dayRows: [day('api', '2026-10-21', 1_438), day('database', '2026-10-21', 1_300, 140)],
      latestRows: latest(),
      monitoringStart: new Date('2026-10-21T00:00:00Z'),
      now,
      days: 2
    });
    const api = status.components.find((component) => component.key === 'api')!;
    const database = status.components.find((component) => component.key === 'database')!;
    expect(api.history[0]).toEqual({ date: '2026-10-21', level: 'degraded', uptimePercent: 99.86 });
    expect(database.history[0].level).toBe('degraded');
    expect(database.history[0].uptimePercent).toBe(100);
  });

  it('reports the API down when checks stop arriving', () => {
    const status = buildPublicStatus({
      dayRows: [], latestRows: latest('2026-10-22T11:50:00Z'),
      monitoringStart: new Date('2026-10-22T00:00:00Z'), now, days: 1
    });
    expect(status.status).toBe('down');
    expect(status.components.map((component) => component.status)).toEqual(['down', 'down', 'unknown']);
  });

  it('exposes only the public fields', () => {
    const status = buildPublicStatus({ dayRows: [], latestRows: [], monitoringStart: null, now, days: 1 });
    expect(Object.keys(status).sort()).toEqual(['components', 'days', 'generatedAt', 'status']);
    expect(Object.keys(status.components[0]).sort()).toEqual(['description', 'history', 'key', 'name', 'status', 'uptimePercent']);
    expect(status.status).toBe('degraded');
  });
});

describe('status monitor', () => {
  it('records one row per component for the current minute, keeping the worst status', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 1 }));
    const service = new StatusService({ query } as never);
    await service.recordChecks(new Date('2026-10-22T12:00:45Z'));
    const insert = query.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO status_checks')) as unknown as [string, unknown[]];
    expect(insert[0]).toContain('ON CONFLICT (component, minute)');
    expect(insert[1]).toEqual([
      'api', '2026-10-22T12:00:00.000Z', 'operational', null,
      'database', '2026-10-22T12:00:00.000Z', 'operational', expect.any(Number),
      'ingestion', '2026-10-22T12:00:00.000Z', 'operational', null
    ]);
  });

  it('buffers checks while the database is down and writes them once it recovers', async () => {
    let available = false;
    const query = vi.fn(async () => {
      if (!available) throw new Error('connection refused to db.internal:5432');
      return { rows: [], rowCount: 1 };
    });
    const service = new StatusService({ query } as never);
    await service.recordChecks(new Date('2026-10-22T12:00:00Z'));
    available = true;
    await service.recordChecks(new Date('2026-10-22T12:01:00Z'));
    const inserts = query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO status_checks')) as unknown as [string, unknown[]][];
    const values = inserts.at(-1)![1];
    expect(values).toEqual(expect.arrayContaining(['database', '2026-10-22T12:00:00.000Z', 'down']));
    expect(values).toEqual(expect.arrayContaining(['ingestion', '2026-10-22T12:00:00.000Z', 'down']));
    expect(values).toEqual(expect.arrayContaining(['api', '2026-10-22T12:01:00.000Z', 'operational']));
  });

  describe('while status_checks cannot be written', () => {
    /** Rejects what PostgreSQL rejects: an upsert with the same component and minute twice. */
    function setup() {
      const state = { writable: false, inserts: [] as unknown[][], saved: new Map<string, unknown>() };
      const query = vi.fn(async (sql: string, values: unknown[] = []) => {
        if (!String(sql).includes('INSERT INTO status_checks')) return { rows: [], rowCount: 1 };
        state.inserts.push(values);
        if (!state.writable) throw new Error('relation "status_checks" does not exist');
        const rows = Array.from({ length: values.length / 4 }, (_, i) => values.slice(i * 4, i * 4 + 4));
        const keys = rows.map(([component, minute]) => `${component} ${minute}`);
        if (new Set(keys).size !== keys.length) throw new Error('ON CONFLICT DO UPDATE command cannot affect row a second time');
        rows.forEach((row, i) => state.saved.set(keys[i], row[2]));
        return { rows: [], rowCount: rows.length };
      });
      const service = new StatusService({ query } as never);
      const start = Date.parse('2026-10-22T00:00:00Z');
      // Every 30 seconds, as in production, so each minute is checked twice.
      const run = async (from: number, to: number) => {
        for (let i = from; i < to; i += 1) await service.recordChecks(new Date(start + i * 30_000));
      };
      return { state, run };
    }

    it('retries one small statement instead of the whole backlog', async () => {
      const { state, run } = setup();
      await run(0, 400);
      expect(state.inserts).toHaveLength(400);
      expect(Math.max(...state.inserts.map((values) => values.length / 4))).toBeLessThanOrEqual(50);
    });

    it('saves the whole backlog once writing works again', async () => {
      const { state, run } = setup();
      await run(0, 400); // 200 minutes
      state.writable = true;
      await run(400, 401);
      expect(state.saved.size).toBe(201 * 3);
      expect(state.saved.get('ingestion 2026-10-22T00:00:00.000Z')).toBe('down');
      expect(state.saved.get('api 2026-10-22T00:00:00.000Z')).toBe('operational');

      state.inserts = [];
      await run(402, 403);
      expect(state.inserts).toHaveLength(1);
      expect(state.inserts[0]).toHaveLength(3 * 4); // nothing left over
    });
  });
});
