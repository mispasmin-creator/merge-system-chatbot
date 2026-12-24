-- CreateTable
CREATE TABLE "app_settings" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedByLoginId" INTEGER,

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);
