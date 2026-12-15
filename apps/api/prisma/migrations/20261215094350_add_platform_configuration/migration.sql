-- CreateTable
CREATE TABLE "PlatformConfiguration" (
    "id" TEXT NOT NULL DEFAULT 'platform',
    "operatorOrganizationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformConfiguration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlatformConfiguration_operatorOrganizationId_key" ON "PlatformConfiguration"("operatorOrganizationId");

-- AddForeignKey
ALTER TABLE "PlatformConfiguration" ADD CONSTRAINT "PlatformConfiguration_operatorOrganizationId_fkey" FOREIGN KEY ("operatorOrganizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enforce a single platform configuration record
ALTER TABLE "PlatformConfiguration"
ADD CONSTRAINT "PlatformConfiguration_singleton_id_check"
CHECK ("id" = 'platform');
