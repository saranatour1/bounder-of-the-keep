import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useConvexAuth, useMutation, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { useSignInWithUsernamePasskey } from "@convex-dev/auth/methods/username-passkey/react";
import { api } from "../convex/_generated/api";
import { GameView } from "./game/Game";

export default function App() {
  const submitRun = useMutation(api.scores.submitRun);
  const { isAuthenticated } = useConvexAuth();
  const [saveNote, setSaveNote] = useState<string | null>(null);

  const onRunEnd = (run: { score: number; distance: number }) => {
    if (!isAuthenticated) {
      setSaveNote("Sign in at the top to post your runs.");
      return;
    }
    setSaveNote("Posting your run...");
    submitRun(run).then(
      (r) => setSaveNote(`Posted. This run ranks #${r.rank}${r.best ? ", your best yet." : "."}`),
      () => setSaveNote("Couldn't post this run."),
    );
  };

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <i className="brand-ball" aria-hidden="true" />
          <h1>
            Rampart <em>Rebound</em>
          </h1>
        </div>
        <div className="account">
          <AuthLoading>
            <p className="muted">Checking your pass...</p>
          </AuthLoading>
          <Unauthenticated>
            <SignIn />
          </Unauthenticated>
          <Authenticated>
            <Account />
          </Authenticated>
        </div>
      </header>

      <main className="main">
        <GameView onRunEnd={onRunEnd} saveNote={saveNote} />
        <Hall />
      </main>
    </div>
  );
}

function Hall() {
  const top = useQuery(api.scores.top);
  const stats = useQuery(api.scores.stats);
  const { isAuthenticated } = useConvexAuth();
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
        <MyRank signedIn={isAuthenticated} mine={mine} />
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

function MyRank({ signedIn, mine }: { signedIn: boolean; mine: Mine | null }) {
  if (!signedIn)
    return (
      <div className="myrank myrank-empty">
        <span className="tile-label">My rank</span>
        <p>Sign in at the top and finish a run to get a public rank.</p>
      </div>
    );
  if (!mine)
    return (
      <div className="myrank myrank-empty">
        <span className="tile-label">My rank</span>
        <p>Finish a run to get on the board.</p>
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

function SignIn() {
  const { signIn, pending, autofill } = useSignInWithUsernamePasskey(api.auth);
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="signin"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        const result = await signIn({ username });
        if (result.status !== "complete") setError(describeError(result.userError));
      }}
    >
      <label htmlFor="username" className="visually-hidden">
        Player name
      </label>
      <input
        id="username"
        type="text"
        placeholder="Player name"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        autoComplete="username webauthn"
        required
      />
      <button type="submit" className="btn">
        {pending ? "Signing in..." : "Sign in with a passkey"}
      </button>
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

function Account() {
  const me = useQuery(api.users.me);
  const { signOut } = useAuthActions();
  return (
    <div className="signed-in">
      <span>
        Playing as <em>{me?.username ?? "..."}</em>
      </span>
      <button type="button" className="btn btn-quiet" onClick={() => void signOut()}>
        Sign out
      </button>
    </div>
  );
}
