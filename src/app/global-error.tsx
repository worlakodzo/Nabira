"use client";

// Last resort when the root layout itself fails. Plain styles: the app's CSS may not be loaded.

export default function GlobalError({ retry }: { error: Error; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#f7f6f3", color: "#1c1b19", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0 }}>
        <div style={{ textAlign: "center", maxWidth: 360, padding: 24 }}>
          <h1 style={{ fontSize: 18 }}>Nabira couldn&apos;t load</h1>
          <p style={{ color: "#6f6c66", fontSize: 14 }}>Please try again in a moment.</p>
          <button onClick={() => retry()} style={{ marginTop: 12, padding: "8px 14px", borderRadius: 6, border: 0, background: "#5b2fd6", color: "#fff", cursor: "pointer" }}>
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
