import { type DynamicModule, Global, Module } from '@nestjs/common';
import { COMPOSITION, type Composition, Ports } from './adapters.js';
import {
  ContextContributors,
  OwnAddresses,
  SlotListeners,
  ToolCatalog,
  ToolEvents,
} from './agent-extensions.js';
import { Clock, SystemClock } from './clock.js';
import { APP_CONFIG, AppConfig } from './config.js';
import { OutboxService } from './outbox.service.js';
import { PrismaService } from './prisma.service.js';
import { RealtimeHub } from './realtime-hub.js';
import { SocketServer } from './socket-server.js';
import { TenantContext } from './tenant-context.js';

@Global()
@Module({})
export class PlatformModule {
  static forRoot(
    config: AppConfig,
    composition: Composition,
    clock: Clock = new SystemClock(),
  ): DynamicModule {
    const providers = [
      { provide: APP_CONFIG, useValue: config },
      { provide: COMPOSITION, useValue: composition },
      { provide: Clock, useValue: clock },
      PrismaService,
      TenantContext,
      OutboxService,
      Ports,
      RealtimeHub,
      SocketServer,
      ToolCatalog,
      ContextContributors,
      OwnAddresses,
      SlotListeners,
      ToolEvents,
    ];
    return { module: PlatformModule, providers, exports: providers };
  }
}
