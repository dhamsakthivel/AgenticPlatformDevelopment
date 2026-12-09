import { describe, expect, it } from "vitest";
import { daysUntil } from "./format";
import { memberSignals, runAgent } from "./engine";
import { priceService } from "./price";
import { members, planFor } from "../data/knowledge";
import type { Member } from "./types";

const maria = members.find((member) => member.id === "maria") as Member;
const james = members.find((member) => member.id === "james") as Member;
const elena = members.find((member) => member.id === "elena") as Member;

function paidMedical(member: Member): number {
  return member.claims
    .filter((claim) => claim.kind === "medical" && claim.status === "paid")
    .reduce((sum, claim) => sum + claim.memberPaid, 0);
}

describe("sample chart balances", () => {
  it("keeps Maria's paid medical claims equal to her out-of-pocket accumulator", () => {
    const oop = maria.accumulators.find((item) => item.kind === "oop");
    expect(paidMedical(maria)).toBe(1280);
    expect(oop?.met).toBe(1280);
  });

  it("keeps James's paid medical claims equal to his deductible", () => {
    const deductible = james.accumulators.find((item) => item.kind === "deductible");
    expect(paidMedical(james)).toBe(1120);
    expect(deductible?.met).toBe(1120);
  });

  it("counts 23 days from the scenario date to Maria's appeal deadline", () => {
    const claim = maria.claims.find((item) => item.id === "m-pt");
    expect(claim?.appealDeadline).toBe("2027-01-01");
    expect(daysUntil("2027-01-01")).toBe(23);
    expect(memberSignals(maria)[0]?.detail).toContain("23 days");
  });
});

describe("coverage answers", () => {
  it("prices James's lumbar MRI from the remaining deductible and coinsurance", () => {
    const run = runAgent(james, "Is my lumbar MRI covered, and what will I pay?");
    expect(run.determination.status).toBe("conditional");
    expect(run.determination.memberPays).toBe("$500");
    expect(run.determination.planPays).toBe("$480");
    expect(run.determination.score).toBe(48);
    expect(run.determination.improvedScore).toBe(90);
    expect(run.determination.artifact).toBeNull();
    expect(run.determination.narrative.join(" ")).toContain("RAD-MRI-04");
    expect(run.determination.narrative.join(" ")).toContain("4 weeks");
  });

  it("drafts a prior authorization that keeps the six-week gap visible", () => {
    const run = runAgent(james, "Draft the prior authorization");
    expect(run.determination.artifact?.kind).toBe("prior-auth");
    expect(run.determination.artifact?.body).toContain("72148");
    expect(run.determination.artifact?.body).toContain("4 weeks");
    expect(run.determination.artifact?.body).toContain("Do not represent");
  });

  it("prices a specialist visit entirely against James's remaining deductible", () => {
    const run = runAgent(james, "What will a specialist visit cost?");
    expect(run.determination.memberPays).toBe("$240");
    expect(run.determination.planPays).toBe("$0");
    expect(run.determination.score).toBeNull();
  });

  it("reports the deductible that is still open", () => {
    const run = runAgent(james, "How close am I to my deductible?");
    expect(run.determination.memberPays).toBe("$380");
    expect(run.determination.narrative.join(" ")).toContain("$1,120");
  });

  it("explains Maria's therapy denial and the open appeal window", () => {
    const run = runAgent(maria, "Why was my physical therapy claim denied?");
    const text = run.determination.narrative.join(" ");
    expect(run.determination.score).toBe(40);
    expect(run.determination.improvedScore).toBe(80);
    expect(text).toContain("CARC 197");
    expect(text).toContain("23 days");
    expect(text).toContain("January 1, 2027");
    expect(run.determination.artifact).toBeNull();
  });

  it("drafts Maria's reconsideration around the October 28 referral", () => {
    const run = runAgent(maria, "Draft an appeal for the denied physical therapy");
    expect(run.determination.artifact?.kind).toBe("appeal");
    expect(run.determination.artifact?.body).toContain("October 28");
    expect(run.determination.artifact?.body).toContain("CARC 197");
  });

  it("prices Maria's next Jardiance fill as unmet deductible plus the tier copay", () => {
    const run = runAgent(maria, "What will I pay for Jardiance?");
    expect(run.determination.memberPays).toBe("$107");
    expect(run.determination.planPays).toBe("$473");
    expect(run.determination.score).toBe(48);
    expect(run.determination.improvedScore).toBe(66);
  });

  it("prices a 90-day Jardiance fill separately", () => {
    const run = runAgent(maria, "What is the cost of a 90-day mail order of Jardiance?");
    expect(run.determination.memberPays).toBe("$154");
    expect(run.determination.planPays).toBe("$1,296");
  });

  it("prices metformin at the tier 1 copay with no approval score", () => {
    const run = runAgent(maria, "What will I pay for metformin?");
    expect(run.determination.status).toBe("covered");
    expect(run.determination.memberPays).toBe("$0");
    expect(run.determination.score).toBeNull();
  });

  it("prices Maria's knee MRI with the Medicare Advantage copay and a lower score", () => {
    const run = runAgent(maria, "Is a knee MRI covered?");
    expect(run.determination.memberPays).toBe("$175");
    expect(run.determination.planPays).toBe("$805");
    expect(run.determination.score).toBe(24);
    expect(run.determination.improvedScore).toBe(78);
    expect(run.determination.narrative.join(" ")).toContain("IMG-ADV-12");
  });

  it("refuses to invent a price for a benefit outside the sample library", () => {
    const run = runAgent(maria, "Is acupuncture covered?");
    expect(run.determination.status).toBe("information");
    expect(run.determination.memberPays).toBe("—");
    expect(run.determination.narrative.join(" ")).not.toMatch(/\$\d/);
  });

  it("does not treat James's paid therapy as a denial or borrow Maria's chart", () => {
    const run = runAgent(james, "Why was my physical therapy denied?");
    const text = run.determination.narrative.join(" ");
    expect(run.determination.status).toBe("information");
    expect(text).not.toMatch(/Patel|Jardiance|Chen/);
    expect(text).toContain("$940");
  });

  it("keeps weight-management Ozempic excluded and warns against changing a diagnosis", () => {
    const run = runAgent(james, "Is Ozempic covered?");
    expect(run.determination.status).toBe("not_covered");
    expect(run.determination.score).toBe(12);
    expect(run.determination.improvedScore).toBe(34);
    expect(run.determination.narrative.join(" ")).toContain("not a reason to change a diagnosis");
  });

  it("flags a second GLP-1 for Maria", () => {
    const run = runAgent(maria, "Is Ozempic covered?");
    expect(run.determination.status).toBe("conditional");
    expect(run.determination.score).toBe(16);
    expect(run.determination.improvedScore).toBe(44);
    expect(run.determination.narrative.join(" ")).toContain("Jardiance");
  });

  it("sends Breo through the exception path and names Wixela", () => {
    const run = runAgent(elena, "Is Breo covered?");
    const text = run.determination.narrative.join(" ");
    expect(run.determination.status).toBe("conditional");
    expect(run.determination.score).toBe(26);
    expect(run.determination.improvedScore).toBe(64);
    expect(run.determination.memberPays).toBe("$0");
    expect(run.determination.planPays).toBe("$468");
    expect(text).toContain("Wixela");
    expect(text).toContain("$0");
  });

  it("drafts Elena's pharmacy exception without treating the trial as complete", () => {
    const run = runAgent(elena, "Draft a pharmacy exception request");
    expect(run.determination.artifact?.kind).toBe("pharmacy-exception");
    expect(run.determination.artifact?.body).toContain("not on file");
    expect(run.determination.artifact?.body).toContain("12");
  });

  it("answers an MRI for Elena from her own chart", () => {
    const run = runAgent(elena, "Is an MRI covered?");
    expect(run.determination.memberPays).toBe("$0");
    expect(run.determination.score).toBe(16);
    expect(run.determination.improvedScore).toBe(42);
    expect(run.determination.narrative.join(" ")).not.toContain("Lakeside");
  });

  it("does not invent an out-of-network coinsurance", () => {
    const run = runAgent(james, "What do I pay out of network?");
    const text = run.determination.narrative.join(" ");
    expect(text).toContain("separate deductible");
    expect(text).not.toMatch(/\$\d/);
  });

  it("caps a copay when out-of-pocket room is gone", () => {
    const capped: Member = {
      ...maria,
      accumulators: maria.accumulators.map((item) => (item.kind === "oop" ? { ...item, met: item.limit } : item)),
    };
    const price = priceService(capped, planFor(capped).services.specialist);
    expect(price.member).toBe(0);
    expect(price.lines.join(" ")).toContain("caps");
  });
});
