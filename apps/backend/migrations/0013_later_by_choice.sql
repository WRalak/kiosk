-- Orders for later are only for shops whose owner chose them. Some demo shops had them on without anybody choosing.
-- A choice is always written down in shop_hour_changes; a branch starts with what its main shop chose.
UPDATE "businesses" b SET "takes_scheduled" = false
WHERE b."takes_scheduled"
  AND NOT EXISTS (
    SELECT 1 FROM "shop_hour_changes" c
    WHERE c."kind" = 'scheduling' AND c."business_id" IN (b."id", b."parent_id")
  );
