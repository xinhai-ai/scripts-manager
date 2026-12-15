-- CreateTable
CREATE TABLE IF NOT EXISTS "RevokedToken" (
    "jti" TEXT NOT NULL PRIMARY KEY,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Category_order_idx" ON "Category"("order");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Script_categoryId_idx" ON "Script"("categoryId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Script_updatedAt_idx" ON "Script"("updatedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ScriptUsage_scriptId_idx" ON "ScriptUsage"("scriptId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ScriptUsage_timestamp_idx" ON "ScriptUsage"("timestamp");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UploadedFile_createdAt_idx" ON "UploadedFile"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RevokedToken_expiresAt_idx" ON "RevokedToken"("expiresAt");
