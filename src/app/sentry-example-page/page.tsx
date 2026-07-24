"use client";

// TEMPORARY — Sentry's own suggested verification page. Visit
// /sentry-example-page, click the button, then check Sentry's Issues tab.
// Delete this whole file once confirmed working.
export default function SentryExamplePage() {
  return (
    <div style={{ padding: 40 }}>
      <button
        onClick={() => {
          // @ts-expect-error - deliberately calling a function that doesn't exist, exactly as Sentry's own onboarding suggests
          myUndefinedFunction();
        }}
      >
        Trigger test error
      </button>
    </div>
  );
}
