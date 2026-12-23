import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow-semi-condensed/600.css";
import "./styles.css";
import { dayKey, lastSevenDays, WEEKLY_TARGET, type DayStatus } from "../shared/day.ts";
import type { Project } from "../shared/types.ts";
import { projectName, Today, Tomorrow } from "./Today.tsx";
import { useApp, type App, type Ready } from "./useApp.ts";

const showDay = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });

const STATUS: Record<DayStatus, string> = {
  done: "Done", partial: "Partly", not_started: "Didn't start", no_record: "No record", no_plan: "No plan",
};

function Header({ app, today }: { app: Ready; today: string }) {
  return (
    <header>
      <p className="date">{showDay(today, { weekday: "long", month: "long", day: "numeric" })}</p>
      {!app.online && (
        <p className="notice" role="status">
          Can't reach your PC. Showing what was synced {new Date(app.state.syncedAt).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}.{" "}
          <button className="link" onClick={app.refresh}>Try again</button>
        </p>
      )}
    </header>
  );
}

function Phone({ app }: { app: Ready }) {
  const today = dayKey(app.now, app.state.timeZone);
  const count = lastSevenDays(app.state.days, today).filter((d) => d.counts).length;
  return (
    <div className="phone">
      <Header app={app} today={today} />
      <main><Today key={today} app={app} showTomorrow /></main>
      {app.state.days.length > 0 && <footer>{count} of {WEEKLY_TARGET} days this week, finished before scrolling</footer>}
    </div>
  );
}

function Projects({ app }: { app: Ready }) {
  const [problem, setProblem] = useState("");
  const toggle = (p: Project) => app.send("PATCH", `/api/projects/${p.id}`, { status: p.status === "active" ? "parked" : "active" })
    .then(() => setProblem(""), (e: Error) => setProblem(`${e.message} Nothing changed.`));
  if (!app.state.projects.length) return <p className="empty">Your first project appears here once you set a step.</p>;
  return (
    <>
      <ul className="projects">
        {app.state.projects.map((p) => (
          <li key={p.id} className={p.status}>
            <span>{p.name}{p.status === "parked" && " (parked)"}</span>
            <button className="quiet" aria-label={`${p.status === "active" ? "Park" : "Resume"} ${p.name}`} onClick={() => toggle(p)}>{p.status === "active" ? "Park" : "Resume"}</button>
          </li>
        ))}
      </ul>
      {problem && <p className="notice" role="alert">{problem}</p>}
    </>
  );
}

function Desktop({ app }: { app: Ready }) {
  const today = dayKey(app.now, app.state.timeZone);
  const week = lastSevenDays(app.state.days, today);
  const log = app.state.days.filter((d) => d.plan.day <= today);
  return (
    <div className="desktop">
      <Header app={app} today={today} />
      <main>
        <section className="now"><Today key={today} app={app} showTomorrow={false} /></section>
        <section className="next"><h2>Tomorrow</h2><Tomorrow app={app} /></section>
      </main>
      <aside>
        <section>
          <h2>{week.filter((d) => d.counts).length} of {WEEKLY_TARGET} days, finished before scrolling</h2>
          <ol className="week">
            {week.map((d) => (
              <li key={d.key} className={d.counts ? "counts" : d.status}>
                <i aria-hidden="true" />
                <span>{showDay(d.key, { weekday: "short" })}</span>
                <small>{STATUS[d.status]}</small>
              </li>
            ))}
          </ol>
        </section>
        <section><h2>Projects</h2><Projects app={app} /></section>
      </aside>
      <section className="log">
        <div className="log-head"><h2>What you made and learned</h2><a href="/api/export" download>Export everything</a></div>
        {log.length === 0 ? <p className="empty">Nothing recorded yet. Your first check-in starts this log.</p> : (
          <table>
            <thead><tr><th>Day</th><th>Step</th><th>Result</th><th>What happened</th><th>Next step</th></tr></thead>
            <tbody>
              {log.map(({ plan, checkIns }) => (checkIns.length ? checkIns : [null]).map((c, i) => (
                <tr key={c?.id ?? plan.id}>
                  <td>{i === 0 && showDay(plan.day, { month: "short", day: "numeric" })}</td>
                  <td>{i === 0 && <>{plan.step}<small>{projectName(app, plan)}</small></>}</td>
                  <td>{c ? STATUS[c.result] : STATUS.no_record}{c?.beforeScroll && <small>before scrolling</small>}</td>
                  <td>{c?.note}</td>
                  <td>{c?.nextStep}</td>
                </tr>
              )))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function useWide() {
  const [query] = useState(() => window.matchMedia("(min-width: 900px)"));
  const [wide, setWide] = useState(query.matches);
  useEffect(() => {
    const change = () => setWide(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, [query]);
  return wide;
}

function Root() {
  const app: App = useApp();
  const wide = useWide();
  if (!app.state) {
    return (
      <div className="phone"><main>
        {app.online ? <p className="lead">Loading…</p> : <>
          <h1>Can't reach your PC</h1>
          <p className="lead">Check that it's on, Personal OS is running, and Tailscale is connected.</p>
          <div className="actions"><button className="primary" onClick={app.refresh}>Try again</button></div>
        </>}
      </main></div>
    );
  }
  const ready = { ...app, state: app.state };
  return wide ? <Desktop app={ready} /> : <Phone app={ready} />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><Root /></StrictMode>);
if (import.meta.env.PROD) navigator.serviceWorker?.register("/sw.js").catch(() => {});
