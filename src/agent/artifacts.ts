import type { Artifact, Claim, Drug, Episode, Factor, Member, Plan } from "./types";
import { fullName, money, prettyDate, AS_OF } from "./format";

function header(member: Member, plan: Plan): string[] {
  return [
    "SAMPLE DOCUMENT",
    "Hackathon scenario. Not a filing, a coverage decision, or a Humana letter.",
    "",
    `Member: ${fullName(member)}`,
    `Member ID: ${member.memberNumber}`,
    `Plan: ${plan.name} (${plan.lob})`,
    `PCP: ${member.pcp}, ${member.clinic}`,
    `Scenario date: ${prettyDate(AS_OF)}`,
    "",
  ];
}

export function appealArtifact(member: Member, plan: Plan, claim: Claim): Artifact {
  const referral = member.referrals.find((item) => item.serviceId === claim.serviceId);
  const lines = [
    ...header(member, plan),
    "Reconsideration request",
    "",
    `Claim: ${claim.service}`,
    `Date of service: ${prettyDate(claim.date)}`,
    `Provider: ${claim.provider}`,
    `Denial: ${claim.code ?? "See claim"} `,
    `Reason on file: ${claim.reason ?? "Administrative denial."}`,
    "",
    `${fullName(member)} asks the plan to reconsider this denial.`,
    "The benefit is covered. The sample chart shows an administrative gap, not a medical-necessity denial.",
  ];

  if (referral) {
    lines.push(
      "",
      `Attachment: referral from ${referral.author} dated ${prettyDate(referral.writtenOn)}.`,
      referral.attachedToClaim
        ? "The referral is already marked as attached."
        : "The referral is in the chart and was not attached to the original claim. This draft assumes it is attached now.",
      "Sending the claim back without that attachment repeats the gap that caused the denial.",
    );
  }

  if (claim.appealDeadline) {
    lines.push("", `Sample appeal window closes ${prettyDate(claim.appealDeadline)}.`);
  }

  return {
    kind: "appeal",
    title: "Reconsideration draft",
    filename: `${member.id}-reconsideration.txt`,
    body: lines.join("\n"),
  };
}

export function priorAuthArtifact(
  member: Member,
  plan: Plan,
  episode: Episode | undefined,
  factors: Factor[],
): Artifact {
  const region = episode?.region === "knee" ? "knee" : episode?.region === "spine" ? "lumbar spine" : "unspecified";
  const cpt = episode?.region === "knee" ? "73721" : episode?.region === "spine" ? "72148" : "Pending";
  const cptLabel =
    episode?.region === "knee"
      ? "MRI lower extremity joint without contrast"
      : episode?.region === "spine"
        ? "MRI lumbar spine without contrast"
        : "CPT depends on the body part";
  const gaps = factors.filter((factor) => factor.points < 0);
  const lines = [
    ...header(member, plan),
    "Prior authorization summary",
    "",
    `Service: MRI, ${region}`,
    `CPT: ${cpt} (${cptLabel})`,
    episode ? `Diagnosis: ${episode.label} (${episode.dxCode})` : "Diagnosis: none matched in the sample chart",
    episode?.facility ? `Requested site: ${episode.facility} (${episode.facilityInn ? "in network" : "out of network"})` : "Requested site: not selected",
    `Policy: ${plan.services.mri.policyId ?? "sample imaging policy"}`,
    episode
      ? `Conservative care on file: ${episode.ptVisits} visits across ${episode.ptWeeks} weeks. Policy expects ${plan.imagingWeeks} weeks when no red flags are present.`
      : "Conservative care: no matching episode.",
    `Red flags: ${episode?.redFlags ? "documented" : "none documented"}`,
    `Order on file: ${episode?.orderOnFile ? "yes" : "no"}`,
    `Specialist note: ${episode?.specialistNote ? "yes" : "no"}`,
    "",
    "Open items",
  ];

  if (gaps.length === 0) {
    lines.push("None of the sample policy checks are open. This summary still has to be reviewed by the plan.");
  } else {
    for (const gap of gaps) lines.push(`- ${gap.label}. ${gap.detail}`);
    lines.push("", "Do not represent an open requirement as already met.");
  }

  lines.push("", `Member cost if approved, from the sample fee schedule: see the coverage answer. Allowed amount used there is ${money(plan.services.mri.allowedAmount ?? 0)}.`);

  return {
    kind: "prior-auth",
    title: "Prior authorization draft",
    filename: `${member.id}-prior-auth.txt`,
    body: lines.join("\n"),
  };
}

export function pharmacyExceptionArtifact(member: Member, plan: Plan, drug: Drug, factors: Factor[]): Artifact {
  const coverage = drug.byLob[plan.lob];
  const alternative = coverage.alternatives?.[0];
  const gaps = factors.filter((factor) => factor.points < 0);
  const lines = [
    ...header(member, plan),
    coverage.status === "non_formulary" ? "Pharmacy exception request" : "Pharmacy prior authorization summary",
    "",
    `Drug: ${drug.name} (${drug.generic})`,
    coverage.tier ? `Formulary status: ${coverage.status}, ${coverage.tier}` : `Formulary status: ${coverage.status}`,
    alternative ? `Preferred alternative named in the sample file: ${alternative.note}` : "Preferred alternative: none listed",
    member.adverseEffects.length ? `Adverse effect in the chart: ${member.adverseEffects.join("; ")}` : "Adverse effect in the chart: none",
    `Prescriber attestation: ${member.prescriberAttestation ? "on file" : "not on file"}`,
    "",
    "Open items",
  ];

  if (gaps.length === 0) {
    lines.push("No sample gap is open. The plan still has to review the request.");
  } else {
    for (const gap of gaps) lines.push(`- ${gap.label}. ${gap.detail}`);
  }

  if (!member.prescriberAttestation && member.adverseEffects.length > 0) {
    lines.push("", "Ask the prescriber to attest to the adverse effect before this is submitted. A member-reported side effect does not finish the exception.");
  }

  return {
    kind: "pharmacy-exception",
    title: coverage.status === "non_formulary" ? "Pharmacy exception draft" : "Pharmacy prior auth draft",
    filename: `${member.id}-${drug.id}-pharmacy.txt`,
    body: lines.join("\n"),
  };
}

export function explanationArtifact(member: Member, plan: Plan, title: string, paragraphs: string[]): Artifact {
  return {
    kind: "explanation",
    title,
    filename: `${member.id}-explanation.txt`,
    body: [...header(member, plan), title, "", ...paragraphs].join("\n"),
  };
}
