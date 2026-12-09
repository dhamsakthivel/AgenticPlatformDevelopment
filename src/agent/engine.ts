import {
  appealArtifact,
  explanationArtifact,
  pharmacyExceptionArtifact,
  priorAuthArtifact,
} from "./artifacts";
import {
  AS_OF,
  daysUntil,
  fullName,
  hasImprovement,
  money,
  prettyDate,
  scoreOf,
} from "./format";
import { priceDrug, priceService } from "./price";
import type {
  AgentRun,
  AgentStep,
  Artifact,
  Citation,
  Claim,
  Determination,
  DeterminationStatus,
  Drug,
  DrugId,
  Episode,
  Factor,
  Member,
  NextAction,
  Plan,
  Region,
  ServiceId,
  Signal,
  ThemeId,
} from "./types";
import { SERVICE_LABELS, SERVICE_ORDER, drugs, planFor, policyById } from "../data/knowledge";

const GLP1 = new Set<DrugId>(["jardiance", "ozempic"]);

const DRUG_PATTERNS: { id: DrugId; pattern: RegExp }[] = [
  { id: "jardiance", pattern: /jardiance|empagliflozin/i },
  { id: "ozempic", pattern: /ozempic|semaglutide/i },
  { id: "metformin", pattern: /metformin/i },
  { id: "lisinopril", pattern: /lisinopril/i },
  { id: "atorvastatin", pattern: /atorvastatin|\blipitor\b/i },
  { id: "wixela", pattern: /wixela|fluticasone\/salmeterol|fluticasone-salmeterol/i },
  { id: "breo", pattern: /\bbreo\b|vilanterol|\bellipta\b/i },
];

const SERVICE_PATTERNS: { id: ServiceId; pattern: RegExp }[] = [
  { id: "mri", pattern: /\bmri\b|magnetic resonance/i },
  { id: "dme", pattern: /knee brace|\bbrace\b|\bdme\b|durable medical/i },
  { id: "pt", pattern: /physical therapy|\bpt\b/i },
  { id: "urgent-care", pattern: /urgent care/i },
  { id: "er", pattern: /emergency room|emergency department|\ber\b|emergency visit/i },
  { id: "labs", pattern: /\blabs?\b|blood work/i },
  { id: "pcp", pattern: /\bpcp\b|primary care/i },
  { id: "specialist", pattern: /specialist|orthoped/i },
];

interface Parsed {
  kind: "overview" | "unknown" | "oon" | "accumulators" | "pharmacy" | "drug" | "claim" | "service" | "auth";
  drugId?: DrugId;
  serviceId?: ServiceId;
  region?: Region;
  wantsDraft: boolean;
  wantsAlternative: boolean;
  dispute: boolean;
  days: 30 | 90;
}

interface DraftDetermination {
  status: DeterminationStatus;
  statusLabel: string;
  headline: string;
  narrative: string[];
  memberPays: string;
  planPays: string;
  youPayLabel?: string;
  planPayLabel?: string;
  scoreLabel?: string;
  improvedLabel?: string;
  factors: Factor[];
  citations: Citation[];
  actions: NextAction[];
  artifact: Artifact | null;
}

class Trace {
  steps: AgentStep[] = [];

  add(step: AgentStep) {
    this.steps.push(step);
  }
}

function parsed(partial: Partial<Parsed> & Pick<Parsed, "kind">): Parsed {
  return {
    wantsDraft: false,
    wantsAlternative: false,
    dispute: false,
    days: 30,
    ...partial,
  };
}

function matchRegion(query: string): Region | undefined {
  if (/knee/i.test(query)) return "knee";
  if (/lumbar|spine|\bback\b/i.test(query)) return "spine";
  return undefined;
}

function draftRequested(query: string): boolean {
  return /\bdraft\b|\bwrite\b|\bletter\b|\bpacket\b|\bappeal\b|exception request|reconsideration/i.test(query);
}

function hasDiabetes(member: Member): boolean {
  return member.conditionIds.includes("t2dm");
}

function otherGlp1(member: Member, drugId: DrugId) {
  if (!GLP1.has(drugId)) return undefined;
  return member.medications.find((medication) => GLP1.has(medication.drugId) && medication.drugId !== drugId);
}

function selectEpisode(member: Member, region?: Region): Episode | undefined {
  if (region === "respiratory") return undefined;
  if (region) return member.episodes.find((episode) => episode.region === region);
  return (
    member.episodes.find((episode) => episode.active && episode.region !== "respiratory") ??
    member.episodes.find((episode) => episode.region !== "respiratory")
  );
}

function pickDenial(member: Member, serviceId?: ServiceId): Claim | undefined {
  const denied = member.claims.filter((claim) => claim.status === "denied" || claim.status === "rejected");
  if (serviceId) return denied.find((claim) => claim.serviceId === serviceId);
  return denied.find((claim) => claim.kind === "medical") ?? denied[0];
}

function medicalPaid(member: Member): number {
  return member.claims
    .filter((claim) => claim.kind === "medical" && claim.status === "paid")
    .reduce((sum, claim) => sum + claim.memberPaid, 0);
}

function takeActions(query: string, actions: NextAction[]): NextAction[] {
  const current = query.trim().toLowerCase();
  return actions.filter((action) => action.prompt.toLowerCase() !== current).slice(0, 3);
}

function addCitation(list: Citation[], citation: Citation) {
  if (list.some((item) => item.id === citation.id)) return;
  list.push(citation);
}

function citePolicy(list: Citation[], id: string) {
  const policy = policyById(id);
  addCitation(list, { id: policy.id, source: policy.source, excerpt: policy.excerpt });
}

function planCitation(plan: Plan): Citation {
  return {
    id: plan.id,
    source: `${plan.name} sample highlights`,
    excerpt: plan.highlights.map((item) => `${item.label}: ${item.value}`).join(". ") + ".",
  };
}

function seal(input: DraftDetermination): Determination {
  const score = scoreOf(input.factors);
  const improvedScore = hasImprovement(input.factors) ? scoreOf(input.factors, true) : null;
  const themes: ThemeId[] = ["01", "02", "03"];
  if (score != null) themes.push("04");
  if (input.artifact) themes.push("05");
  return {
    status: input.status,
    statusLabel: input.statusLabel,
    headline: input.headline,
    narrative: input.narrative,
    memberPays: input.memberPays,
    planPays: input.planPays,
    youPayLabel: input.youPayLabel ?? "You pay",
    planPayLabel: input.planPayLabel ?? "Plan pays",
    score,
    improvedScore,
    scoreLabel: input.scoreLabel ?? "with the chart as it stands",
    improvedLabel: input.improvedLabel ?? "if the open gaps are closed",
    factors: input.factors,
    citations: input.citations,
    actions: input.actions,
    artifact: input.artifact,
    themes,
  };
}

function scoreSentence(factors: Factor[], scoreLabel: string, improvedLabel: string): string | null {
  const score = scoreOf(factors);
  if (score == null) return null;
  const improved = hasImprovement(factors) ? scoreOf(factors, true) : null;
  if (improved == null) return `The sample model scores this ${score} out of 100 ${scoreLabel}.`;
  return `The sample model scores this ${score} out of 100 ${scoreLabel}. It scores ${improved} out of 100 ${improvedLabel}.`;
}

function begin(trace: Trace, member: Member, plan: Plan, intent: string, agents: string[]) {
  trace.add({
    agent: "Supervisor",
    tool: "route_case",
    title: `Routed to ${agents.join(", ")}`,
    detail: intent,
    chips: agents,
  });
  trace.add({
    agent: "Enrollment",
    tool: "load_member",
    title: `${fullName(member)} · ${plan.name}`,
    detail: `${plan.lob}. Member ID ${member.memberNumber}. PCP ${member.pcp}. Scenario date ${prettyDate(AS_OF)}.`,
    chips: member.conditions,
  });
}

function addAccumulators(trace: Trace, member: Member) {
  const detail = member.accumulators
    .map((item) => (item.limit <= 0 ? `${item.label}: none` : `${item.label}: ${money(item.met)} of ${money(item.limit)}`))
    .join(". ");
  trace.add({
    agent: "Benefits",
    tool: "load_accumulators",
    title: "Read year-to-date accumulators",
    detail: `${detail}.`,
  });
}

function promptActions(member: Member, query: string): NextAction[] {
  return takeActions(
    query,
    member.prompts.map((prompt) => ({ label: prompt.label, prompt: prompt.text })),
  );
}

export function memberSignals(member: Member): Signal[] {
  const plan = planFor(member);
  const signals: Signal[] = [];

  for (const claim of member.claims) {
    if (claim.status !== "denied" || !claim.appealDeadline) continue;
    const left = daysUntil(claim.appealDeadline);
    signals.push({
      tone: left <= 30 ? "urgent" : "watch",
      title: `${claim.service} denied`,
      detail: left >= 0 ? `${left} days left to appeal` : "Appeal window has closed",
    });
  }

  for (const episode of member.episodes) {
    if (!episode.active || episode.region === "respiratory") continue;
    if (episode.ptWeeks < plan.imagingWeeks) {
      signals.push({
        tone: "watch",
        title: `${episode.label} MRI`,
        detail: `${episode.ptWeeks} of ${plan.imagingWeeks} therapy weeks · prior auth not submitted`,
      });
    }
  }

  for (const drugId of member.requests) {
    const drug = drugs[drugId];
    const coverage = drug.byLob[plan.lob];
    const days = coverage.stepClass ? (member.stepTherapyDays[coverage.stepClass] ?? 0) : 0;
    const step = coverage.stepDays ? `${days} of ${coverage.stepDays} step-therapy days` : "Review path";
    signals.push({
      tone: "watch",
      title: drug.name,
      detail: coverage.status === "non_formulary" ? `Non-formulary · ${step}` : step,
    });
  }

  return signals;
}

function imagingFactors(plan: Plan, episode: Episode | undefined): Factor[] {
  const benefit = plan.services.mri;
  const factors: Factor[] = [
    {
      id: "benefit",
      label: "MRI is a covered benefit when authorized",
      detail: benefit.costSummary,
      points: 34,
    },
  ];

  if (!episode) {
    factors.push({
      id: "episode",
      label: "No matching clinical episode in the sample chart",
      detail: "Prior authorization needs notes for the body part being imaged.",
      points: -18,
      resolvedPoints: 8,
      resolvedLabel: "Matching notes added",
    });
    return factors;
  }

  factors.push({
    id: "episode",
    label: `${episode.label} is documented`,
    detail: `${episode.dxCode}. ${episode.ptVisits} therapy visits across ${episode.ptWeeks} weeks.`,
    points: 10,
  });

  const need = plan.imagingWeeks;
  if (episode.ptWeeks >= need) {
    factors.push({
      id: "therapy",
      label: `${need} weeks of conservative care are documented`,
      detail: `${episode.ptWeeks} weeks on file.`,
      points: 12,
    });
  } else {
    factors.push({
      id: "therapy",
      label: `${episode.ptWeeks} of ${need} conservative-care weeks`,
      detail: `${benefit.policyId ?? "The imaging policy"} expects ${need} weeks, or a documented reason to image sooner.`,
      points: episode.ptWeeks === 0 ? -16 : -12,
      resolvedPoints: 12,
      resolvedLabel: `${need} weeks documented`,
    });
  }

  factors.push(
    episode.redFlags
      ? {
          id: "redflags",
          label: "Red flags are documented",
          detail: "The sample policy can allow imaging sooner when red flags are present.",
          points: 12,
        }
      : {
          id: "redflags",
          label: "No red flags, so the conservative-care pathway applies",
          detail: "Nothing in the sample chart triggers an urgent-imaging exception.",
          points: 8,
        },
  );

  if (episode.orderOnFile) {
    factors.push({
      id: "order",
      label: "Imaging order is on file",
      detail: episode.facility ? `Requested at ${episode.facility}.` : "The order is in the chart.",
      points: 8,
    });
  } else {
    factors.push({
      id: "order",
      label: "No imaging order on file",
      detail: "The treating provider still needs to order the MRI.",
      points: -12,
      resolvedPoints: 8,
      resolvedLabel: "Order on file",
    });
  }

  if (episode.facility && episode.facilityInn) {
    factors.push({
      id: "network",
      label: "In-network facility selected",
      detail: episode.facility,
      points: 8,
    });
  } else if (episode.facility) {
    factors.push({
      id: "network",
      label: "Selected facility is out of network",
      detail: episode.facility,
      points: -18,
      resolvedPoints: 8,
      resolvedLabel: "In-network facility selected",
    });
  } else {
    factors.push({
      id: "facility",
      label: "No facility selected",
      detail: "Choose an in-network center before the authorization is submitted.",
      points: -4,
      resolvedPoints: 6,
      resolvedLabel: "In-network facility selected",
    });
  }

  if (!episode.specialistNote && plan.lob === "Commercial") {
    factors.push({
      id: "specialist",
      label: "No specialist note on file",
      detail: "A specialist note that documents a functional limit can support the request while therapy is short of the policy.",
      points: -8,
      resolvedPoints: 10,
      resolvedLabel: "Specialist note added",
    });
  }

  return factors;
}

function appealFactors(member: Member, claim: Claim): Factor[] {
  const referral = member.referrals.find((item) => item.serviceId === claim.serviceId && !item.attachedToClaim);
  const factors: Factor[] = [
    {
      id: "admin",
      label: "Denial is administrative",
      detail: claim.reason ?? "The sample reason is administrative.",
      points: 28,
    },
    {
      id: "benefit",
      label: `${claim.service} is a covered benefit`,
      detail: "The sample plan covers the service when the paperwork is complete.",
      points: 16,
    },
  ];

  if (claim.appealDeadline) {
    const left = daysUntil(claim.appealDeadline);
    factors.push({
      id: "window",
      label: left >= 0 ? "Appeal window is open" : "Appeal window has closed",
      detail: left >= 0 ? `${left} days left, through ${prettyDate(claim.appealDeadline)}.` : prettyDate(claim.appealDeadline),
      points: left >= 0 ? 10 : -20,
    });
  }

  if (referral) {
    factors.push({
      id: "referral",
      label: "Referral was not on the claim",
      detail: `Written ${prettyDate(referral.writtenOn)} by ${referral.author}.`,
      points: -14,
      resolvedPoints: 26,
      resolvedLabel: `${prettyDate(referral.writtenOn)} referral attached`,
    });
  }

  return factors;
}

function drugFactors(member: Member, plan: Plan, drug: Drug): Factor[] {
  const coverage = drug.byLob[plan.lob];
  const diabetes = hasDiabetes(member);

  if (coverage.status === "not_covered" || (coverage.requiresDiabetes && !diabetes)) {
    return [
      {
        id: "path",
        label: coverage.exclusion ? "A narrow exception is the only path" : "Prior authorization needs type 2 diabetes",
        detail: coverage.exclusion ?? coverage.policyExcerpt,
        points: coverage.status === "not_covered" ? 18 : 22,
      },
      {
        id: "nodx",
        label: "No type 2 diabetes diagnosis on file",
        detail: "The higher score applies only when that diagnosis is already true and documented.",
        points: coverage.status === "not_covered" ? -6 : -10,
        resolvedPoints: 16,
        resolvedLabel: "Documented type 2 diabetes",
      },
    ];
  }

  const duplicate = otherGlp1(member, drug.id);
  if (duplicate) {
    const other = drugs[duplicate.drugId];
    return [
      {
        id: "dx",
        label: "Type 2 diabetes is documented",
        detail: "The diagnosis is already on the sample chart.",
        points: 24,
      },
      {
        id: "pa",
        label: "A prior-auth path exists",
        detail: coverage.policyExcerpt,
        points: 8,
      },
      {
        id: "dup",
        label: `${other.name} is already active`,
        detail: "The sample policy pays for one GLP-1 at a time unless the first drug failed or was not tolerated.",
        points: -16,
        resolvedPoints: 12,
        resolvedLabel: `Intolerance to ${other.name} is documented`,
      },
    ];
  }

  if (coverage.requiresDiabetes && diabetes) {
    const factors: Factor[] = [
      {
        id: "dx",
        label: "Type 2 diabetes is documented",
        detail: "The diagnosis is on the sample chart.",
        points: 30,
      },
    ];
    if (member.medications.some((medication) => medication.drugId === "metformin")) {
      factors.push({
        id: "step",
        label: "Metformin is already on the medication list",
        detail: "Step therapy through metformin is already satisfied for this sample.",
        points: 16,
      });
    }
    factors.push({
      id: "pa",
      label: `${drug.name} is on the formulary with prior authorization`,
      detail: coverage.tier ? `${coverage.tier}. ${coverage.policyExcerpt}` : coverage.policyExcerpt,
      points: 10,
    });
    if (!member.a1cOnFile && (drug.id === "jardiance" || drug.id === "ozempic")) {
      factors.push({
        id: "a1c",
        label: "No recent A1C in the sample chart",
        detail: "Prior-auth checklists for this drug usually ask for one.",
        points: -8,
        resolvedPoints: 10,
        resolvedLabel: "Recent A1C attached",
      });
    }
    return factors;
  }

  if (coverage.status === "non_formulary" || coverage.stepDays) {
    const tried = coverage.stepClass ? (member.stepTherapyDays[coverage.stepClass] ?? 0) : 0;
    const need = coverage.stepDays ?? 0;
    const factors: Factor[] = [
      {
        id: "path",
        label: `${coverage.policyId} can review ${drug.name}`,
        detail: coverage.policyExcerpt,
        points: 32,
      },
    ];
    if (member.conditionIds.includes("asthma") && (drug.id === "breo" || drug.id === "wixela")) {
      factors.push({
        id: "dx",
        label: "Asthma is documented",
        detail: "J45.909 is on the sample chart.",
        points: 12,
      });
    }
    if (tried > 0) {
      factors.push({
        id: "tried",
        label: "A preferred inhaler was started",
        detail: `${tried} days are recorded in the sample chart.`,
        points: 10,
      });
    }
    if (coverage.status === "non_formulary") {
      factors.push({
        id: "nf",
        label: `${drug.name} is non-formulary`,
        detail: "The plan pays nothing until an exception is approved.",
        points: -12,
      });
    }
    if (need > 0 && tried < need) {
      factors.push({
        id: "step",
        label: `Step therapy is ${tried} of ${need} days`,
        detail: "The sample policy wants a 30-day trial of the preferred drug, or a prescriber attestation that it was not tolerated.",
        points: -10,
        resolvedPoints: 8,
        resolvedLabel: "Step therapy completed or waived",
      });
    } else if (need > 0) {
      factors.push({
        id: "step",
        label: "Step therapy days are complete",
        detail: `${tried} days on file.`,
        points: 8,
      });
    }
    if (member.adverseEffects.length > 0 && !member.prescriberAttestation) {
      factors.push({
        id: "attest",
        label: "Prescriber has not attested to the adverse effect",
        detail: member.adverseEffects.join("; "),
        points: -6,
        resolvedPoints: 14,
        resolvedLabel: "Prescriber attests to the adverse effect",
      });
    }
    return factors;
  }

  return [];
}

function imagingStory(member: Member, plan: Plan, episode: Episode | undefined, region?: Region): string {
  const need = plan.imagingWeeks;
  if (!episode) {
    const target = region === "knee" ? "knee" : region === "spine" ? "lumbar spine" : "matching";
    return `There is no ${target} episode in ${member.firstName}'s sample chart, so prior authorization would not have notes for the body part being imaged.`;
  }
  const facility = episode.facility
    ? `${episode.facility} is ${episode.facilityInn ? "in network" : "out of network"}.`
    : "No imaging center is selected yet.";
  const order = episode.orderOnFile ? "An imaging order is on file." : "An imaging order is not on file yet.";
  const flags = episode.redFlags ? "Red flags are documented." : "No red flags are documented.";
  return `${episode.label} (${episode.dxCode}) is the matching episode: ${episode.ptVisits} therapy visits across ${episode.ptWeeks} weeks. Policy ${plan.services.mri.policyId} expects ${need} weeks of conservative care when there are no red flags. ${flags} ${order} ${facility}`;
}

function accumulatorTiles(member: Member, query: string) {
  const deductible = member.accumulators.find((item) => item.kind === "deductible");
  const oop = member.accumulators.find((item) => item.kind === "oop");
  const aboutOop = /out-of-pocket|out of pocket|\boop\b|maximum/i.test(query);

  if (oop && oop.limit <= 0) {
    return { memberPays: "$0", planPays: "None", youPayLabel: "Member cost share", planPayLabel: "Deductible" };
  }
  if ((aboutOop || !deductible || deductible.limit <= 0) && oop && oop.limit > 0) {
    return {
      memberPays: money(oop.limit - oop.met),
      planPays: money(oop.met),
      youPayLabel: "Out-of-pocket room",
      planPayLabel: "Out-of-pocket met",
    };
  }
  if (deductible && deductible.limit > 0) {
    return {
      memberPays: money(deductible.limit - deductible.met),
      planPays: money(deductible.met),
      youPayLabel: "Deductible left",
      planPayLabel: "Deductible met",
    };
  }
  return { memberPays: "—", planPays: "—", youPayLabel: "You pay", planPayLabel: "Plan pays" };
}

function accumulatorParagraphs(member: Member, plan: Plan): string[] {
  const deductible = member.accumulators.find((item) => item.kind === "deductible");
  const pharmacy = member.accumulators.find((item) => item.kind === "pharmacy-deductible");
  const oop = member.accumulators.find((item) => item.kind === "oop");
  const paragraphs: string[] = [];

  if (plan.lob === "Medicaid") {
    paragraphs.push(
      `${member.firstName} has no deductible and no member cost share on covered services in this sample Medicaid plan.`,
    );
    paragraphs.push("A non-formulary drug is different. The plan pays nothing until an exception is approved.");
    return paragraphs;
  }

  if (deductible && deductible.limit > 0) {
    paragraphs.push(
      `The medical deductible is ${money(deductible.limit)}. ${money(deductible.met)} is met, so ${money(deductible.limit - deductible.met)} is left.`,
    );
  } else {
    paragraphs.push("This sample plan has no medical deductible.");
  }

  if (pharmacy && pharmacy.limit > 0) {
    paragraphs.push(
      `The pharmacy deductible is ${money(pharmacy.limit)}. ${money(pharmacy.met)} is met, so ${money(pharmacy.limit - pharmacy.met)} is left. It applies to tiers 3 through 5.`,
    );
  }

  if (oop && oop.limit > 0) {
    paragraphs.push(
      `The in-network out-of-pocket maximum is ${money(oop.limit)}. ${money(oop.met)} is met, so ${money(oop.limit - oop.met)} of room remains.`,
    );
  }

  const paid = medicalPaid(member);
  if (oop && oop.limit > 0 && paid === oop.met) {
    paragraphs.push(`Paid medical claims add up to ${money(paid)}, which matches the out-of-pocket accumulator.`);
  }

  return paragraphs;
}

function answerOverview(member: Member, plan: Plan, query: Parsed, trace: Trace, text: string): Determination {
  begin(trace, member, plan, "The question asks for a plan snapshot.", ["Benefits"]);
  addAccumulators(trace, member);
  const signals = memberSignals(member);
  const signalText = signals.length
    ? signals.map((signal) => `${signal.title}: ${signal.detail}.`).join(" ")
    : "Nothing in the sample chart is waiting on an appeal or an authorization.";
  const tiles = accumulatorTiles(member, text);
  return seal({
    status: "information",
    statusLabel: "Plan snapshot",
    headline: `${plan.name} for ${fullName(member)}`,
    narrative: [
      `${member.firstName} is on ${plan.name}, a sample ${plan.lob} plan. PCP is ${member.pcp} at ${member.clinic}.`,
      signalText,
      "Ask about a benefit, a drug, a claim, or a prior authorization.",
    ],
    ...tiles,
    factors: [],
    citations: [planCitation(plan)],
    actions: promptActions(member, text),
    artifact: query.wantsDraft ? explanationArtifact(member, plan, "Plan snapshot", [signalText]) : null,
  });
}

function answerUnknown(member: Member, plan: Plan, trace: Trace, text: string): Determination {
  begin(trace, member, plan, "The benefit named in the question is outside the sample library.", ["Benefits"]);
  trace.add({
    agent: "Benefits",
    tool: "lookup_benefit",
    title: "No sample policy matched",
    detail: "Compass will not invent a copay when the service is missing from the sample file.",
  });
  return seal({
    status: "information",
    statusLabel: "Outside the sample file",
    headline: "That benefit is outside this sample library",
    narrative: [
      `Compass can price primary care, specialist visits, physical therapy, MRI, emergency care, urgent care, labs, a knee brace, and the drugs on ${member.firstName}'s sample chart.`,
      "It will not guess a copay for a benefit that is not in the sample file.",
    ],
    memberPays: "—",
    planPays: "—",
    factors: [],
    citations: [],
    actions: promptActions(member, text),
    artifact: null,
  });
}

function answerOon(member: Member, plan: Plan, trace: Trace, text: string): Determination {
  begin(trace, member, plan, "The question is about out-of-network care.", ["Benefits"]);
  const citations: Citation[] = [];
  citePolicy(citations, "EMT-ER-01");
  return seal({
    status: "information",
    statusLabel: "In-network pricing only",
    headline: "This demo prices in-network benefits",
    narrative: [plan.oonNote, policyById("EMT-ER-01").excerpt],
    memberPays: "—",
    planPays: "—",
    factors: [],
    citations,
    actions: promptActions(member, text),
    artifact: null,
  });
}

function answerAccumulators(member: Member, plan: Plan, query: Parsed, trace: Trace, text: string): Determination {
  begin(trace, member, plan, "The question is about what has been spent this year.", ["Benefits"]);
  addAccumulators(trace, member);
  const narrative = [
    ...accumulatorParagraphs(member, plan),
    "Name a service or a drug and Compass will price that visit or fill.",
  ];
  return seal({
    status: "information",
    statusLabel: "Accumulators",
    headline: "Here is what the sample chart has used this year",
    narrative,
    ...accumulatorTiles(member, text),
    factors: [],
    citations: [planCitation(plan)],
    actions: promptActions(member, text),
    artifact: query.wantsDraft ? explanationArtifact(member, plan, "Accumulator explanation", narrative) : null,
  });
}

function answerAuth(member: Member, plan: Plan, trace: Trace, text: string): Determination {
  begin(trace, member, plan, "The question is about prior authorization and referrals.", ["Utilization management", "Benefits"]);
  const needsPa = SERVICE_ORDER.filter((id) => plan.services[id].pa).map((id) => SERVICE_LABELS[id]);
  const needsReferral = SERVICE_ORDER.filter((id) => plan.services[id].referral).map((id) => SERVICE_LABELS[id]);
  const denial = pickDenial(member);
  const narrative = [
    needsPa.length
      ? `On this sample plan, prior authorization applies to ${needsPa.join(", ")}.`
      : "None of the sample services require prior authorization.",
    needsReferral.length
      ? `A PCP referral has to be on the claim for ${needsReferral.join(", ")}.`
      : "None of the sample services require a referral.",
  ];
  if (denial?.appealDeadline) {
    narrative.push(
      `${denial.service} denied on ${prettyDate(denial.date)} (${denial.code}). ${daysUntil(denial.appealDeadline)} days remain in the appeal window, through ${prettyDate(denial.appealDeadline)}.`,
    );
  }
  trace.add({
    agent: "Utilization management",
    tool: "evaluate_prior_auth",
    title: "Listed authorization and referral rules",
    detail: narrative[0],
    chips: [...needsPa.map((item) => `PA: ${item}`), ...needsReferral.map((item) => `Referral: ${item}`)],
  });
  return seal({
    status: "information",
    statusLabel: "Rules on this plan",
    headline: "Authorization depends on the service",
    narrative,
    memberPays: "—",
    planPays: "—",
    factors: [],
    citations: [planCitation(plan)],
    actions: promptActions(member, text),
    artifact: null,
  });
}

function answerClaim(member: Member, plan: Plan, query: Parsed, trace: Trace, text: string): Determination {
  const denial = pickDenial(member, query.serviceId);
  if (denial?.drugId) return answerDrug(member, plan, denial.drugId, query, trace, text);

  begin(trace, member, plan, "The question is about a claim.", ["Claims", "Benefits"]);

  if (!denial) {
    const paid = member.claims.filter(
      (claim) => claim.status === "paid" && (!query.serviceId || claim.serviceId === query.serviceId),
    );
    const label = query.serviceId ? SERVICE_LABELS[query.serviceId] : "that";
    const narrative = [
      `There is no denied ${label} claim in the sample chart.`,
      ...paid.map(
        (claim) =>
          `The ${prettyDate(claim.date)} ${claim.service} claim was paid. You paid ${money(claim.memberPaid)} and the plan paid ${money(claim.planPaid)}. ${claim.reason ?? ""}`.trim(),
      ),
    ];
    if (paid.length === 0) narrative.push("There is also no paid claim for that service in the sample chart.");
    trace.add({
      agent: "Claims",
      tool: "review_claims",
      title: "Reviewed claim status",
      detail: narrative[0],
    });
    const latest = paid[paid.length - 1];
    return seal({
      status: "information",
      statusLabel: "No denial on file",
      headline: `No denied ${label} claim is in the chart`,
      narrative,
      memberPays: latest ? money(latest.memberPaid) : "—",
      planPays: latest ? money(latest.planPaid) : "—",
      youPayLabel: latest ? "Member paid on that claim" : "You pay",
      planPayLabel: latest ? "Plan paid" : "Plan pays",
      factors: [],
      citations: [planCitation(plan)],
      actions: promptActions(member, text),
      artifact: null,
    });
  }

  const factors = appealFactors(member, denial);
  const referral = member.referrals.find((item) => item.serviceId === denial.serviceId);
  const benefit = denial.serviceId ? plan.services[denial.serviceId] : undefined;
  const future = benefit ? priceService(member, benefit, denial.serviceId === "pt" ? "allowed amount per visit" : "allowed amount") : null;
  const scoreLabel = "if the claim is sent back unchanged";
  const improvedLabel = referral
    ? `if the ${prettyDate(referral.writtenOn)} referral is attached`
    : "if the missing document is attached";

  trace.add({
    agent: "Claims",
    tool: "review_claims",
    title: `${denial.service} denied on ${prettyDate(denial.date)}`,
    detail: `${denial.code ?? "Denial"} · ${denial.reason ?? "See the claim."}`,
    chips: denial.code ? [denial.code] : undefined,
  });
  if (denial.appealDeadline) citeReady(trace, denial);
  trace.add({
    agent: "Predictive model",
    tool: "score_outcome",
    title: "Scored a reconsideration",
    detail: scoreSentence(factors, scoreLabel, improvedLabel) ?? "No score.",
  });

  const narrative = [
    `On ${prettyDate(denial.date)}, ${denial.provider}'s ${denial.service.toLowerCase()} claim denied. ${denial.code ?? "The denial code is in the chart."} ${denial.reason ?? ""}`.trim(),
  ];
  if (referral && !referral.attachedToClaim) {
    narrative.push(
      `${referral.author} wrote a referral on ${prettyDate(referral.writtenOn)}. It is in the chart and was not attached to the claim.`,
    );
  }
  if (denial.appealDeadline) {
    narrative.push(
      `${daysUntil(denial.appealDeadline)} days remain in the appeal window, which closes ${prettyDate(denial.appealDeadline)}. ${policyById("APPEAL-MA-60").excerpt}`,
    );
  }
  const sentence = scoreSentence(factors, scoreLabel, improvedLabel);
  if (sentence) narrative.push(sentence);
  if (benefit) {
    narrative.push(`A later visit, once the paperwork is on the claim: ${benefit.costSummary}`);
  }

  const citations: Citation[] = [];
  if (plan.lob === "Medicare Advantage") citePolicy(citations, "APPEAL-MA-60");
  if (benefit?.policyId) citePolicy(citations, benefit.policyId);
  addCitation(citations, planCitation(plan));

  let artifact: Artifact | null = null;
  if (query.wantsDraft) {
    artifact = appealArtifact(member, plan, denial);
    narrative.push("The reconsideration draft is in the panel. It assumes the missing referral is attached, and it says not to send the claim back without that attachment.");
    trace.add({
      agent: "Scribe",
      tool: "draft_artifact",
      title: "Drafted the reconsideration",
      detail: "The letter cites the denial code, the appeal window, and the referral that never reached the claim.",
    });
  }

  return seal({
    status: "conditional",
    statusLabel: "Denied, appeal is open",
    headline: `${denial.service} denied for a missing attachment`,
    narrative,
    memberPays: future?.member == null ? "$0" : money(future.member),
    planPays: "$0",
    youPayLabel: "Future visit once paperwork is fixed",
    planPayLabel: "Paid on the denied claim",
    scoreLabel,
    improvedLabel,
    factors,
    citations,
    actions: takeActions(text, [
      { label: "Draft the appeal", prompt: "Draft an appeal for the denied physical therapy" },
      { label: "Future therapy visit", prompt: "What will a future physical therapy visit cost?" },
      { label: "Knee MRI", prompt: "Is a knee MRI covered?" },
    ]),
    artifact,
  });
}

function citeReady(trace: Trace, claim: Claim) {
  if (!claim.appealDeadline) return;
  trace.add({
    agent: "Claims",
    tool: "check_appeal_window",
    title: "Checked the appeal window",
    detail: `${daysUntil(claim.appealDeadline)} days left, through ${prettyDate(claim.appealDeadline)}.`,
  });
}

function answerMri(member: Member, plan: Plan, query: Parsed, trace: Trace, text: string): Determination {
  const episode = selectEpisode(member, query.region);
  const factors = imagingFactors(plan, episode);
  const benefit = plan.services.mri;
  const price = priceService(member, benefit);
  const scoreLabel = "if submitted with today's chart";
  const improvedLabel = "if the open gaps are closed";
  const where = query.region === "knee" ? " of the knee" : query.region === "spine" ? " of the lumbar spine" : "";

  begin(trace, member, plan, `The question is about MRI coverage${where}.`, ["Benefits", "Utilization management", "Predictive model"]);
  addAccumulators(trace, member);
  trace.add({
    agent: "Benefits",
    tool: "lookup_benefit",
    title: `Priced MRI on ${plan.name}`,
    detail: benefit.costSummary,
  });
  trace.add({
    agent: "Utilization management",
    tool: "evaluate_prior_auth",
    title: `Checked ${benefit.policyId ?? "the imaging policy"}`,
    detail: imagingStory(member, plan, episode, query.region),
    chips: factors.filter((factor) => factor.id !== "benefit").map((factor) => factor.label),
  });
  trace.add({
    agent: "Predictive model",
    tool: "score_outcome",
    title: "Scored an authorization submitted with today's chart",
    detail: scoreSentence(factors, scoreLabel, improvedLabel) ?? "No score.",
  });

  const narrative = [
    `${plan.name} covers an MRI${where} when prior authorization is approved. ${benefit.costSummary}`,
    imagingStory(member, plan, episode, query.region),
    ...price.lines,
  ];
  if (query.dispute) narrative.unshift("There is no denied MRI claim in the sample chart.");
  const sentence = scoreSentence(factors, scoreLabel, improvedLabel);
  if (sentence) narrative.push(sentence);
  narrative.push("That dollar amount applies after approval. If the request is denied, the plan pays nothing for the MRI on this sample.");

  const citations: Citation[] = [];
  if (benefit.policyId) citePolicy(citations, benefit.policyId);

  let artifact: Artifact | null = null;
  if (query.wantsDraft) {
    artifact = priorAuthArtifact(member, plan, episode, factors);
    narrative.push("The prior-authorization draft is in the panel. It lists open requirements instead of treating them as met.");
    trace.add({
      agent: "Scribe",
      tool: "draft_artifact",
      title: "Drafted the prior authorization summary",
      detail: "The draft names the CPT, the diagnosis on file, and every open policy gap.",
    });
  }

  return seal({
    status: "conditional",
    statusLabel: "Prior authorization required",
    headline: `MRI${where} needs prior authorization`,
    narrative,
    memberPays: price.member == null ? "—" : money(price.member),
    planPays: price.plan == null ? "—" : money(price.plan),
    youPayLabel: "You pay if approved",
    planPayLabel: "Plan pays if approved",
    scoreLabel,
    improvedLabel,
    factors,
    citations,
    actions: takeActions(text, [
      { label: "Draft the auth", prompt: "Draft the prior authorization" },
      { label: "Deductible", prompt: "How close am I to my deductible?" },
      { label: "Physical therapy", prompt: "Is physical therapy covered?" },
    ]),
    artifact,
  });
}

function answerService(member: Member, plan: Plan, query: Parsed, trace: Trace, text: string): Determination {
  if (query.serviceId === "mri") return answerMri(member, plan, query, trace, text);
  const serviceId = query.serviceId ?? "pcp";
  const benefit = plan.services[serviceId];
  const label = SERVICE_LABELS[serviceId];
  const agents = ["Benefits"];
  if (benefit.pa || benefit.referral) agents.push("Utilization management");
  begin(trace, member, plan, `The question is about ${label}.`, agents);
  addAccumulators(trace, member);

  const noun = serviceId === "pt" ? "allowed amount per visit" : "allowed amount";
  const price = priceService(member, benefit, noun);
  const citations: Citation[] = [planCitation(plan)];
  if (benefit.policyId) citePolicy(citations, benefit.policyId);

  const narrative: string[] = [];
  if (query.dispute) {
    narrative.push(`There is no denied ${label} claim in the sample chart.`);
    const other = member.claims.find((claim) => claim.status === "denied");
    if (other) narrative.push(`The open denial is ${other.service} on ${prettyDate(other.date)}.`);
  }

  if (!benefit.covered) {
    narrative.push(benefit.exclusion ?? `${label} is not covered on this sample plan.`);
  } else {
    narrative.push(`${plan.name} covers ${label}. ${benefit.costSummary}`);
    if (benefit.pa) narrative.push("Prior authorization has to be approved before the plan will pay.");
    if (benefit.referral) {
      const referral = member.referrals.find((item) => item.serviceId === serviceId);
      if (referral && !referral.attachedToClaim) {
        narrative.push(
          `A referral from ${referral.author} dated ${prettyDate(referral.writtenOn)} is in the chart and was not attached to the claim.`,
        );
      } else if (!referral) {
        narrative.push(`This benefit needs a referral from ${member.pcp} before the visit.`);
        const deniedPt = member.claims.find((claim) => claim.serviceId === "pt" && claim.status === "denied");
        if (deniedPt && serviceId !== "pt") {
          narrative.push(`Physical therapy denied on ${prettyDate(deniedPt.date)} when that referral was missing from the claim.`);
        }
      }
    }
    narrative.push(...price.lines);
    if (serviceId === "er" && benefit.policyId) narrative.push(policyById(benefit.policyId).excerpt);
  }

  const matchedDenial = member.claims.find(
    (claim) => claim.serviceId === serviceId && (claim.status === "denied" || claim.status === "rejected"),
  );
  if (matchedDenial && !query.dispute) {
    narrative.push(
      `There is also a denied claim from ${prettyDate(matchedDenial.date)}. ${matchedDenial.code ?? ""} ${matchedDenial.reason ?? ""}`.replace(/\s+/g, " ").trim(),
    );
  }

  const paid = member.claims.filter((claim) => claim.serviceId === serviceId && claim.status === "paid");
  if (!matchedDenial && paid.length > 0 && (query.dispute || serviceId === "pt" || serviceId === "pcp")) {
    const latest = paid[paid.length - 1];
    narrative.push(
      `The ${prettyDate(latest.date)} claim was paid. You paid ${money(latest.memberPaid)} and the plan paid ${money(latest.planPaid)}. ${latest.reason ?? ""}`.trim(),
    );
  }

  trace.add({
    agent: "Benefits",
    tool: "lookup_benefit",
    title: `Priced ${label}`,
    detail: benefit.costSummary,
  });

  const artifact = query.wantsDraft ? explanationArtifact(member, plan, `${label} explanation`, narrative) : null;
  const conditional = Boolean(benefit.pa || benefit.referral);
  const correcting = query.dispute && !matchedDenial;
  return seal({
    status: !benefit.covered ? "not_covered" : correcting ? "information" : conditional ? "conditional" : "covered",
    statusLabel: !benefit.covered
      ? "Not covered"
      : correcting
        ? "No denial on file"
        : benefit.pa
          ? "Prior authorization required"
          : benefit.referral
            ? "Referral required"
            : "Covered",
    headline: correcting
      ? `No denied ${label} claim is in the chart`
      : price.member == null
        ? benefit.costSummary
        : `${money(price.member)} for ${label}`,
    narrative,
    memberPays: price.member == null ? "—" : money(price.member),
    planPays: price.plan == null ? "—" : money(price.plan),
    factors: [],
    citations,
    actions: promptActions(member, text),
    artifact,
  });
}

function answerDrug(member: Member, plan: Plan, drugId: DrugId, query: Parsed, trace: Trace, text: string): Determination {
  const drug = drugs[drugId];
  const coverage = drug.byLob[plan.lob];
  const medication = member.medications.find((item) => item.drugId === drugId);
  const factors = drugFactors(member, plan, drug);
  const missingDiagnosis = factors.some((factor) => factor.id === "nodx");
  const duplicate = factors.some((factor) => factor.id === "dup");
  const price =
    coverage.status === "not_covered" || coverage.status === "non_formulary" || missingDiagnosis
      ? null
      : priceDrug(member, coverage, query.days);

  const agents = ["Pharmacy"];
  if (factors.length > 0) agents.push("Predictive model");
  if (query.wantsDraft) agents.push("Scribe");
  begin(trace, member, plan, `The question is about ${drug.name} (${drug.generic}).`, agents);
  trace.add({
    agent: "Pharmacy",
    tool: "lookup_formulary",
    title: `${drug.name} on the ${plan.lob} sample formulary`,
    detail: `${coverage.status}${coverage.tier ? `, ${coverage.tier}` : ""}. ${coverage.policyExcerpt}`,
    chips: coverage.alternatives?.map((item) => drugs[item.drugId].name),
  });
  if (factors.length > 0) {
    trace.add({
      agent: "Predictive model",
      tool: "score_outcome",
      title: "Scored the pharmacy request with today's chart",
      detail: scoreSentence(factors, "with today's chart", "if the open gaps are closed") ?? "No score.",
    });
  }

  const citations: Citation[] = [];
  citePolicy(citations, coverage.policyId);
  if (drug.id === "ozempic" || duplicate) citePolicy(citations, "PHARM-GLP1");

  const narrative: string[] = [];
  const dose = medication ? ` ${member.firstName} already takes ${drug.name} ${medication.dose}.` : "";
  let status: DeterminationStatus = "covered";
  let statusLabel = "Covered";
  let headline = `${drug.name} is covered`;
  let memberPays = "—";
  let planPays = "—";
  let youPayLabel = "You pay";
  let planPayLabel = "Plan pays";
  let scoreLabel = "with today's chart";
  let improvedLabel = "if the open gaps are closed";

  if (query.wantsAlternative && coverage.alternatives?.length) {
    const alternative = drugs[coverage.alternatives[0].drugId];
    const alternativePrice = priceDrug(member, alternative.byLob[plan.lob], 30);
    narrative.push(
      `${alternative.name} (${alternative.generic}) is the preferred option in the sample file. ${coverage.alternatives[0].note} The sample member cost is ${alternativePrice.member == null ? "unavailable" : money(alternativePrice.member)}.`,
    );
  }

  if (missingDiagnosis) {
    status = coverage.status === "not_covered" ? "not_covered" : "conditional";
    statusLabel = coverage.status === "not_covered" ? "Excluded" : "Diagnosis not on file";
    headline = coverage.exclusion
      ? `${drug.name} is excluded for weight management on this sample plan`
      : `${drug.name} needs a type 2 diabetes diagnosis, and none is in the chart`;
    narrative.push(coverage.exclusion ?? coverage.policyExcerpt);
    narrative.push(`${member.firstName} does not have type 2 diabetes in the sample chart.`);
    if (coverage.copay30 != null && coverage.status !== "not_covered") {
      narrative.push(
        `If a real diabetes diagnosis were already documented and prior authorization were approved, the sample copay would be ${money(coverage.copay30)}.`,
      );
    }
    narrative.push(
      "The higher score applies only when type 2 diabetes is already the diagnosis. It is not a reason to change a diagnosis so a drug will pay.",
    );
    improvedLabel = "only if documented type 2 diabetes already exists";
    const sentence = scoreSentence(factors, scoreLabel, improvedLabel);
    if (sentence) narrative.push(sentence);
  } else if (duplicate) {
    const other = otherGlp1(member, drug.id);
    const otherName = other ? drugs[other.drugId].name : "another GLP-1";
    status = "conditional";
    statusLabel = "Duplicate therapy";
    headline = `${member.firstName} is already on ${otherName}`;
    narrative.push(`${drug.name} and ${otherName} are both GLP-1 drugs. ${policyById("PHARM-GLP1").excerpt}`);
    narrative.push(`Stay with ${otherName} unless the prescriber documents failure or intolerance.`);
    improvedLabel = `if intolerance to ${otherName} is documented`;
    const sentence = scoreSentence(factors, scoreLabel, improvedLabel);
    if (sentence) narrative.push(sentence);
    youPayLabel = "Second GLP-1 not priced";
  } else if (coverage.status === "non_formulary") {
    status = "conditional";
    statusLabel = "Non-formulary";
    headline = `${drug.name} is non-formulary`;
    narrative.push(
      `${drug.name} (${drug.generic}) is non-formulary on ${plan.name}. The plan pays nothing until an exception is approved.`,
    );
    const trial = member.claims.find((claim) => claim.drugId === "wixela");
    if (trial) {
      narrative.push(
        `A ${trial.service} fill on ${prettyDate(trial.date)} was paid at ${money(trial.memberPaid)}. ${trial.reason ?? ""}`.trim(),
      );
    }
    if (member.adverseEffects.length > 0) {
      narrative.push(
        `The chart notes: ${member.adverseEffects.join("; ")}. Prescriber attestation is ${member.prescriberAttestation ? "on file" : "not on file"}.`,
      );
    }
    narrative.push(
      `If the exception is approved, the sample member cost is $0. The sample cash price without an exception is ${money(coverage.cashPrice ?? 0)}. That cash figure is not a pharmacy quote.`,
    );
    improvedLabel = "if the prescriber attests and the remaining step therapy is waived";
    const sentence = scoreSentence(factors, scoreLabel, improvedLabel);
    if (sentence) narrative.push(sentence);
    memberPays = "$0";
    planPays = money(coverage.cashPrice ?? 0);
    youPayLabel = "If the exception is approved";
    planPayLabel = "Sample cash price";
  } else if (coverage.status === "pa" || factors.length > 0) {
    status = "conditional";
    statusLabel = "Prior authorization";
    headline = `${drug.name} is covered after prior authorization`;
    narrative.push(`${drug.name} (${drug.generic}) is ${coverage.tier ?? "on the formulary"} and needs prior authorization.${dose}`);
    if (price) narrative.push(...price.lines);
    const sentence = scoreSentence(factors, scoreLabel, improvedLabel);
    if (sentence) narrative.push(sentence);
    if (price?.member != null && price.plan != null) {
      memberPays = money(price.member);
      planPays = money(price.plan);
      youPayLabel = query.days === 90 ? "You pay for 90 days" : "You pay for 30 days";
    }
  } else {
    narrative.push(`${drug.name} (${drug.generic}) is ${coverage.tier ?? "covered"} on ${plan.name}.${dose}`);
    if (price) narrative.push(...price.lines);
    if (price?.member != null && price.plan != null) {
      memberPays = money(price.member);
      planPays = money(price.plan);
    }
  }

  let artifact: Artifact | null = null;
  if (query.wantsDraft && (coverage.status !== "covered" || factors.length > 0)) {
    artifact = pharmacyExceptionArtifact(member, plan, drug, factors);
    narrative.push("The pharmacy draft is in the panel.");
    trace.add({
      agent: "Scribe",
      tool: "draft_artifact",
      title: "Drafted the pharmacy request",
      detail: "The draft lists formulary status, the trial on file, and any missing attestation.",
    });
  } else if (query.wantsDraft) {
    artifact = explanationArtifact(member, plan, `${drug.name} coverage note`, narrative);
  }

  const actions: NextAction[] = [];
  const alternative = coverage.alternatives?.[0];
  if (alternative) {
    actions.push({
      label: `Ask about ${drugs[alternative.drugId].name}`,
      prompt: `What will I pay for ${drugs[alternative.drugId].name}?`,
    });
  }
  if (coverage.status !== "covered") {
    actions.push({
      label: "Draft the request",
      prompt: drug.id === "breo" ? "Draft a pharmacy exception request" : `Draft a prior authorization for ${drug.name}`,
    });
  }
  actions.push({ label: "Pharmacy costs", prompt: "What will I pay at the pharmacy?" });

  return seal({
    status,
    statusLabel,
    headline,
    narrative,
    memberPays,
    planPays,
    youPayLabel,
    planPayLabel,
    scoreLabel,
    improvedLabel,
    factors: status === "covered" ? [] : factors,
    citations,
    actions: takeActions(text, actions),
    artifact,
  });
}

function answerPharmacy(member: Member, plan: Plan, query: Parsed, trace: Trace, text: string): Determination {
  begin(trace, member, plan, "The question is about pharmacy cost.", ["Pharmacy"]);
  const lines: string[] = [];
  let focusPays: number | null = null;
  let focusPlan: number | null = null;
  let focusLabel = "You pay";
  let planLabel = "Plan pays on that fill";
  const seen = new Set<DrugId>();

  for (const medication of member.medications) {
    seen.add(medication.drugId);
    const drug = drugs[medication.drugId];
    const coverage = drug.byLob[plan.lob];
    if (coverage.requiresDiabetes && !hasDiabetes(member)) {
      lines.push(`${drug.name}: the sample chart does not support a covered price.`);
      continue;
    }
    if (coverage.status === "non_formulary" || coverage.status === "not_covered") {
      lines.push(`${drug.name}: needs an approved review before the plan pays.`);
      continue;
    }
    const price = priceDrug(member, coverage, 30);
    lines.push(`${drug.name} ${medication.dose}: ${money(price.member ?? 0)} for the next 30-day fill.`);
    if (price.member != null && (focusPays == null || price.member > focusPays)) {
      focusPays = price.member;
      focusPlan = price.plan;
      focusLabel = `Next ${drug.name} fill`;
    }
  }

  for (const drugId of member.requests) {
    if (seen.has(drugId)) continue;
    const drug = drugs[drugId];
    const coverage = drug.byLob[plan.lob];
    if (coverage.status === "non_formulary") {
      lines.push(
        `${drug.name} is non-formulary. Covered cost would be $0 after an approved exception. Sample cash price ${money(coverage.cashPrice ?? 0)} is not a pharmacy quote.`,
      );
      focusPays = 0;
      focusPlan = coverage.cashPrice ?? 0;
      focusLabel = "If the exception is approved";
      planLabel = "Sample cash price";
    }
  }

  if (lines.length === 0) lines.push("No active medications are in the sample chart.");
  trace.add({
    agent: "Pharmacy",
    tool: "lookup_formulary",
    title: "Priced the sample medication list",
    detail: lines.join(" "),
  });

  const citations: Citation[] = [];
  citePolicy(citations, plan.lob === "Medicaid" ? "PHARM-MCAID" : "PHARM-T3");
  const narrative = lines;
  return seal({
    status: "information",
    statusLabel: "Pharmacy snapshot",
    headline: "Here is the sample pharmacy picture",
    narrative,
    memberPays: focusPays == null ? "—" : money(focusPays),
    planPays: focusPlan == null ? "—" : money(focusPlan),
    youPayLabel: focusLabel,
    planPayLabel: planLabel,
    factors: [],
    citations,
    actions: promptActions(member, text),
    artifact: query.wantsDraft ? explanationArtifact(member, plan, "Pharmacy snapshot", narrative) : null,
  });
}

function primaryParsed(member: Member, wantsDraft: boolean): Parsed {
  if (member.claims.some((claim) => claim.status === "denied" && claim.appealDeadline)) {
    return parsed({ kind: "claim", serviceId: "pt", wantsDraft });
  }
  if (member.episodes.some((episode) => episode.active && episode.region !== "respiratory")) {
    return parsed({ kind: "service", serviceId: "mri", wantsDraft });
  }
  if (member.requests[0]) return parsed({ kind: "drug", drugId: member.requests[0], wantsDraft });
  return parsed({ kind: "overview", wantsDraft });
}

function parseQuery(member: Member, query: string): Parsed {
  const wantsDraftFlag = draftRequested(query);
  const drugId = DRUG_PATTERNS.find((item) => item.pattern.test(query))?.id;
  const serviceId = SERVICE_PATTERNS.find((item) => item.pattern.test(query))?.id;
  const region = matchRegion(query);
  const days: 30 | 90 = /90[-\s]?day|mail order|three month|3-month/i.test(query) ? 90 : 30;
  const alternative = /instead|alternative|other option|something else/i.test(query);
  const claim = /\bdenied\b|\bdenial\b|\bappeal\b|reconsider|\bclaim\b/i.test(query);
  const auth = /prior auth|preauth|pre-auth|authorization|\breferral\b/i.test(query);
  const accum = /deductible|out-of-pocket|out of pocket|\boop\b|how close|spent this year|accumulator/i.test(query);
  const oon = /out of network|out-of-network|\boon\b/i.test(query);
  const pharmacy = /pharmacy|medications?|my meds|prescriptions?|\binhaler\b/i.test(query);
  const help = /what should i do|help me|next step/i.test(query);
  const base = { wantsDraft: wantsDraftFlag, wantsAlternative: alternative, dispute: claim, days, region, serviceId, drugId };

  if (oon && !drugId && !serviceId) return parsed({ kind: "oon", ...base });
  if (drugId) return parsed({ kind: "drug", ...base, drugId });
  if (alternative && member.requests[0]) {
    return parsed({ kind: "drug", ...base, drugId: member.requests[0], wantsAlternative: true });
  }
  if (wantsDraftFlag && /exception/i.test(query) && member.requests[0]) {
    return parsed({ kind: "drug", ...base, drugId: member.requests[0] });
  }
  if (pharmacy && !serviceId) return parsed({ kind: "pharmacy", ...base });
  if (claim) {
    const denied = serviceId
      ? member.claims.find((item) => (item.status === "denied" || item.status === "rejected") && item.serviceId === serviceId)
      : member.claims.find((item) => item.status === "denied" || item.status === "rejected");
    if (denied || !serviceId) return parsed({ kind: "claim", ...base });
    return parsed({ kind: "service", ...base, dispute: true });
  }
  if (serviceId) return parsed({ kind: "service", ...base });
  if (auth || (wantsDraftFlag && /authorization|\bpacket\b/i.test(query))) {
    const imaging = member.episodes.some((episode) => episode.active && (episode.region === "knee" || episode.region === "spine"));
    if (imaging) return parsed({ kind: "service", ...base, serviceId: "mri" });
    if (member.requests[0]) return parsed({ kind: "drug", ...base, drugId: member.requests[0] });
    return parsed({ kind: "auth", ...base });
  }
  if (accum) return parsed({ kind: "accumulators", ...base });
  if (/what is covered|what'?s covered|my benefits|plan summary|\bhello\b|\bhi\b/i.test(query)) {
    return parsed({ kind: "overview", ...base });
  }
  if ((/\bcovered\b|\bcoverage\b|pay for/i.test(query)) && !serviceId && !drugId) {
    return parsed({ kind: "unknown", ...base });
  }
  if (help || wantsDraftFlag) return primaryParsed(member, wantsDraftFlag);
  return parsed({ kind: "overview", ...base });
}

function intentLabel(query: Parsed): string {
  switch (query.kind) {
    case "drug":
      return "Drug coverage";
    case "pharmacy":
      return "Pharmacy snapshot";
    case "service":
      return query.serviceId === "mri" ? "Imaging coverage" : "Service coverage";
    case "claim":
      return "Claim review";
    case "accumulators":
      return "Accumulators";
    case "auth":
      return "Authorization rules";
    case "oon":
      return "Out of network";
    case "unknown":
      return "Outside the sample library";
    default:
      return "Plan snapshot";
  }
}

function dispatch(member: Member, plan: Plan, query: Parsed, trace: Trace, text: string): Determination {
  switch (query.kind) {
    case "oon":
      return answerOon(member, plan, trace, text);
    case "unknown":
      return answerUnknown(member, plan, trace, text);
    case "accumulators":
      return answerAccumulators(member, plan, query, trace, text);
    case "pharmacy":
      return answerPharmacy(member, plan, query, trace, text);
    case "drug":
      return answerDrug(member, plan, query.drugId ?? member.requests[0] ?? "metformin", query, trace, text);
    case "claim":
      return answerClaim(member, plan, query, trace, text);
    case "service":
      return answerService(member, plan, query, trace, text);
    case "auth":
      return answerAuth(member, plan, trace, text);
    default:
      return answerOverview(member, plan, query, trace, text);
  }
}

export function runAgent(member: Member, rawQuery: string): AgentRun {
  const text = rawQuery.trim().slice(0, 500);
  const query = text ? parseQuery(member, text) : parsed({ kind: "overview" });
  const plan = planFor(member);
  const trace = new Trace();
  const determination = text
    ? dispatch(member, plan, query, trace, text)
    : answerUnknown(member, plan, trace, text);
  if (!text) {
    determination.headline = "Ask a coverage question";
    determination.narrative = ["Type a benefit, a drug, a claim, or a prior authorization."];
    determination.memberPays = "—";
    determination.planPays = "—";
  }
  return {
    query: text,
    intentLabel: text ? intentLabel(query) : "Waiting for a question",
    steps: trace.steps,
    determination,
  };
}
