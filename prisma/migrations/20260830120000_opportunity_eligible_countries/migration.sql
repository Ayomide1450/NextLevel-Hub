-- Opportunity.country is renamed to `destinationCountry` at the Prisma/TS
-- level only (via @map("country")) — the underlying column is untouched,
-- so no ALTER is needed for that half of this change.

-- AlterTable: add the new structured eligible-countries list. Additive,
-- defaults to an empty array so every existing row is unaffected.
ALTER TABLE "Opportunity" ADD COLUMN "eligibleCountries" TEXT[] NOT NULL DEFAULT '{}';
