import { useEffect, useState } from "react";
import { memberSignals, runAgent } from "./agent/engine";
import type { AgentRun, MemberId } from "./agent/types";
import { AS_OF, prettyDate } from "./agent/format";
import { members } from "./data/knowledge";
import { AgentDock } from "./components/AgentDock";
import { Conversation, type ChatMessage } from "./components/Conversation";
import { InfoDialog, CloudBody, ThemesBody } from "./components/Dialogs";
import { Mark } from "./components/Mark";
import { MemberColumn } from "./components/MemberColumn";

const emptyThreads: Record<MemberId, ChatMessage[]> = {
  maria: [],
  james: [],
  elena: [],
};

export function App() {
  const [memberId, setMemberId] = useState<MemberId>("maria");
  const [threads, setThreads] = useState(emptyThreads);
  const [draft, setDraft] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [shownSteps, setShownSteps] = useState(0);
  const [dialog, setDialog] = useState<null | "themes" | "cloud">(null);

  const member = members.find((item) => item.id === memberId) ?? members[0];
  const messages = threads[member.id];
  const activeRun: AgentRun | null = messages.find((message) => message.id === activeId)?.run ?? null;

  useEffect(() => {
    const latest = [...threads[memberId]].reverse().find((message) => message.run);
    setActiveId(latest?.id ?? null);
    setShownSteps(latest?.run?.steps.length ?? 0);
    // Only reset the visible case when the member changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId]);

  useEffect(() => {
    if (!activeRun) return;
    if (shownSteps >= activeRun.steps.length) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShownSteps(activeRun.steps.length);
      return;
    }
    const timer = window.setTimeout(() => setShownSteps((count) => count + 1), 380);
    return () => window.clearTimeout(timer);
  }, [activeRun, shownSteps]);

  function ask(text: string) {
    const clean = text.trim();
    if (!clean) return;
    const run = runAgent(member, clean);
    const assistantId = crypto.randomUUID();
    const next: ChatMessage[] = [
      ...threads[member.id],
      { id: crypto.randomUUID(), role: "user", text: clean },
      { id: assistantId, role: "assistant", run },
    ];
    setThreads({ ...threads, [member.id]: next });
    setDraft("");
    setActiveId(assistantId);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setShownSteps(reduce ? run.steps.length : 0);
  }

  const revealed = Boolean(activeRun && shownSteps >= activeRun.steps.length);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <Mark />
          <div>
            <p className="brand-name">Compass</p>
            <p className="brand-sub">Benefits and coverage assistant</p>
          </div>
        </div>
        <p className="event">Humana Onshore Hackathon 2026 · Innovation Ignited</p>
        <div className="header-actions">
          <button type="button" onClick={() => setDialog("themes")}>
            Themes
          </button>
          <button type="button" onClick={() => setDialog("cloud")}>
            Cloud architecture
          </button>
        </div>
      </header>
      <p className="disclaimer">
        Synthetic members, plans, and policies for a hackathon. This is not a coverage decision, medical advice, or a
        Humana system. Scenario date {prettyDate(AS_OF)}.
      </p>
      <div className="workspace">
        <MemberColumn
          member={member}
          signals={memberSignals(member)}
          onSelect={(id) => {
            setMemberId(id);
            setDraft("");
          }}
        />
        <Conversation
          member={member}
          messages={messages}
          draft={draft}
          activeId={activeId}
          revealed={revealed}
          onDraft={setDraft}
          onAsk={ask}
          onSelect={(id) => {
            const message = messages.find((item) => item.id === id);
            setActiveId(id);
            setShownSteps(message?.run?.steps.length ?? 0);
          }}
        />
        <AgentDock
          run={activeRun}
          shownSteps={shownSteps}
          revealed={revealed}
          onSkip={() => activeRun && setShownSteps(activeRun.steps.length)}
          onAsk={ask}
          onOpenCloud={() => setDialog("cloud")}
        />
      </div>
      <InfoDialog
        open={dialog !== null}
        title={dialog === "cloud" ? "Cloud architecture" : "Hackathon themes"}
        onClose={() => setDialog(null)}
      >
        {dialog === "cloud" ? <CloudBody /> : <ThemesBody />}
      </InfoDialog>
    </div>
  );
}
