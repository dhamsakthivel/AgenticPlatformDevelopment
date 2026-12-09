import { useEffect, useRef } from "react";
import type { AgentRun, Member } from "../agent/types";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text?: string;
  run?: AgentRun;
}

export function Conversation({
  member,
  messages,
  draft,
  activeId,
  revealed,
  onDraft,
  onAsk,
  onSelect,
}: {
  member: Member;
  messages: ChatMessage[];
  draft: string;
  activeId: string | null;
  revealed: boolean;
  onDraft: (value: string) => void;
  onAsk: (text: string) => void;
  onSelect: (id: string) => void;
}) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, revealed, member.id]);

  return (
    <section className="thread" aria-label="Conversation">
      <div className="transcript">
        {messages.length === 0 ? (
          <div className="empty">
            <p className="kicker">Ask {member.firstName}</p>
            <h2>What does the plan actually pay?</h2>
            <p>
              Compass reads this sample chart, prices the benefit, and shows which agent handled each step. Start with
              a situation already in the record.
            </p>
          </div>
        ) : null}
        <ol className="messages">
          {messages.map((message) => {
            const pending = message.role === "assistant" && message.id === activeId && !revealed;
            const narrative = message.run?.determination.narrative ?? [];
            return (
              <li key={message.id} className={message.role}>
                {message.role === "user" ? (
                  <p>{message.text}</p>
                ) : (
                  <article>
                    <button type="button" className="message-select" onClick={() => onSelect(message.id)}>
                      <span className="kicker">{message.run?.intentLabel}</span>
                      {pending ? (
                        <p className="pending">Reading the sample chart, the plan, and the policy library.</p>
                      ) : (
                        <>
                          <h3>{message.run?.determination.headline}</h3>
                          {narrative.map((paragraph) => (
                            <p key={paragraph}>{paragraph}</p>
                          ))}
                        </>
                      )}
                    </button>
                  </article>
                )}
              </li>
            );
          })}
        </ol>
        <div ref={endRef} />
      </div>
      <div className="ask-bar">
        <div className="prompts">
          {member.prompts.map((prompt) => (
            <button key={prompt.text} type="button" data-testid="prompt" onClick={() => onAsk(prompt.text)}>
              {prompt.label}
            </button>
          ))}
        </div>
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          onAsk(draft);
        }}
      >
        <label htmlFor="question">Question</label>
        <textarea
          id="question"
          data-testid="composer"
          rows={2}
          maxLength={500}
          placeholder="Ask what is covered, what you will pay, or what to do next"
          value={draft}
          onChange={(event) => onDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              onAsk(draft);
            }
          }}
        />
        <button type="submit" data-testid="send" disabled={draft.trim().length === 0}>
          Ask
        </button>
      </form>
      </div>
    </section>
  );
}
