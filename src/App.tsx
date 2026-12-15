import { useEffect, useId, useState, type ReactNode } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { useSignInWithUsernamePasskey } from "@convex-dev/auth/methods/username-passkey/react";
import { isRateLimitError } from "@convex-dev/rate-limiter";
import { api } from "../convex/_generated/api";
import { GameView } from "./game/Game";

const GUEST_KEY = "rr-guest";
const PROMPTED_KEY = "rr-name-asked";

function load(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Private mode: the guest lasts for this visit only.
  }
}

/** A secret key this browser keeps so a guest's runs stay theirs. Made on the first run. */
function useGuestKey() {
  const [key, setKey] = useState<string | null>(() => load(GUEST_KEY));
  const ensure = () => {
    if (key) return key;
    const next = crypto.randomUUID();
    save(GUEST_KEY, next);
    setKey(next);
    return next;
  };
  const clear = () => {
    save(GUEST_KEY, null);
    setKey(null);
  };
  return { key, ensure, clear };
}

function useNarrow() {
  const query = "(max-width: 760px)";
  const [narrow, setNarrow] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}

type RunResult =
  | { status: "saving" }
  | { status: "saved"; rank: number; best: boolean; name: string; ask: boolean }
  | { status: "error"; limited: boolean };

export default function App() {
  const submitRun = useMutation(api.scores.submitRun);
  const claimGuest = useMutation(api.scores.claimGuest);
  const { isAuthenticated, isLoading } = useConvexAuth();
  const guest = useGuestKey();
  const guestKey = guest.key ?? undefined;
  const player = useQuery(api.users.player, isLoading ? "skip" : { guestKey });
  const [result, setResult] = useState<RunResult | null>(null);
  const clearLevel = useMutation(api.users.clearLevel);
  const progress = useQuery(api.users.levelProgress, isLoading ? "skip" : { guestKey }) ?? [];
  const [levelNote, setLevelNote] = useState<string | null>(null);
  const onLevelClear = (c: { level: number; score: number; time: number }) => {
    const key = isAuthenticated ? undefined : guest.ensure();
    setLevelNote("Saving...");
    clearLevel({ guestKey: key, level: c.level, score: c.score, time: c.time }).then(
      (r) => setLevelNote(r.newBest ? "New best for this level. The next one is open." : "Saved. The next one is open."),
      (e: unknown) =>
        setLevelNote(
          isRateLimitError(e)
            ? "Too many results too quickly. Wait a moment and try again."
            : String(e).includes("locked")
              ? "A preview: results save once the levels before it are cleared."
              : "Couldn't save this result.",
        ),
    );
  };
  // On a phone the game-over sheet is small, so the name prompt opens under the game instead.
  const narrow = useNarrow();
  const askHere = result?.status === "saved" && result.ask && !!player?.guest && !player.named;

  // A guest who signs in with a passkey keeps their runs: move them onto the account.
  useEffect(() => {
    if (!isAuthenticated || !guest.key) return;
    const key = guest.key;
    claimGuest({ guestKey: key }).then(
      () => guest.clear(),
      () => {},
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, guest.key]);

  const onRunEnd = (run: { score: number; distance: number; time: number }) => {
    const key = isAuthenticated ? undefined : guest.ensure();
    // Ask for a name once, on the first game over in this browser.
    const ask = !isAuthenticated && load(PROMPTED_KEY) === null;
    if (ask) save(PROMPTED_KEY, "1");
    setResult({ status: "saving" });
    submitRun({ ...run, guestKey: key }).then(
      (r) => setResult({ status: "saved", ...r, ask }),
      (e: unknown) => setResult({ status: "error", limited: isRateLimitError(e) }),
    );
  };

  const afterRun: ReactNode =
    result === null ? null : result.status === "saving" ? (
      <p className="muted">Posting your run...</p>
    ) : result.status === "error" ? (
      <p className="muted">
        {result.limited ? "Too many runs too quickly, so this one wasn't posted. Take a breath and go again." : "Couldn't post this run."}
      </p>
    ) : (
      <>
        <p className="run-note">
          {result.best ? "Your best yet. " : ""}
          You're <em>#{result.rank}</em> on the public ranking as <strong>{player?.name ?? result.name}</strong>.
        </p>
        {askHere && guestKey && player && (narrow ? (
          <p className="run-note">Pick your name just below the game.</p>
        ) : (
          <NameForm guestKey={guestKey} current={player.name} compact />
        ))}
      </>
    );

  return (
    <div className="shell">
      <h1 className="visually-hidden">Rampart Rebound</h1>
      <main className="main">
        <GameView
          onRunEnd={onRunEnd}
          afterRun={afterRun}
          progress={progress}
          onLevelClear={onLevelClear}
          afterLevel={levelNote && <p className="muted">{levelNote}</p>}
        />
        {(isAuthenticated || player) && <PlayerBar key={askHere && narrow ? "ask" : "bar"} player={player ?? null} guestKey={guestKey} open={askHere && narrow} />}
        <Hall guestKey={guestKey} />
      </main>
    </div>
  );
}

type Player = NonNullable<ReturnType<typeof useQuery<typeof api.users.player>>>;

/** Shown once someone has played: who they are, and how to rename, save or sign out. */
function PlayerBar({ player, guestKey, open }: { player: Player | null; guestKey: string | undefined; open: boolean }) {
  const { signOut } = useAuthActions();
  const [editing, setEditing] = useState(open);
  if (!player) return null;
  return (
    <section className="playerbar" aria-label="Your player">
      <div className="playerbar-row">
        <i className="brand-ball" aria-hidden="true" />
        <p>
          Playing as <em>{player.name}</em>
          {player.guest && <span className="muted"> (guest)</span>}
        </p>
        {player.guest ? (
          <button type="button" className="btn btn-quiet" aria-expanded={editing} onClick={() => setEditing(!editing)}>
            {editing ? "Close" : "Change name or save"}
          </button>
        ) : (
          <button type="button" className="btn btn-quiet" onClick={() => void signOut()}>
            Sign out
          </button>
        )}
      </div>
      {player.guest && editing && guestKey && (
        <NameForm guestKey={guestKey} current={player.name} onDone={() => setEditing(false)} />
      )}
    </section>
  );
}

/** Pick a name for the board, or save it with a passkey to keep it on every device. */
function NameForm({
  guestKey,
  current,
  compact = false,
  onDone,
}: {
  guestKey: string;
  current: string;
  compact?: boolean;
  onDone?: () => void;
}) {
  const id = useId();
  const rename = useMutation(api.users.renameGuest);
  const { signIn, pending, autofill } = useSignInWithUsernamePasskey(api.auth);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const chosen = name.trim() || current;

  return (
    <form
      className={compact ? "nameform nameform-compact" : "nameform"}
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        const r = await rename({ guestKey, name: chosen });
        if (!r.ok) setError(r.error);
        else onDone?.();
      }}
    >
      <label htmlFor={id}>{compact ? "Pick your name for the board, or keep this one" : "Your name on the board"}</label>
      <div className="nameform-row">
        <input
          id={id}
          type="text"
          placeholder={current}
          value={name}
          maxLength={24}
          onChange={(e) => setName(e.target.value)}
          autoComplete="username webauthn"
        />
        <button type="submit" className="btn">
          Keep name
        </button>
        <button
          type="button"
          className="btn btn-quiet"
          onClick={async () => {
            setError(null);
            const r = await signIn({ username: chosen });
            if (r.status !== "complete") setError(describeError(r.userError));
            else onDone?.();
          }}
        >
          {pending ? "Waiting for your passkey..." : "Save with a passkey"}
        </button>
      </div>
      <p className="muted nameform-hint">
        A passkey keeps your name and runs on every device. Have one already? Type your name and choose the passkey button; these runs come with you.
      </p>
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {autofill.lastError !== null && (
        <p role="alert" className="error">
          {describeError(autofill.lastError)}
        </p>
      )}
    </form>
  );
}

function Hall({ guestKey }: { guestKey: string | undefined }) {
  const top = useQuery(api.scores.top);
  const stats = useQuery(api.scores.stats, { guestKey });
  const mine = stats?.mine ?? null;
  const mineShown = !!mine && !!top?.rows.some((r) => r.userId === mine.userId);
  return (
    <section className="hall" aria-labelledby="hall-title">
      <div className="hall-head">
        <h2 id="hall-title">Public ranking</h2>
        {stats && (
          <p className="muted">
            {stats.players} {stats.players === 1 ? "player" : "players"}, {stats.runs} {stats.runs === 1 ? "run" : "runs"},
            averaging <em>{stats.average}</em> points a run
          </p>
        )}
      </div>
      <div className="hall-grid">
        <MyRank mine={mine} />
        {top === undefined ? (
          <p className="muted">Loading the ranking...</p>
        ) : top.rows.length === 0 ? (
          <p className="muted board-empty">No runs yet. Roll the first one.</p>
        ) : (
          <table className="board">
            <caption className="visually-hidden">Top players by best run</caption>
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Player</th>
                <th scope="col">Best distance</th>
                <th scope="col">Best score</th>
              </tr>
            </thead>
            <tbody>
              {top.rows.map((row) => (
                <tr key={row.userId} className={row.userId === mine?.userId ? "board-me" : undefined}>
                  <td className="board-rank">{row.rank}</td>
                  <td>
                    {row.username}
                    {row.userId === mine?.userId && <span className="you-tag">you</span>}
                  </td>
                  <td>{row.distance} m</td>
                  <td className="board-score">
                    <em>{row.score}</em>
                  </td>
                </tr>
              ))}
              {mine && !mineShown && (
                <>
                  <tr className="board-gap" aria-hidden="true">
                    <td colSpan={4}>⋯</td>
                  </tr>
                  <tr className="board-me">
                    <td className="board-rank">{mine.rank}</td>
                    <td>
                      {mine.username}
                      <span className="you-tag">you</span>
                    </td>
                    <td>{mine.distance} m</td>
                    <td className="board-score">
                      <em>{mine.best}</em>
                    </td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

type Mine = NonNullable<NonNullable<ReturnType<typeof useQuery<typeof api.scores.stats>>>["mine"]>;

function MyRank({ mine }: { mine: Mine | null }) {
  if (!mine)
    return (
      <div className="myrank myrank-empty">
        <span className="tile-label">My rank</span>
        <p>Finish a run to get on the board. No sign-in needed: you'll get a name you can change later.</p>
      </div>
    );
  return (
    <div className="myrank" aria-label="My rank">
      <div className="myrank-main">
        <span className="tile-label">My rank</span>
        <em className="myrank-value">#{mine.rank}</em>
        <span className="myrank-pct">Top {mine.topPercent}%</span>
      </div>
      <div className="tiles">
        <Tile label="Best score" value={String(mine.best)} />
        <Tile label="Best distance" value={`${mine.distance} m`} />
        <Tile label="Runs" value={String(mine.runs)} />
      </div>
      <p className="myrank-next">
        {mine.next ? (
          <>
            <em>{mine.next.gap}</em> more points to pass {mine.next.username} for #{mine.rank - 1}.
          </>
        ) : (
          <>You're at the top of the rampart. Hold on to it.</>
        )}
      </p>
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <em className="tile-value">{value}</em>
    </div>
  );
}

type SignInResult = Awaited<ReturnType<ReturnType<typeof useSignInWithUsernamePasskey>["signIn"]>>;
type UserError = Extract<SignInResult, { status: "error" }>["userError"];

function describeError(userError: UserError): string {
  switch (userError.error) {
    case "USERNAME_TOO_SHORT":
      return "That name is too short.";
    case "USERNAME_TOO_LONG":
      return "That name is too long.";
    case "USERNAME_HAS_SURROUNDING_WHITESPACE":
      return "Remove the spaces at the start or end of your name.";
    case "USERNAME_HAS_INVALID_CHARACTERS":
      return "Use only letters, numbers and simple punctuation.";
    case "USERNAME_TAKEN":
      return "Another player already holds that name.";
    case "UNKNOWN_CREDENTIAL":
      return "That passkey isn't known here. Try another name.";
    case "CHALLENGE_EXPIRED":
      return "The request took too long. Please try again.";
    case "CEREMONY_ABORTED":
      return "Passkey prompt was closed.";
    case "PASSKEY_ALREADY_REGISTERED":
      return "This device already has a passkey for this account.";
    case "WEBAUTHN_UNSUPPORTED":
      return "This browser doesn't support passkeys.";
    case "PROTOCOL_ERROR":
    case "OTHER_ERROR":
      return "Something went wrong. Please try again.";
    case "ALREADY_PENDING":
      return "A sign-in is already in progress.";
    default:
      userError satisfies never;
      return "Something went wrong.";
  }
}

