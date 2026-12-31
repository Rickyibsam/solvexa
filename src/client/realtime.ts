import { createRealtimeClient } from "@neon/realtime/client";

type LiveRow = { id: number; target_id: string; target_name: string; status: string; http_status: number | null; latency_ms: number | null; error: string | null; checked_at: Date | string };
const status = document.querySelector<HTMLElement>("#liveStatus");
const list = document.querySelector<HTMLElement>("#liveChecks");
let client: ReturnType<typeof createRealtimeClient> | undefined;
let subscription: any;
let renewal: ReturnType<typeof setTimeout> | undefined;
let stopped = false;

async function fetchSealed() {
  const response = await fetch("/api/platform/live/monitor-checks", { credentials: "same-origin" });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Unable to connect to live monitoring.");
  return payload;
}
function render(rows: LiveRow[]) {
  if (!list) return;
  list.replaceChildren();
  rows.forEach(row => {
    const item = document.createElement("div");
    item.className = "item";
    const title = document.createElement("b");
    title.textContent = row.target_name + " · " + row.status.toUpperCase();
    const detail = document.createElement("p");
    detail.textContent = "HTTP " + (row.http_status ?? "—") + " · " + (row.latency_ms ?? "—") + " ms · " + new Date(row.checked_at).toLocaleString();
    item.append(title, detail);
    list.append(item);
  });
}
async function connect() {
  if (stopped) return;
  try {
    const data = await fetchSealed();
    if (!client) client = createRealtimeClient({ url: data.url });
    if (subscription) subscription.unsubscribe();
    subscription = client.subscribe(data.sealed);
    subscription.onChange((snapshot: { data?: LiveRow[]; state?: { status?: string; error?: { message?: string } } }) => {
      render(snapshot.data || []);
      if (status) status.textContent = snapshot.state?.status === "error" ? "Live connection error: " + (snapshot.state.error?.message || "unknown") : snapshot.state?.status === "connecting" ? "Connecting to Neon Realtime…" : "Live updates connected.";
    });
    clearTimeout(renewal);
    renewal = setTimeout(connect, 45000);
  } catch (error) {
    if (status) status.textContent = (error instanceof Error ? error.message : "Live updates unavailable") + " · retrying in 15 seconds";
    clearTimeout(renewal);
    renewal = setTimeout(connect, 15000);
  }
}
window.addEventListener("beforeunload", () => { stopped = true; clearTimeout(renewal); subscription?.unsubscribe(); client?.close(); });
connect();
