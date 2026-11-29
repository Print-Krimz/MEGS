import { beforeEach, expect, it, vi } from "vitest";
import { generateComplianceRequirementsFromMRF } from "../../src/services/ta/ta.compliance.service.js";

const db = vi.hoisted(() => ({
  application: { findUnique: vi.fn() },
  complianceRequirement: { create: vi.fn() },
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
  db.$transaction.mockImplementation((writes) => Promise.all(writes));
});

it("submits every ordered requirement in one transaction", async () => {
  const rows = await generateComplianceRequirementsFromMRF(1);
  expect(db.$transaction).toHaveBeenCalledTimes(1);
  expect(db.$transaction.mock.calls[0][0]).toEqual(db.complianceRequirement.create.mock.results.map(result => result.value));
  expect(rows.map(row => row.documentLabel)).toEqual(templates.map(item => item.documentLabel));
  expect(notify).toHaveBeenCalledTimes(1);
});

it("propagates a failed commit without sending a checklist notice", async () => {
  db.$transaction.mockRejectedValue(new Error("commit failed"));
  await expect(generateComplianceRequirementsFromMRF(1)).rejects.toThrow("commit failed");
  expect(notify).not.toHaveBeenCalled();
});

it("skips an already complete checklist", async () => {
  db.application.findUnique.mockResolvedValue({ ...application, complianceRequirements: templates });
  expect(await generateComplianceRequirementsFromMRF(1)).toEqual([]);
  expect(db.$transaction).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
});
