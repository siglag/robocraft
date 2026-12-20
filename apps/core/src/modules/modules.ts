import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AccountController } from './account/account.controller.js';
import { AgentRuntime } from './agent/agent-runtime.service.js';
import { ContextBuilder } from './agent/context-builder.js';
import { TaskRepository } from './agent/task.repository.js';
import { ToolPipeline } from './agent/tool-pipeline.js';
import { ApprovalsController } from './approvals/approvals.controller.js';
import { ApprovalsRepository } from './approvals/approvals.repository.js';
import { ApprovalsService } from './approvals/approvals.service.js';
import { AuditService } from './audit/audit.service.js';
import { AutonomyController } from './autonomy/autonomy.controller.js';
import { AutonomyService } from './autonomy/autonomy.service.js';
import { InboxWatcher } from './autonomy/inbox-watcher.service.js';
import { RoutinesService } from './autonomy/routines.service.js';
import { BrainHandler } from './calls/brain.handler.js';
import { CallsController } from './calls/calls.controller.js';
import { CallsRepository } from './calls/calls.repository.js';
import { CallsService } from './calls/calls.service.js';
import { VoiceSamplesController } from './calls/voice-samples.controller.js';
import { VoiceSettingsController } from './calls/voice-settings.controller.js';
import { VoiceSettingsService } from './calls/voice-settings.service.js';
import { ConnectionsController } from './connections/connections.controller.js';
import { ConnectionsService } from './connections/connections.service.js';
import { ChatHandler } from './conversation/chat.handler.js';
import { ChatTurnsController } from './conversation/chat-turns.controller.js';
import { ChatTurns } from './conversation/chat-turns.js';
import { ConversationController } from './conversation/conversation.controller.js';
import { ConversationRepository } from './conversation/conversation.repository.js';
import { ConversationService } from './conversation/conversation.service.js';
import { EscalationService } from './escalation/escalation.service.js';
import { FilesController } from './files/files.controller.js';
import { FilesService } from './files/files.service.js';
import { InventoryController } from './inventory/inventory.controller.js';
import { InventoryRepository } from './inventory/inventory.repository.js';
import { InventoryService } from './inventory/inventory.service.js';
import { MailboxesController } from './mailboxes/mailboxes.controller.js';
import { MailboxesService } from './mailboxes/mailboxes.service.js';
import { MarketController } from './market/market.controller.js';
import { MarketRepository } from './market/market.repository.js';
import { MarketService } from './market/market.service.js';
import { MemoryController } from './memory/memory.controller.js';
import { MemoryService } from './memory/memory.service.js';
import { StyleController } from './memory/style.controller.js';
import { StyleService } from './memory/style.service.js';
import { MemberNotifier } from './notifications/member-notifier.js';
import { OnboardingController } from './onboarding/onboarding.controller.js';
import { OnboardingRepository } from './onboarding/onboarding.repository.js';
import { OnboardingService } from './onboarding/onboarding.service.js';
import { OverviewController } from './overview/overview.controller.js';
import { OverviewService } from './overview/overview.service.js';
import { PolicyController } from './policy/policy.controller.js';
import { PolicyRepository } from './policy/policy.repository.js';
import { PolicyService } from './policy/policy.service.js';
import { SkillsController } from './skills/skills.controller.js';
import { SkillsService } from './skills/skills.service.js';
import { AccountsController } from './tenancy/accounts.controller.js';
import { AccountsService } from './tenancy/accounts.service.js';
import { AuthGuard, AuthService, TenantScopeInterceptor } from './tenancy/auth.guard.js';
import { TenancyRepository } from './tenancy/tenancy.repository.js';
import { TenancyService } from './tenancy/tenancy.service.js';
import { VaultController } from './vault/vault.controller.js';
import { VaultService } from './vault/vault.service.js';

// One Nest module per bounded context (domain.md §1). Modules talk through exported services
// and domain events; repositories stay private to their module.

@Module({
  controllers: [AccountsController],
  providers: [
    TenancyRepository,
    TenancyService,
    AccountsService,
    AuthService,
    AuthGuard,
    { provide: APP_INTERCEPTOR, useClass: TenantScopeInterceptor },
  ],
  exports: [TenancyService, AuthService, AuthGuard],
})
export class TenancyModule {}

@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}

@Module({ imports: [TenancyModule], providers: [MemberNotifier], exports: [MemberNotifier] })
export class NotificationsModule {}

@Module({
  imports: [TenancyModule, AuditModule, NotificationsModule],
  controllers: [PolicyController],
  providers: [PolicyRepository, PolicyService],
  exports: [PolicyService],
})
export class PolicyModule {}

@Module({
  imports: [TenancyModule],
  controllers: [ConversationController],
  providers: [ConversationRepository, ConversationService],
  exports: [ConversationService, ConversationRepository],
})
export class ConversationModule {}

@Module({
  imports: [TenancyModule, AuditModule],
  controllers: [ApprovalsController],
  providers: [ApprovalsRepository, ApprovalsService],
  exports: [ApprovalsService],
})
export class ApprovalsModule {}

@Module({
  imports: [TenancyModule, AuditModule],
  controllers: [InventoryController],
  providers: [InventoryRepository, InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}

@Module({
  imports: [TenancyModule],
  controllers: [FilesController],
  providers: [FilesService],
  exports: [FilesService],
})
export class FilesModule {}

@Module({
  imports: [
    TenancyModule,
    AuditModule,
    PolicyModule,
    ApprovalsModule,
    ConversationModule,
    NotificationsModule,
    InventoryModule,
    FilesModule,
  ],
  controllers: [ChatTurnsController],
  providers: [TaskRepository, ToolPipeline, ContextBuilder, AgentRuntime, ChatTurns, ChatHandler],
  exports: [AgentRuntime, TaskRepository, ChatHandler],
})
export class AgentModule {}

@Module({
  imports: [TenancyModule, AuditModule, AgentModule],
  controllers: [MarketController],
  providers: [MarketRepository, MarketService],
})
export class MarketModule {}

@Module({
  imports: [TenancyModule, AuditModule],
  controllers: [MailboxesController],
  providers: [MailboxesService],
})
export class MailboxesModule {}

@Module({
  imports: [TenancyModule, AuditModule, PolicyModule, NotificationsModule, AgentModule],
  controllers: [OnboardingController],
  providers: [OnboardingRepository, OnboardingService],
  exports: [OnboardingService],
})
export class OnboardingModule {}

@Module({
  imports: [
    TenancyModule,
    AuditModule,
    AgentModule,
    ApprovalsModule,
    OnboardingModule,
    ConversationModule,
    NotificationsModule,
  ],
  controllers: [CallsController, VoiceSettingsController, VoiceSamplesController],
  providers: [CallsRepository, CallsService, BrainHandler, VoiceSettingsService],
  exports: [CallsService, BrainHandler],
})
export class CallsModule {}

@Module({
  imports: [TenancyModule, ApprovalsModule, CallsModule, NotificationsModule, ConversationModule],
  providers: [EscalationService],
})
export class EscalationModule {}

@Module({
  imports: [TenancyModule, AuditModule, AgentModule],
  controllers: [AutonomyController],
  providers: [AutonomyService, RoutinesService, InboxWatcher],
  exports: [AutonomyService, RoutinesService, InboxWatcher],
})
export class AutonomyModule {}

@Module({
  imports: [TenancyModule, AuditModule],
  controllers: [MemoryController, StyleController],
  providers: [MemoryService, StyleService],
  exports: [MemoryService, StyleService],
})
export class MemoryModule {}

@Module({
  imports: [TenancyModule, AuditModule],
  controllers: [VaultController],
  providers: [VaultService],
})
export class VaultModule {}

@Module({
  imports: [TenancyModule, AuditModule],
  controllers: [SkillsController],
  providers: [SkillsService],
})
export class SkillsModule {}

@Module({
  imports: [TenancyModule, AuditModule],
  controllers: [ConnectionsController],
  providers: [ConnectionsService],
})
export class ConnectionsModule {}

@Module({
  imports: [TenancyModule, AuditModule, ConversationModule],
  controllers: [AccountController],
})
export class AccountModule {}

@Module({
  imports: [TenancyModule],
  controllers: [OverviewController],
  providers: [OverviewService],
})
export class OverviewModule {}

export const FEATURE_MODULES = [
  TenancyModule,
  AuditModule,
  PolicyModule,
  ConversationModule,
  NotificationsModule,
  ApprovalsModule,
  OnboardingModule,
  InventoryModule,
  FilesModule,
  AgentModule,
  CallsModule,
  EscalationModule,
  AutonomyModule,
  MemoryModule,
  MarketModule,
  MailboxesModule,
  VaultModule,
  SkillsModule,
  ConnectionsModule,
  AccountModule,
  OverviewModule,
];
