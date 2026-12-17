-- CreateTable
CREATE TABLE "market_entry" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "website" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "location" TEXT,
    "summary" TEXT,
    "facts" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "stage" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "source" TEXT NOT NULL DEFAULT 'owner',
    "researching_since" TIMESTAMPTZ,
    "researched_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "market_entry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "market_entry_tenant_id_kind_name_key" ON "market_entry"("tenant_id", "kind", "name");

-- CreateIndex
CREATE INDEX "market_entry_tenant_id_kind_idx" ON "market_entry"("tenant_id", "kind");
