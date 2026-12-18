-- CreateTable
CREATE TABLE "market_event" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "market_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talk_style" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "learned" TEXT NOT NULL DEFAULT '',
    "custom" TEXT NOT NULL DEFAULT '',
    "learned_at" TIMESTAMPTZ,
    "learned_from" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "talk_style_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "market_event_tenant_id_entry_id_at_idx" ON "market_event"("tenant_id", "entry_id", "at");

-- CreateIndex
CREATE UNIQUE INDEX "talk_style_tenant_id_member_id_key" ON "talk_style"("tenant_id", "member_id");

-- AddForeignKey
ALTER TABLE "market_event" ADD CONSTRAINT "market_event_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "market_entry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
