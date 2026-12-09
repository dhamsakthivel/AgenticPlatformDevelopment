import { useState } from "react";
import type { AgentRun, Determination, ThemeId } from "../agent/types";

const THEMES: { id: ThemeId | "06"; short: string; name: string }[] = [
  { id: "01", short: "01", name: "Agentic AI in healthcare" },
  { id: "02", short: "02", name: "Benefits and coverage assistant" },
  { id: "03", short: "03", name: "Experience" },
  { id: "04", short: "04", name: "Predictive models" },
  { id: "05", short: "05", name: "Process automation" },
  { id: "06", short: "06", name: "Cloud transformation" },
];

export function AgentDock({
  run,
  shownSteps,
  revealed,
  onSkip,
  onAsk,
  onOpenCloud,
}: {
  run: AgentRun | null;
  shownSteps: number;
  revealed: boolean;
  onSkip: () => void;
  onAsk: (text: string) => void;
  onOpenCloud: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const determination = revealed ? run?.determination : null;
  const steps = run?.steps.slice(0, shownSteps) ?? [];

  async function copyArtifact(body: string) {
    await navigator.clipboard.writeText(body);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  function downloadArtifact(filename: string, body: string) {
    const blob = new Blob([body], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <aside className="dock" aria-label="Agent run">
      <div className="dock-head">
        <p className="kicker light">Agent run</p>
        <h2>{run ? run.intentLabel : "Waiting for a question"}</h2>
        {run && !revealed ? (
          <button type="button" className="ghost" onClick={onSkip}>
            Skip to result
          </button>
        ) : null}
      </div>

      {determination ? (
        <Result determination={determination} copied={copied} onCopy={copyArtifact} onDownload={downloadArtifact} onAsk={onAsk} />
      ) : null}

      {steps.length === 0 ? (
        <p className="dock-empty">The supervisor will name the specialist agents and the chart facts they used.</p>
      ) : (
        <ol className="steps">
          {steps.map((step, index) => (
            <li key={`${step.tool}-${index}`} data-testid="step">
              <span className="step-index">{index + 1}</span>
              <div>
                <p className="agent-name">{step.agent}</p>
                <p className="step-title">{step.title}</p>
                <p className="step-detail">{step.detail}</p>
                {step.chips && step.chips.length > 0 ? (
                  <ul className="step-chips">
                    {step.chips.map((chip) => (
                      <li key={chip}>{chip}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}

      <div className="theme-row">
        {THEMES.map((theme) => {
          const on = theme.id === "06" ? false : Boolean(determination?.themes.includes(theme.id));
          if (theme.id === "06") {
            return (
              <button key={theme.id} type="button" className="theme-chip" title={theme.name} onClick={onOpenCloud}>
                {theme.short}
              </button>
            );
          }
          return (
            <span key={theme.id} className={on ? "theme-chip on" : "theme-chip"} title={theme.name}>
              {theme.short}
            </span>
          );
        })}
      </div>
    </aside>
  );
}

function Result({
  determination,
  copied,
  onCopy,
  onDownload,
  onAsk,
}: {
  determination: Determination;
  copied: boolean;
  onCopy: (body: string) => void;
  onDownload: (filename: string, body: string) => void;
  onAsk: (text: string) => void;
}) {
  return (
    <div className="determination" data-testid="determination">
      <p className={`status ${determination.status}`}>{determination.statusLabel}</p>
      <h3>{determination.headline}</h3>
      <div className="stats">
        <div>
          <span>{determination.youPayLabel}</span>
          <strong>{determination.memberPays}</strong>
        </div>
        <div>
          <span>{determination.planPayLabel}</span>
          <strong>{determination.planPays}</strong>
        </div>
      </div>
      {determination.score != null ? (
        <div className="score">
          <div className="meter" aria-hidden="true">
            <span style={{ width: `${determination.score}%` }} />
            {determination.improvedScore != null ? <i style={{ left: `${determination.improvedScore}%` }} /> : null}
          </div>
          <p>
            <strong>{determination.score}</strong> / 100 {determination.scoreLabel}
          </p>
          {determination.improvedScore != null ? (
            <p className="better">
              <strong>{determination.improvedScore}</strong> / 100 {determination.improvedLabel}
            </p>
          ) : null}
          <ul className="factors">
            {determination.factors.map((factor) => (
              <li key={factor.id}>
                <span className={factor.points < 0 ? "neg" : "pos"}>
                  {factor.points > 0 ? `+${factor.points}` : factor.points}
                </span>
                <span>
                  <strong>{factor.label}</strong>
                  <small>{factor.detail}</small>
                  {factor.resolvedLabel ? <small className="resolves">Closes with: {factor.resolvedLabel}</small> : null}
                </span>
              </li>
            ))}
          </ul>
          <p className="score-note">Sample score, hand-weighted for the demo. Not a model trained on Humana data.</p>
        </div>
      ) : null}
      {determination.citations.length > 0 ? (
        <div className="citations">
          <h4>Citations</h4>
          <ul>
            {determination.citations.map((citation) => (
              <li key={citation.id}>
                <strong>{citation.source}</strong>
                <span>{citation.excerpt}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {determination.artifact ? (
        <div className="artifact">
          <div className="artifact-bar">
            <h4>{determination.artifact.title}</h4>
            <div>
              <button type="button" onClick={() => onCopy(determination.artifact?.body ?? "")}>
                {copied ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                onClick={() => onDownload(determination.artifact?.filename ?? "draft.txt", determination.artifact?.body ?? "")}
              >
                Download
              </button>
            </div>
          </div>
          <pre>{determination.artifact.body}</pre>
        </div>
      ) : null}
      {determination.actions.length > 0 ? (
        <div className="next-actions">
          {determination.actions.map((action) => (
            <button key={action.prompt} type="button" onClick={() => onAsk(action.prompt)}>
              {action.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
