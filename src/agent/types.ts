export type MemberId = "maria" | "james" | "elena";

export type Lob = "Medicare Advantage" | "Commercial" | "Medicaid";

export type ServiceId =
  | "pcp"
  | "specialist"
  | "pt"
  | "mri"
  | "er"
  | "urgent-care"
  | "labs"
  | "dme";

export type DrugId =
  | "jardiance"
  | "metformin"
  | "lisinopril"
  | "atorvastatin"
  | "ozempic"
  | "breo"
  | "wixela";

export type Region = "knee" | "spine" | "respiratory";

export type ThemeId = "01" | "02" | "03" | "04" | "05";

export interface Accumulator {
  kind: "deductible" | "pharmacy-deductible" | "oop";
  label: string;
  limit: number;
  met: number;
}

export interface Episode {
  id: string;
  region: Region;
  label: string;
  active: boolean;
  dxCode: string;
  ptWeeks: number;
  ptVisits: number;
  redFlags: boolean;
  orderOnFile: boolean;
  facility?: string;
  facilityInn: boolean;
  specialistNote: boolean;
}

export interface Claim {
  id: string;
  date: string;
  kind: "medical" | "pharmacy";
  service: string;
  serviceId?: ServiceId;
  drugId?: DrugId;
  provider: string;
  billed: number;
  allowed: number;
  planPaid: number;
  memberPaid: number;
  status: "paid" | "denied" | "rejected";
  code?: string;
  reason?: string;
  appealDeadline?: string;
}

export interface Medication {
  drugId: DrugId;
  dose: string;
  since: string;
}

export interface Referral {
  serviceId: ServiceId;
  writtenOn: string;
  author: string;
  attachedToClaim: boolean;
}

export interface Prompt {
  label: string;
  text: string;
}

export interface Member {
  id: MemberId;
  firstName: string;
  lastName: string;
  memberNumber: string;
  dob: string;
  planId: string;
  pcp: string;
  clinic: string;
  accumulators: Accumulator[];
  medications: Medication[];
  claims: Claim[];
  episodes: Episode[];
  referrals: Referral[];
  requests: DrugId[];
  conditionIds: string[];
  conditions: string[];
  a1cOnFile: boolean;
  prescriberAttestation: boolean;
  adverseEffects: string[];
  stepTherapyDays: Record<string, number>;
  prompts: Prompt[];
}

export interface ServiceBenefit {
  covered: boolean;
  pa: boolean;
  referral: boolean;
  costSummary: string;
  allowedAmount?: number;
  copay?: number;
  coinsurance?: number;
  appliesDeductible: boolean;
  policyId?: string;
  exclusion?: string;
}

export interface Plan {
  id: string;
  name: string;
  lob: Lob;
  network: string;
  oonNote: string;
  highlights: { label: string; value: string }[];
  services: Record<ServiceId, ServiceBenefit>;
  imagingWeeks: number;
}

export interface DrugCoverage {
  status: "covered" | "pa" | "not_covered" | "non_formulary";
  tier?: string;
  copay30?: number;
  copay90?: number;
  allowed30?: number;
  allowed90?: number;
  deductibleApplies: boolean;
  requiresDiabetes?: boolean;
  stepClass?: string;
  stepDays?: number;
  alternatives?: { drugId: DrugId; note: string }[];
  exclusion?: string;
  policyId: string;
  policyExcerpt: string;
  cashPrice?: number;
}

export interface Drug {
  id: DrugId;
  name: string;
  generic: string;
  byLob: Record<Lob, DrugCoverage>;
}

export interface Policy {
  id: string;
  title: string;
  source: string;
  excerpt: string;
}

export interface Price {
  member: number | null;
  plan: number | null;
  lines: string[];
}

export interface Factor {
  id: string;
  label: string;
  detail: string;
  points: number;
  resolvedPoints?: number;
  resolvedLabel?: string;
}

export interface Citation {
  id: string;
  source: string;
  excerpt: string;
}

export interface Artifact {
  kind: "prior-auth" | "appeal" | "pharmacy-exception" | "explanation";
  title: string;
  filename: string;
  body: string;
}

export interface NextAction {
  label: string;
  prompt: string;
}

export interface AgentStep {
  agent: string;
  tool: string;
  title: string;
  detail: string;
  chips?: string[];
}

export type DeterminationStatus = "covered" | "conditional" | "not_covered" | "information";

export interface Determination {
  status: DeterminationStatus;
  statusLabel: string;
  headline: string;
  narrative: string[];
  memberPays: string;
  planPays: string;
  youPayLabel: string;
  planPayLabel: string;
  score: number | null;
  improvedScore: number | null;
  scoreLabel: string;
  improvedLabel: string;
  factors: Factor[];
  citations: Citation[];
  actions: NextAction[];
  artifact: Artifact | null;
  themes: ThemeId[];
}

export interface AgentRun {
  query: string;
  intentLabel: string;
  steps: AgentStep[];
  determination: Determination;
}

export interface Signal {
  tone: "urgent" | "watch";
  title: string;
  detail: string;
}
