-- Cleans up any Opportunity.imageUrl values that aren't actually direct
-- image file links — the same bug class as the Magnific.com search-page
-- URL that was found broken. Run this in Supabase's SQL Editor.
--
-- Safe to run: this only touches the imageUrl column. Any opportunity
-- with a broken imageUrl falls back to the navy gradient placeholder
-- (already built into both the listing and detail pages) instead of a
-- broken image icon — nothing else about the listing is affected.

-- Step 1 — see what would be affected before changing anything:
SELECT id, title, "imageUrl"
FROM "Opportunity"
WHERE "imageUrl" IS NOT NULL
  AND "imageUrl" !~* '\.(jpe?g|png|gif|webp|avif|svg)(\?|$)';

-- Step 2 — once you've reviewed the list above, run this to actually clean it up:
UPDATE "Opportunity"
SET "imageUrl" = NULL
WHERE "imageUrl" IS NOT NULL
  AND "imageUrl" !~* '\.(jpe?g|png|gif|webp|avif|svg)(\?|$)';
