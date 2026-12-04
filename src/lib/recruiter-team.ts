import crypto from "crypto";
import { prisma } from "@/lib/prisma";

// Team access for recruiters: one verified recruiter (the owner) can let
// colleagues into the same hiring workspace — in practice the AI interview
// invites and the candidate reports.
//
// Why a flat owner→member list and not a real Organisation model: a
// company's identity already lives on Profile (company, companyVerified)
// attached to a single User. A proper org entity would mean migrating every
// existing recruiter, every Opportunity.submittedBy, and the whole
// verification flow with it. This adds the visibility that was actually
// asked for and leaves that refactor for a day it's genuinely needed.
//
// Members ride on the OWNER's company verification rather than each needing
// their own — that's the point of a team. A colleague should not have to
// re-upload the company's registration document to read a report.

const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days — a colleague invite isn't urgent the way a candidate's 48h one is

export const TEAM_ACCESS_FULL = "FULL";
export const TEAM_ACCESS_VIEWER = "VIEWER";
const LEGACY_TEAM_ACCESS_MEMBER = "MEMBER";

export const TEAM_ACCESS_LEVELS = [TEAM_ACCESS_FULL, TEAM_ACCESS_VIEWER, LEGACY_TEAM_ACCESS_MEMBER] as const;
export type TeamAccessLevel = (typeof TEAM_ACCESS_LEVELS)[number];
export type EffectiveTeamAccessLevel = Exclude<TeamAccessLevel, typeof LEGACY_TEAM_ACCESS_MEMBER>;

export function isTeamAccessLevel(value: unknown): value is TeamAccessLevel {
  return typeof value === "string" && TEAM_ACCESS_LEVELS.includes(value as TeamAccessLevel);
}

export function normalizeTeamAccessLevel(value: unknown): EffectiveTeamAccessLevel | null {
  if (value === TEAM_ACCESS_VIEWER) return TEAM_ACCESS_VIEWER;
  if (value === TEAM_ACCESS_FULL || value === LEGACY_TEAM_ACCESS_MEMBER) return TEAM_ACCESS_FULL;
  return null;
}

export function hasFullTeamAccess(value: string | null | undefined): boolean {
  return value === TEAM_ACCESS_FULL || value === LEGACY_TEAM_ACCESS_MEMBER;
}

export function generateTeamInviteToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function teamInviteExpiryFromNow(now: Date = new Date()): Date {
  return new Date(now.getTime() + INVITE_TTL_MS);
}

export function isTeamInviteUsable(invite: { status: string; expiresAt: Date }, now: Date = new Date()): boolean {
  if (invite.status !== "PENDING") return false;
  return invite.expiresAt.getTime() > now.getTime();
}

export type TeamContext = {
  /**
   * Every recruiter id whose interview invites this user may see — their
   * own, plus every member of every workspace they own or belong to.
   * Always contains at least the caller's own id, so a recruiter with no
   * team behaves exactly as before this feature existed.
   */
  visibleRecruiterIds: string[];
  /** The workspace owner: the caller if they own one, else whoever invited them. */
  ownerRecruiterId: string;
  /** False for a VIEWER, who may read reports but not invite candidates. */
  canInviteCandidates: boolean;
  /** Only a workspace owner may add or remove colleagues. */
  canManageTeam: boolean;
};

/**
 * Resolves what a recruiter can see and do, accounting for team membership.
 *
 * Deliberately returns ids rather than a boolean per check: the interview
 * routes filter on `recruiterId: { in: visibleRecruiterIds }`, which means
 * a team member sees their colleagues' candidate reports without any route
 * needing to know teams exist. The alternative — an `isTeammate()` check
 * bolted onto each route — is how one of them ends up forgotten and leaks
 * another company's reports.
 */
export async function getTeamContext(userId: string): Promise<TeamContext> {
  const [owned, memberships] = await Promise.all([
    prisma.recruiterTeamMember.findMany({
      where: { ownerRecruiterId: userId },
      select: { memberUserId: true },
    }),
    prisma.recruiterTeamMember.findMany({
      where: { memberUserId: userId },
      // Ordered because `memberships[0]` below decides which workspace this
      // user belongs to when they sit on several, and that answer reaches
      // candidate-facing email. Unordered, it was whatever Postgres returned.
      orderBy: { createdAt: "asc" },
      select: { ownerRecruiterId: true, accessLevel: true },
    }),
  ]);

  // A member sees every invite created in any workspace they belong to,
  // including ones created by sibling members. Without this extra lookup a
  // full-access member could only see their own invites and the owner's,
  // which made a shared workspace look like it had silently lost results.
  const ownerRecruiterIds = memberships.map((m) => m.ownerRecruiterId);
  const teammates = ownerRecruiterIds.length
    ? await prisma.recruiterTeamMember.findMany({
        where: { ownerRecruiterId: { in: ownerRecruiterIds } },
        select: { memberUserId: true },
      })
    : [];

  // Someone can own a workspace AND sit on someone else's. Taking the first
  // membership as "the" owner is a deliberate simplification of a case that
  // shouldn't arise in practice; being an owner always wins.
  const membership = memberships[0];
  const isOwner = owned.length > 0 || !membership;

  const ids = new Set<string>([userId]);
  for (const m of owned) ids.add(m.memberUserId);
  for (const m of memberships) ids.add(m.ownerRecruiterId);
  for (const m of teammates) ids.add(m.memberUserId);

  return {
    visibleRecruiterIds: [...ids],
    ownerRecruiterId: isOwner ? userId : membership.ownerRecruiterId,
    canInviteCandidates: isOwner || memberships.some((m) => hasFullTeamAccess(m.accessLevel)),
    canManageTeam: isOwner,
  };
}

/**
 * The company verification that gates candidate invites, resolved through
 * the team.
 *
 * A colleague invited into a verified company's workspace inherits that
 * verification — checking only their OWN profile would block every team
 * member who never went through company verification themselves, which is
 * every team member by definition.
 */
export async function resolveVerifiedCompany(
  userId: string
): Promise<{ ok: true; companyName: string; ownerRecruiterId: string } | { ok: false; reason: "NOT_RECRUITER" | "NOT_VERIFIED" }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, name: true, profile: { select: { company: true, companyVerified: true } } },
  });
  if (!user || user.role !== "RECRUITER") return { ok: false, reason: "NOT_RECRUITER" };

  if (user.profile?.companyVerified) {
    return {
      ok: true,
      companyName: user.profile.company?.trim() || user.name?.trim() || "A hiring company",
      ownerRecruiterId: userId,
    };
  }

  // Not verified themselves — fall back to any workspace they belong to.
  const memberships = await prisma.recruiterTeamMember.findMany({
    where: { memberUserId: userId },
    orderBy: { createdAt: "asc" },
    select: { ownerRecruiterId: true },
  });
  if (memberships.length === 0) return { ok: false, reason: "NOT_VERIFIED" };

  // Oldest workspace first, deliberately. Somebody on two verified teams has
  // two possible company names, and an unordered findFirst picked between
  // them arbitrarily — so the name stamped on a candidate's invite, and from
  // there onto the email they receive, could change between sends.
  const owners = await prisma.user.findMany({
    where: { id: { in: memberships.map((m) => m.ownerRecruiterId) }, profile: { companyVerified: true } },
    select: { id: true, name: true, profile: { select: { company: true } } },
  });
  const order = new Map(memberships.map((m, i) => [m.ownerRecruiterId, i]));
  const owner =
    owners.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))[0] ?? null;
  if (!owner) return { ok: false, reason: "NOT_VERIFIED" };

  return {
    ok: true,
    companyName: owner.profile?.company?.trim() || owner.name?.trim() || "A hiring company",
    ownerRecruiterId: owner.id,
  };
}
