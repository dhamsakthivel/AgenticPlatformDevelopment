import { useEffect, useRef, type ReactNode } from "react";

export function InfoDialog({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <div className="dialog-card">
        <header>
          <h2 id="dialog-title">{title}</h2>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </header>
        <div className="dialog-body">{children}</div>
      </div>
    </dialog>
  );
}

export function ThemesBody() {
  return (
    <ol className="theme-list">
      <li>
        <strong>01 Agentic AI in healthcare.</strong> In this build. A supervisor routes each question, and the panel
        shows the specialist agent and tool behind every step.
      </li>
      <li>
        <strong>02 AI powered benefits and coverage assistant.</strong> In this build. Answers follow the member's
        sample plan and cite the rule they used.
      </li>
      <li>
        <strong>03 Experience enhancements using AI.</strong> In this build. Replies are plain language, with the appeal
        clock and a concrete next step.
      </li>
      <li>
        <strong>04 Data analytics using AI and predictive models.</strong> In this build when the decision is uncertain.
        The score is a hand-weighted sum of chart facts. It is not trained on Humana data.
      </li>
      <li>
        <strong>05 Process automation using AI.</strong> In this build when you ask for a draft. Appeals, prior
        authorizations, and pharmacy exceptions are written from the chart, including the gaps.
      </li>
      <li>
        <strong>06 Cloud transformation and migration.</strong> Proposed. The cloud architecture view describes a target
        runtime. This repo does not migrate a system.
      </li>
    </ol>
  );
}

export function CloudBody() {
  return (
    <div className="cloud-copy">
      <p>
        Proposed target architecture for the hackathon. This is not a description of Humana's production systems, and
        this repository does not migrate one.
      </p>
      <h3>Experience edge</h3>
      <p>
        The member-facing app is this client. In a target build it sits behind an API gateway with an authenticated
        session. The hackathon build runs in the browser on synthetic data and does not call a model API.
      </p>
      <h3>Agent runtime</h3>
      <p>
        A supervisor routes each question to specialist agents: enrollment, benefits, utilization management, pharmacy,
        claims, a predictive score, and a scribe. Each tool call is schema-checked, time-bounded, and written to an
        audit log. The same chart produces the same draft.
      </p>
      <h3>Knowledge and systems of record</h3>
      <p>
        Evidence of coverage, medical policy, and the formulary live in a search index with the citation ids shown in
        the panel. Accumulators, claims, and prior-auth status are read through a minimum-necessary API. Member records
        are not used to train a model. The model sees the tool result, not the whole chart.
      </p>
      <h3>Migration</h3>
      <p>
        Use a strangler approach. Keep the current benefits portal and prior-auth intake in place. Put Compass beside
        them for explanation and draft generation, then shift intake one line of business at a time with a feature flag
        for Medicare Advantage, commercial, and Medicaid. The plan document remains the source of truth until that line
        of business is cut over.
      </p>
    </div>
  );
}
