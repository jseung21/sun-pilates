"use client";
import { useFormStatus } from "react-dom";

/** Form submit button that shows a spinner and disables itself while the server action runs. */
export default function SubmitButton({ className = "btn", children, pendingText = "만드는 중…" }: { className?: string; children: React.ReactNode; pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} disabled={pending} aria-busy={pending}>
      {pending ? <><span className="spinner small" aria-hidden style={{ marginRight: 6, verticalAlign: "-2px" }} />{pendingText}</> : children}
    </button>
  );
}
