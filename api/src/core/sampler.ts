import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Db } from '../db/db';
import { GatewayCore } from './gateway-core';

// Background sample testing (on by default): every minute, find what's due
// and call it once with the function's example input. By default that's one
// function per API (source) per interval; a group can opt in to sampling
// every function on every API. Results land on function_candidates
// (last_sampled_at / last_sample_ok / detail).
// In-process for now; production needs a scheduled job with a lock so only
// one instance samples.

const TICK_MS = 60_000;
/** Per tick, so a big group's samples are spread out instead of fired at once. */
const PER_TICK = 10;

@Injectable()
export class Sampler implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly db: Db,
    private readonly core: GatewayCore,
  ) {}

  onApplicationBootstrap() {
    if (process.env.ARK3_SAMPLER === 'off') return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      // Default: one function per API (source) per interval, rotating to the function tested longest ago.
      // With sampling_all_functions: every function on every API, each on its own interval.
      const due = await this.db.many(
        `with cands as (
           select fc.id as candidate_id, gf.id as function_id, g.id as group_id, g.workspace_id, e.provider_id, fc.last_sampled_at,
                  g.sampling_all_functions, make_interval(mins => g.sampling_interval_minutes) as every
             from function_candidates fc
             join group_functions gf on gf.id = fc.function_id and gf.status = 'published'
             join groups g on g.id = gf.group_id and g.deleted_at is null and g.sampling_enabled
             join group_sources gs on gs.id = fc.group_source_id and gs.enabled
             join endpoints e on e.id = gs.endpoint_id and e.removed_at is null
             -- Real marketplaces only: sampling the dev/test mock proves nothing and would disturb test runs.
             join connections conn on conn.id = e.connection_id and conn.marketplace <> 'mock' and conn.status <> 'revoked'
            where fc.enabled
         ),
         due as (
           select * from cands c
            where c.sampling_all_functions and (c.last_sampled_at is null or c.last_sampled_at < now() - c.every)
           union all
           (select distinct on (c.group_id, c.provider_id) c.* from cands c
             where not c.sampling_all_functions
               and not exists (select 1 from cands x where x.group_id = c.group_id and x.provider_id = c.provider_id and x.last_sampled_at >= now() - c.every)
             order by c.group_id, c.provider_id, c.last_sampled_at nulls first)
         )
         select candidate_id, function_id, workspace_id from due order by last_sampled_at nulls first limit $1`,
        [PER_TICK],
      );
      for (const d of due) {
        const fn = await this.core.loadFunction(d.function_id, d.workspace_id);
        if (fn) await this.core.sampleFunction(fn, false, d.candidate_id).catch(() => undefined);
      }
    } finally {
      this.running = false;
    }
  }
}
