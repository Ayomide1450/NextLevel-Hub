import { describe, it, expect } from "vitest";
import { PIPELINE_COLUMNS, pipelineStatusLabel } from "@/app/recruiter/(dashboard)/applicants/[opportunityId]/pipeline";

// pipeline.ts has zero Next/Prisma imports (see its own file), so it's safe
// to import directly under plain-Node Vitest like everything else here.
describe("pipelineStatusLabel", () => {
  it("labels every status covered by a pipeline column", () => {
    for (const col of PIPELINE_COLUMNS) {
      for (const status of col.statuses) {
        expect(pipelineStatusLabel(status)).toBe(col.label);
      }
    }
  });

  it("groups the three self-tracked pre-application statuses under Applied", () => {
    expect(pipelineStatusLabel("INTERESTED")).toBe("Applied");
    expect(pipelineStatusLabel("PREPARING")).toBe("Applied");
    expect(pipelineStatusLabel("APPLIED")).toBe("Applied");
  });

  it("falls back to the raw value for an unmapped status rather than throwing", () => {
    expect(pipelineStatusLabel("SOMETHING_NEW")).toBe("SOMETHING_NEW");
  });
});
