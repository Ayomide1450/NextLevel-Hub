/**
 * Fast, keyword-based skill matching — deliberately NOT an AI/embedding
 * call. This runs every time a recruiter loads the Kanban board (once per
 * candidate), so it needs to be instant with zero API cost, not a semantic
 * search hitting an external provider on every page load. Simple substring
 * matching against the opportunity's own text is honest about what it is:
 * a useful signal, not a sophisticated ranking.
 */
export function computeSkillMatch(
  candidateSkills: string[],
  opportunityText: string
): { matchedSkills: string[]; totalSkills: number; percentage: number } {
  if (candidateSkills.length === 0) {
    return { matchedSkills: [], totalSkills: 0, percentage: 0 };
  }

  const haystack = opportunityText.toLowerCase();
  const matchedSkills = candidateSkills.filter((skill) => haystack.includes(skill.toLowerCase()));

  return {
    matchedSkills,
    totalSkills: candidateSkills.length,
    percentage: Math.round((matchedSkills.length / candidateSkills.length) * 100),
  };
}
