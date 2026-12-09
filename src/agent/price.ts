import type { Accumulator, DrugCoverage, Member, Price, ServiceBenefit } from "./types";
import { money } from "./format";

function accumulator(member: Member, kind: Accumulator["kind"]): Accumulator | undefined {
  return member.accumulators.find((item) => item.kind === kind);
}

function capToOop(member: Member, amount: number): number {
  const oop = accumulator(member, "oop");
  if (!oop || oop.limit <= 0) return amount;
  return Math.min(amount, Math.max(oop.limit - oop.met, 0));
}

export function priceService(member: Member, benefit: ServiceBenefit, noun = "allowed amount"): Price {
  if (!benefit.covered) {
    return {
      member: null,
      plan: null,
      lines: [benefit.exclusion ?? "This service is not a covered benefit on the sample plan."],
    };
  }

  const allowed = benefit.allowedAmount ?? 0;
  const oop = accumulator(member, "oop");

  if (benefit.copay != null && !benefit.appliesDeductible) {
    const memberPays = capToOop(member, benefit.copay);
    const planPays = Math.max(allowed - memberPays, 0);
    const lines = [`You pay ${money(memberPays)}.`];
    if (allowed > 0) {
      lines.push(`The sample ${noun} is ${money(allowed)}, so the plan pays about ${money(planPays)}.`);
    }
    if (memberPays < benefit.copay) {
      lines.push(`Out-of-pocket room caps the member cost at ${money(memberPays)}.`);
    }
    if (oop && oop.limit > 0) {
      const room = Math.max(oop.limit - oop.met, 0);
      lines.push(`You have ${money(room)} of out-of-pocket room today.`);
    }
    return { member: memberPays, plan: planPays, lines };
  }

  const deductible = accumulator(member, "deductible");
  const remainingDed =
    benefit.appliesDeductible && deductible ? Math.max(deductible.limit - deductible.met, 0) : 0;
  const towardDeductible = Math.min(remainingDed, allowed);
  const rate = benefit.coinsurance ?? 0;
  const coinsurance = Math.round((allowed - towardDeductible) * rate);
  const raw = towardDeductible + coinsurance;
  const memberPays = capToOop(member, raw);
  const planPays = Math.max(allowed - memberPays, 0);
  const lines: string[] = [];

  if (benefit.appliesDeductible && deductible && deductible.limit > 0) {
    lines.push(`You have ${money(remainingDed)} of the ${money(deductible.limit)} deductible left.`);
  }

  if (towardDeductible > 0 && coinsurance > 0) {
    lines.push(
      `${money(towardDeductible)} of the ${money(allowed)} ${noun} finishes that deductible, then ${Math.round(rate * 100)}% coinsurance on the remaining ${money(allowed - towardDeductible)} is ${money(coinsurance)}.`,
    );
  } else if (towardDeductible > 0) {
    lines.push(
      `The sample ${noun} is ${money(allowed)}, and all of it applies to the deductible. You pay ${money(towardDeductible)}. The plan pays ${money(Math.max(allowed - towardDeductible, 0))} before any out-of-pocket cap.`,
    );
  } else if (coinsurance > 0) {
    lines.push(
      `The deductible is already met. You pay ${Math.round(rate * 100)}% of the ${money(allowed)} ${noun}, which is ${money(coinsurance)}.`,
    );
  }

  if (memberPays !== raw) {
    lines.push(`Out-of-pocket room caps the member cost at ${money(memberPays)}. The plan pays about ${money(planPays)}.`);
  } else if (!(towardDeductible > 0 && coinsurance === 0)) {
    lines.push(`Estimated member cost is ${money(memberPays)}. The plan pays about ${money(planPays)}.`);
  } else if (memberPays !== towardDeductible) {
    lines.push(`Estimated member cost is ${money(memberPays)}.`);
  }

  if (oop && oop.limit > 0) {
    const room = Math.max(oop.limit - oop.met, 0);
    lines.push(`You have ${money(room)} of out-of-pocket room today. This estimate would use ${money(memberPays)} of it.`);
  }

  return { member: memberPays, plan: planPays, lines };
}

export function priceDrug(member: Member, coverage: DrugCoverage, days: 30 | 90): Price {
  if (coverage.status === "not_covered" || coverage.status === "non_formulary") {
    return {
      member: null,
      plan: null,
      lines: coverage.exclusion ? [coverage.exclusion] : [],
    };
  }

  const copay = days === 90 ? (coverage.copay90 ?? coverage.copay30 ?? 0) : (coverage.copay30 ?? 0);
  const allowed =
    days === 90 ? (coverage.allowed90 ?? (coverage.allowed30 ?? 0) * 3) : (coverage.allowed30 ?? 0);
  const pharmacyDeductible = accumulator(member, "pharmacy-deductible");
  const unmet =
    coverage.deductibleApplies && pharmacyDeductible
      ? Math.max(pharmacyDeductible.limit - pharmacyDeductible.met, 0)
      : 0;
  const memberPays = unmet + copay;
  const planPays = Math.max(allowed - memberPays, 0);
  const lines: string[] = [];

  if (unmet > 0) {
    lines.push(
      `This sample rule collects the unmet pharmacy deductible (${money(unmet)}) and then the tier copay (${money(copay)}) on this ${days}-day fill.`,
    );
  } else {
    lines.push(`The sample copay for a ${days}-day fill is ${money(copay)}.`);
  }

  if (allowed > 0) {
    lines.push(
      `Using a sample allowed amount of ${money(allowed)}, you pay ${money(memberPays)} and the plan pays about ${money(planPays)}.`,
    );
  }

  return { member: memberPays, plan: planPays, lines };
}
