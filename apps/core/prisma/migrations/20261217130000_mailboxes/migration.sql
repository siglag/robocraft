-- CreateTable
CREATE TABLE "mailbox" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "address" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "sealed_token" TEXT,
    "last_error" TEXT,
    "connected_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "mailbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mailbox_tenant_id_address_key" ON "mailbox"("tenant_id", "address");
