const suggestions = [
  { label: "Explain a complex topic", mobileLabel: "Explain a topic", prompt: "Explain how large language models work using a simple everyday analogy.", requiresDocument: false },
  { label: "Summarize a document", mobileLabel: "Summarize a PDF", prompt: "Summarize the key ideas in this document and highlight the most important takeaways.", requiresDocument: true },
  { label: "Explore an idea", prompt: "Help me brainstorm a small, useful AI project I can build in a weekend.", requiresDocument: false },
];

export function ChatEmptyState({ onSuggest }: { onSuggest: (prompt: string, requiresDocument: boolean) => void }) {
  return <section className="welcome" aria-label="Welcome to DocChat AI">
    <h1>Hello, I&apos;m <span>DocChat.AI</span></h1>
    <h2>What are we exploring<span> in your docs today?</span></h2>
    <div className="suggestion-chips" aria-label="Suggested questions">
      {suggestions.map(suggestion => <button key={suggestion.label} className={`suggestion-chip${suggestion.mobileLabel ? "" : " suggestion-desktop-only"}`}
        onClick={() => onSuggest(suggestion.prompt, suggestion.requiresDocument)}>
        <span className="suggestion-label">{suggestion.label}</span>
        {suggestion.mobileLabel && <span className="suggestion-mobile-label">{suggestion.mobileLabel}</span>}
      </button>)}
    </div>
  </section>;
}
