import { Global, Module, OnApplicationShutdown, Inject } from '@nestjs/common';
import { loadConfig } from '../config';
import { Db } from '../db/db';
import { RedisStateStore } from '../state/state-store';
import { GatewayCore } from './gateway-core';

export const STATE_STORE = 'STATE_STORE';

@Global()
@Module({
  providers: [
    { provide: Db, useFactory: () => new Db() },
    { provide: STATE_STORE, useFactory: () => RedisStateStore.connect(loadConfig().redisUrl) },
    { provide: GatewayCore, useFactory: (db: Db, store: RedisStateStore) => new GatewayCore(db, store), inject: [Db, STATE_STORE] },
  ],
  exports: [Db, STATE_STORE, GatewayCore],
})
export class CoreModule implements OnApplicationShutdown {
  constructor(
    private readonly db: Db,
    @Inject(STATE_STORE) private readonly store: RedisStateStore,
  ) {}
  async onApplicationShutdown() {
    await Promise.allSettled([this.db.pool.end(), this.store.quit()]);
  }
}
