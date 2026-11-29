import prisma from "../../utils/prisma.js";
import { buildLocationMatcher, buildSalaryMrfFilter } from "../../utils/job-filters.js";

export interface ApplicantJobFilters {
  search?: string;
  location?: string;
  salaryMin?: number;
  salaryMax?: number;
}

/** The worksite shown to applicants: the posting's own location, else the requisition's. */
const worksiteOf = (job: { location: string | null; mrf: { location: string | null } | null }) =>
  job.location?.trim() || job.mrf?.location?.trim() || null;

/**
 * Prisma `where` fragments for keyword, location and salary filters. Location is matched in
 * code (see utils/job-filters) against the open postings' worksite text, then applied as an id list.
 */
export const buildApplicantJobWhere = async (filters?: ApplicantJobFilters) => {
  const where: Record<string, unknown> = {};

  const term = filters?.search?.trim();
  if (term) {
    where.OR = [
      { title: { contains: term, mode: "insensitive" } },
      { description: { contains: term, mode: "insensitive" } },
      { requirements: { contains: term, mode: "insensitive" } },
      { location: { contains: term, mode: "insensitive" } },
      // The landing page's "Hiring now" chips search by company, so the client's names must match too.
      { mrf: { client: { name: { contains: term, mode: "insensitive" } } } },
      { mrf: { client: { tradeName: { contains: term, mode: "insensitive" } } } },
    ];
  }

  const matcher = buildLocationMatcher(filters?.location);
  if (matcher) {
    const open = await prisma.jobPosting.findMany({
      where: { status: "OPEN" },
      select: { id: true, location: true, mrf: { select: { location: true } } },
    });
    where.id = { in: open.filter((job) => matcher(worksiteOf(job))).map((job) => job.id) };
  }

  const mrf = buildSalaryMrfFilter(filters?.salaryMin, filters?.salaryMax);
  if (mrf) where.mrf = mrf;

  return where;
};
