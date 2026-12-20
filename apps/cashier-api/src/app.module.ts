import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ActivityController } from './activity/activity.controller.js';
import { ActivityService } from './activity/activity.service.js';
import { AccessGuard } from './auth/access.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import { CustomersController } from './customers/customers.controller.js';
import { CustomersService } from './customers/customers.service.js';
import { FeedbackController } from './feedback/feedback.controller.js';
import { CONFIG, type Config } from './platform/config.js';
import { LiveHub } from './platform/live.js';
import { PrismaService } from './platform/prisma.service.js';
import { ProductsController } from './products/products.controller.js';
import { ProductsService } from './products/products.service.js';
import { PublicController } from './public/public.controller.js';
import { SalesController } from './sales/sales.controller.js';
import { SalesService } from './sales/sales.service.js';
import { ShopController } from './shop/shop.controller.js';
import { StaffController } from './staff/staff.controller.js';
import { StaffService } from './staff/staff.service.js';
import { StatsController } from './stats/stats.controller.js';

/** Database, live updates and the activity log: what every feature module uses. */
@Module({})
export class PlatformModule {
  static create(config: Config): DynamicModule {
    return {
      module: PlatformModule,
      global: true,
      providers: [{ provide: CONFIG, useValue: config }, PrismaService, LiveHub, ActivityService],
      exports: [CONFIG, PrismaService, LiveHub, ActivityService],
    };
  }
}

@Module({
  controllers: [AuthController, PublicController, ShopController],
  providers: [AuthService, AccessGuard, { provide: APP_GUARD, useExisting: AccessGuard }],
  exports: [AccessGuard],
})
export class AuthModule {}

@Module({ controllers: [ProductsController], providers: [ProductsService] })
export class ProductsModule {}

@Module({ controllers: [SalesController], providers: [SalesService] })
export class SalesModule {}

@Module({ controllers: [CustomersController], providers: [CustomersService] })
export class CustomersModule {}

@Module({ controllers: [StaffController], providers: [StaffService] })
export class StaffModule {}

@Module({ controllers: [FeedbackController, StatsController, ActivityController] })
export class InsightsModule {}

@Module({})
export class AppModule {
  static create(config: Config): DynamicModule {
    return {
      module: AppModule,
      imports: [
        PlatformModule.create(config),
        AuthModule,
        ProductsModule,
        SalesModule,
        CustomersModule,
        StaffModule,
        InsightsModule,
      ],
    };
  }
}
