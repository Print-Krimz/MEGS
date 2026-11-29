import { beforeEach, expect, it, vi } from "vitest";
import { generateComplianceRequirementsFromMRF } from "../../src/services/ta/ta.compliance.service.js";

const db = vi.hoisted(() => ({
  application: { findUnique: vi.fn() },
  complianceRequirement: { create: vi.fn() },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));
const notify = vi.hoisted(() => vi.fn());
vi.mock("../../src/utils/prisma.js", () => ({ default: db }));
vi.mock("../../src/utils/notification.js", () => ({ sendNotification: notify }));
vi.mock("../../src/utils/audit.js", () => ({ logAudit: vi.fn() }));

const templates = [
  { documentLabel: "Government ID", isRequired: true },
  { documentLabel: "Fit to Work", isRequired: true },
];
const application = {
  userId: "test-applicant",
  jobPosting: { mrf: { complianceTemplates: templates } },
  complianceRequirements: [],
};
beforeEach(() => {
  vi.resetAllMocks();
  db.application.findUnique.mockResolvedValue(application);
  db.complianceRequirement.create.mockImplementation(({ data }) => Promise.resolve(data));
  db.$queryRaw.mockResolvedValue([{ id: 1 }]);
  // The interactive transaction runs its callback with the same mocked client.
  db.$transaction.mockImplementation((work) => work(db));
});

it("locks the application, then writes every ordered requirement in one transaction", async () => {
  const rows = await generateComplianceRequirementsFromMRF(1);
  expect(db.$transaction).toHaveBeenCalledTimes(1);
  expect(db.$queryRaw.mock.calls[0][0].join("?")).toContain('FROM "Application" WHERE id = ? FOR UPDATE');
  expect(db.$queryRaw.mock.calls[0][1]).toBe(1);
  // The lock is taken before the existing checklist is read.
  expect(db.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(db.application.findUnique.mock.invocationCallOrder[0]);
  expect(rows.map(row => row.documentLabel)).toEqual(templates.map(item => item.documentLabel));
  expect(notify).toHaveBeenCalledTimes(1);
});

it("propagates a failed commit without sending a checklist notice", async () => {
  db.$transaction.mockRejectedValue(new Error("commit failed"));
  await expect(generateComplianceRequirementsFromMRF(1)).rejects.toThrow("commit failed");
  expect(notify).not.toHaveBeenCalled();
});

it("propagates a failed item write without sending a checklist notice", async () => {
  db.complianceRequirement.create.mockRejectedValueOnce(new Error("write failed"));
  await expect(generateComplianceRequirementsFromMRF(1)).rejects.toThrow("write failed");
  expect(notify).not.toHaveBeenCalled();
});

it("skips an already complete checklist", async () => {
  db.application.findUnique.mockResolvedValue({ ...application, complianceRequirements: templates });
  expect(await generateComplianceRequirementsFromMRF(1)).toEqual([]);
  expect(db.complianceRequirement.create).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
});
