-- AlterTable
ALTER TABLE "CandidateAssessment" ADD COLUMN     "sectionEndsAt" TIMESTAMP(3),
ADD COLUMN     "sectionIndex" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sectionsJson" JSONB,
ADD COLUMN     "traitProfileJson" JSONB;

-- AlterTable
ALTER TABLE "AssessmentTemplate" ADD COLUMN     "sectionDurationsJson" JSONB,
ADD COLUMN     "sections" TEXT[] DEFAULT ARRAY['ENGLISH', 'QUANTITATIVE', 'PERSONALITY', 'ROLE']::TEXT[];

-- AlterTable
ALTER TABLE "AssessmentQuestion" ADD COLUMN     "bankItemId" TEXT,
ADD COLUMN     "passage" TEXT,
ADD COLUMN     "section" TEXT NOT NULL DEFAULT 'ROLE',
ADD COLUMN     "traitKey" TEXT;

