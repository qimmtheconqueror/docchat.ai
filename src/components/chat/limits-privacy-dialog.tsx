import type { RefObject } from "react";
import { ArrowUpRight, X } from "lucide-react";
import type { ResourceLimits } from "@/types/chat";

export function LimitsPrivacyDialog({ dialogRef, limits }: { dialogRef: RefObject<HTMLDialogElement | null>; limits: ResourceLimits }) {
  const close = () => dialogRef.current?.close();
  return <dialog className="privacy-dialog" ref={dialogRef} aria-labelledby="privacy-title" aria-describedby="privacy-intro"
    onKeyDown={event => {
      if (event.key !== "Tab") return;
      const controls = event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]");
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
    }}>
    <div className="dialog-heading">
      <h2 id="privacy-title">Limits &amp; Privacy</h2>
      <button className="icon-button" onClick={close} aria-label="Close limits and privacy" autoFocus><X size={19} /></button>
    </div>
    <p id="privacy-intro" className="dialog-intro">A little context before we begin.</p>
    <section aria-labelledby="document-limits-title">
      <h3 id="document-limits-title">Document limits</h3>
      <p>One PDF per conversation. Attach your first PDF at any time without losing your messages. You can remove or replace it until it contributes an answer. After that, start a new conversation to use another PDF.</p>
      <dl className="limit-list">
        <div><dt>Maximum file size</dt><dd>{limits.pdfBytes / 1024 / 1024} MiB</dd></div>
        <div><dt>Maximum length</dt><dd>{limits.pdfPages} pages</dd></div>
      </dl>
    </section>
    <section aria-labelledby="usage-limits-title">
      <h3 id="usage-limits-title">Usage limits</h3>
      <dl className="limit-list">
        <div><dt>Your network</dt><dd>{limits.requestsPerMinute} per rolling minute<br />{limits.requestsPerDay} per UTC day</dd></div>
        <div><dt>Shared public demo</dt><dd>{limits.globalRequestsPerMinute} per rolling minute<br />{limits.globalRequestsPerDay} per UTC day</dd></div>
      </dl>
      <p className="dialog-small">Large requests may need a short wait. The demo shares a budget of {limits.estimatedInputTokensPerMinute.toLocaleString("en-US")} estimated input units per minute, not an exact Gemini token count. Temporary counters and hashed network identifiers are held in Redis.</p>
    </section>
    <section aria-labelledby="privacy-details-title">
      <h3 id="privacy-details-title">Your privacy</h3>
      <ul>
        <li>Recent messages and your attached PDF are sent to Google Gemini. Google may retain and use Free Tier content to improve its products.</li>
        <li>Conversation and document state live in this tab&apos;s memory. Refreshing or resetting clears local state; DocChat does not save them to a database.</li>
        <li>Use public or sample documents. <strong>Don&apos;t upload confidential or sensitive information.</strong></li>
        <li>AI responses and page references can contain mistakes. Check important information against the source.</li>
      </ul>
      <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noopener noreferrer">Gemini API terms <ArrowUpRight size={13} /></a>
    </section>
    <p className="dialog-author">Created by <a href="https://github.com/qimmtheconqueror" target="_blank" rel="noopener noreferrer">Aqim Kurnia</a></p>
    <button className="dialog-done" onClick={close}>Got it</button>
  </dialog>;
}
