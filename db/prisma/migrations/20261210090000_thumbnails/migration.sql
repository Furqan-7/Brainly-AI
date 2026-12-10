-- CreateTable
CREATE TABLE "Thumbnail" (
    "memoryId" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "mime" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Thumbnail_pkey" PRIMARY KEY ("memoryId")
);

-- AddForeignKey
ALTER TABLE "Thumbnail" ADD CONSTRAINT "Thumbnail_memoryId_fkey" FOREIGN KEY ("memoryId") REFERENCES "Memories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Let every reel and TikTok without a copy try again now, rather than after the old wait
UPDATE "Memories"
SET "metadata" = "metadata" - 'thumbnail_failed_at'
WHERE "type" IN ('reel', 'tiktok') AND "metadata" ? 'thumbnail_failed_at';
