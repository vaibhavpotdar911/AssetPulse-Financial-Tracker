-- AssetPulse Supabase (PostgreSQL) Schema
-- Matches the exact table and column names from prisma/schema.prisma
-- so existing MySQL data can be migrated 1:1 with zero data loss.

CREATE TABLE IF NOT EXISTS "users" (
  "id" TEXT PRIMARY KEY,
  "email" TEXT NOT NULL UNIQUE,
  "password" TEXT,
  "name" TEXT,
  "googleId" TEXT UNIQUE,
  "authProvider" TEXT NOT NULL DEFAULT 'credentials',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "deposit_folders" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "color" TEXT NOT NULL DEFAULT 'emerald',
  "icon" TEXT NOT NULL DEFAULT 'folder',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "deposit_folders_userId_idx" ON "deposit_folders"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "deposit_folders_userId_lower_name_idx" ON "deposit_folders"("userId", LOWER("name"));

CREATE TABLE IF NOT EXISTS "fixed_deposits" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "folderId" TEXT REFERENCES "deposit_folders"("id") ON DELETE SET NULL,
  "bankName" TEXT NOT NULL,
  "accountNumber" TEXT NOT NULL,
  "principalAmount" DOUBLE PRECISION NOT NULL,
  "annualRate" DOUBLE PRECISION NOT NULL,
  "compoundingFrequency" TEXT NOT NULL,
  "startDate" TIMESTAMPTZ NOT NULL,
  "maturityDate" TIMESTAMPTZ NOT NULL,
  "maturityAmount" DOUBLE PRECISION NOT NULL,
  "totalInterestEarned" DOUBLE PRECISION NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "isAutoRenew" BOOLEAN NOT NULL DEFAULT FALSE,
  "notes" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "fixed_deposits_userId_idx" ON "fixed_deposits"("userId");
CREATE INDEX IF NOT EXISTS "fixed_deposits_folderId_idx" ON "fixed_deposits"("folderId");
CREATE INDEX IF NOT EXISTS "fixed_deposits_userId_folderId_idx" ON "fixed_deposits"("userId", "folderId");
CREATE INDEX IF NOT EXISTS "fixed_deposits_status_idx" ON "fixed_deposits"("status");
CREATE INDEX IF NOT EXISTS "fixed_deposits_maturityDate_idx" ON "fixed_deposits"("maturityDate");
CREATE INDEX IF NOT EXISTS "fixed_deposits_bankName_idx" ON "fixed_deposits"("bankName");

CREATE TABLE IF NOT EXISTS "audit_logs" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "depositId" TEXT REFERENCES "fixed_deposits"("id") ON DELETE SET NULL,
  "action" TEXT NOT NULL,
  "bankName" TEXT NOT NULL,
  "accountNumber" TEXT NOT NULL,
  "principalAmount" DOUBLE PRECISION NOT NULL,
  "realizedInterest" DOUBLE PRECISION,
  "penaltyAmount" DOUBLE PRECISION,
  "dispositionType" TEXT,
  "destinationAccount" TEXT,
  "notes" TEXT,
  "snapshotData" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "audit_logs_userId_idx" ON "audit_logs"("userId");
CREATE INDEX IF NOT EXISTS "audit_logs_depositId_idx" ON "audit_logs"("depositId");
CREATE INDEX IF NOT EXISTS "audit_logs_action_idx" ON "audit_logs"("action");
CREATE INDEX IF NOT EXISTS "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");
CREATE INDEX IF NOT EXISTS "audit_logs_bankName_idx" ON "audit_logs"("bankName");

CREATE TABLE IF NOT EXISTS "notifications" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "depositId" TEXT REFERENCES "fixed_deposits"("id") ON DELETE CASCADE,
  "type" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'info',
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "isRead" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "readAt" TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS "notifications_userId_idx" ON "notifications"("userId");
CREATE INDEX IF NOT EXISTS "notifications_userId_isRead_idx" ON "notifications"("userId", "isRead");
CREATE INDEX IF NOT EXISTS "notifications_depositId_type_idx" ON "notifications"("depositId", "type");
CREATE INDEX IF NOT EXISTS "notifications_createdAt_idx" ON "notifications"("createdAt");

CREATE TABLE IF NOT EXISTS "user_settings" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
  "emailAlertsEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "emailProvider" TEXT NOT NULL DEFAULT 'custom_smtp',
  "emailTo" TEXT,
  "smtpHost" TEXT,
  "smtpPort" INTEGER DEFAULT 587,
  "smtpSecure" BOOLEAN NOT NULL DEFAULT FALSE,
  "smtpUser" TEXT,
  "smtpPassword" TEXT,
  "smtpFrom" TEXT,
  "telegramAlertsEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "telegramBotToken" TEXT,
  "telegramChatId" TEXT,
  "notifyMaturedToday" BOOLEAN NOT NULL DEFAULT TRUE,
  "notify7Days" BOOLEAN NOT NULL DEFAULT TRUE,
  "notify14Days" BOOLEAN NOT NULL DEFAULT TRUE,
  "notify30Days" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "sip_schedules" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL,
  "assetType" TEXT NOT NULL,
  "frequency" TEXT NOT NULL,
  "dayOfWeek" INTEGER,
  "dayOfMonth" INTEGER,
  "installmentAmount" DOUBLE PRECISION NOT NULL,
  "annualRate" DOUBLE PRECISION,
  "compoundingFrequency" TEXT,
  "tenureMonths" INTEGER,
  "targetMaturityAmount" DOUBLE PRECISION,
  "startDate" TIMESTAMPTZ NOT NULL,
  "endDate" TIMESTAMPTZ,
  "schemeCode" TEXT,
  "schemeName" TEXT,
  "folioNumber" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "totalInvested" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "installmentsExecuted" INTEGER NOT NULL DEFAULT 0,
  "nextExecutionDate" TIMESTAMPTZ NOT NULL,
  "notes" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "sip_schedules_userId_idx" ON "sip_schedules"("userId");
CREATE INDEX IF NOT EXISTS "sip_schedules_status_idx" ON "sip_schedules"("status");
CREATE INDEX IF NOT EXISTS "sip_schedules_nextExecutionDate_idx" ON "sip_schedules"("nextExecutionDate");
CREATE INDEX IF NOT EXISTS "sip_schedules_assetType_idx" ON "sip_schedules"("assetType");

CREATE TABLE IF NOT EXISTS "sip_executions" (
  "id" TEXT PRIMARY KEY,
  "sipScheduleId" TEXT NOT NULL REFERENCES "sip_schedules"("id") ON DELETE CASCADE,
  "executionDate" TIMESTAMPTZ NOT NULL,
  "amount" DOUBLE PRECISION NOT NULL,
  "navOrPrice" DOUBLE PRECISION,
  "unitsAllocated" DOUBLE PRECISION,
  "notes" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "sip_executions_sipScheduleId_idx" ON "sip_executions"("sipScheduleId");
CREATE INDEX IF NOT EXISTS "sip_executions_executionDate_idx" ON "sip_executions"("executionDate");
