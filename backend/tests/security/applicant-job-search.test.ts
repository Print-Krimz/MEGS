import { expect, it, vi } from "vitest";
import { listSavedJobsService } from "../../src/services/applicant/saved-job.service.js";
import { fetchOpenJobs } from "../../src/services/applicant/application.service.js";

const db = vi.hoisted(() => ({
  savedJob: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
  jobPosting: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
}));
vi.mock("../../src/utils/prisma.js", () => ({ default: db }));
vi.mock("../../src/utils/supabase.js", () => ({ default: {} }));
vi.mock("../../src/middleware/upload.middleware.js", () => ({}));
vi.mock("../../src/workers/resume.worker.js", () => ({}));
vi.mock("../../src/services/scoring/scoring-configuration.service.js", () => ({}));
vi.mock("../../src/services/applicant/applicant.service.js", () => ({}));
vi.mock("../../src/services/applicant/resume-merge.service.js", () => ({}));
vi.mock("../../src/utils/notification.js", () => ({}));
vi.mock("../../src/utils/audit.js", () => ({}));

it.each(["  sample  ", "   "])("keeps both listing scopes consistent for %j", async search => {
  const filters = { search, page: 1, limit: 8 };
  await fetchOpenJobs(filters);
  await listSavedJobsService("sample-user", filters);
  const { where } = db.jobPosting.findMany.mock.lastCall![0];
  expect(where.status).toBe("OPEN");
  if (search.trim()) {
    expect(where.OR).toHaveLength(6);
    expect(where.OR).toContainEqual({ mrf: { client: { name: { contains: "sample", mode: "insensitive" } } } });
  } else {
    expect(where.OR).toBeUndefined();
  }
  const savedWhere = { userId: "sample-user", jobPosting: where };
  expect(db.savedJob.findMany.mock.lastCall![0].where).toEqual(savedWhere);
  expect(db.savedJob.count).toHaveBeenLastCalledWith({ where: savedWhere });
});

it.each([false, true])("selects applicant-visible saved job fields with pagination %j", async paginated => {
  const job = { id: 9, title: "Assistant", _count: { applications: 2 } };
  const savedAt = new Date("2026-01-01");
  db.savedJob.findMany.mockResolvedValueOnce([{ id: 4, createdAt: savedAt, jobPosting: job }]);
  db.savedJob.count.mockResolvedValueOnce(1);
  const rows = await listSavedJobsService("sample-user", paginated ? { page: 1, limit: 8 } : {});
  const projection = db.savedJob.findMany.mock.lastCall![0].include.jobPosting;
  expect(projection.include).toBeUndefined();
  expect(projection.select.mrf.select.client.select).toEqual({
    id: true, name: true, tradeName: true, industry: true, city: true, province: true,
  });
  expect(projection.select._count.select.applications).toBe(true);
  const items = [{ ...job, savedJobId: 4, savedAt }];
  expect(rows).toEqual(paginated ? { items, total: 1, page: 1, pageSize: 8, totalPages: 1 } : items);
});
