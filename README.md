# Compass

Agentic benefits and coverage assistant for the Humana Onshore Hackathon 2026, Innovation Ignited.

Compass answers a plain-language question from a synthetic member chart. A supervisor routes the question to specialist agents. The answer prices the member's own plan, cites the sample rule, and, when you ask, drafts the appeal, prior authorization, or pharmacy exception. Uncertain decisions get a hand-weighted score that shows which chart facts moved it.

This is sample data for a hackathon. It is not a coverage decision, medical advice, or a Humana system. The scenario date is December 9, 2026.

## Themes

| Theme | In this repo |
| --- | --- |
| 01 Agentic AI in healthcare | Supervisor, specialist agents, and a visible tool trace |
| 02 Benefits and coverage assistant | Plan-specific coverage, cost, prior auth, formulary, and claims |
| 03 Experience enhancements using AI | Plain language, the appeal clock, and a next step |
| 04 Predictive models | Transparent point score for auth, exception, and appeal outcomes |
| 05 Process automation using AI | Draft appeal, prior authorization, and pharmacy exception |
| 06 Cloud transformation and migration | Proposed target architecture in the app. No system is migrated here |

## Demo

Three synthetic members are loaded:

- **Maria Chen**, Medicare Advantage. Physical therapy denied November 2, 2026 because a referral written October 28 was not attached. 23 days remain in a 60-day reconsideration window. Next Jardiance fill is the unmet pharmacy deductible plus the tier 3 copay.
- **James Okonkwo**, commercial PPO. Lumbar MRI needs prior authorization. Four of six conservative-care weeks are on file, so the sample score stays low until that gap closes. The price uses the remaining deductible and 20% coinsurance.
- **Elena Vasquez**, Medicaid. Breo is non-formulary. Wixela was tried for 12 of 30 days. An exception needs the prescriber's attestation.

Suggested questions are on the chart. A benefit that is not in the sample library returns no price.

## Run

```bash
npm install
npm test
npm run dev
```

`npm test` checks the prices, the appeal deadline, the scores, and that one member's chart is not used to answer another member.

## How an answer is built

1. The supervisor classifies the question and picks specialist agents.
2. Enrollment loads the member, plan, and scenario date.
3. Benefits, pharmacy, claims, or utilization management read only the relevant sample rules and chart facts.
4. A price is calculated from that member's accumulators. Medicare Advantage copays, commercial deductible plus coinsurance, and Medicaid $0 cost share stay on their own plans.
5. If the outcome depends on missing documentation, a score adds the chart facts in the panel. Closing a gap shows a second score. The weights are written in code so they can be audited. They are not a trained model.
6. A draft is produced only when the question asks for one, and the draft names requirements that are still open.

## Cloud shape

The in-app architecture view is a proposal: an authenticated edge, a containerized supervisor, citation-backed policy search, minimum-necessary reads from claims and prior auth, and a strangler migration by line of business. The hackathon app itself runs in the browser on the synthetic chart and does not call a model API.
