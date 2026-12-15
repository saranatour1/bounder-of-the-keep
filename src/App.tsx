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

  const onRunEnd = (run: { score: number; level: number; completed: boolean }) => {
    if (!isAuthenticated) {
      setSaveNote("Sign in beside the game to keep your scores.");
      return;
    }
    setSaveNote("Saving your run...");
    submitRun(run).then(
      (r) => setSaveNote(`Saved. This run ranks #${r.rank}${r.best ? ", your best yet." : "."}`),
      () => setSaveNote("Couldn't save this run."),
    );
  };

  return (
    <main className="page">
      <header className="masthead">
        <h1>
          Bounder <em>of the</em> Keep
        </h1>
        <p className="muted">A red ball, a stone castle, and every golden ring to find.</p>
      </header>
      <div className="layout">
        <GameView onRunEnd={onRunEnd} saveNote={saveNote} />
        <aside className="side">
          <AuthLoading>
            <p className="muted">Opening the gates...</p>
          </AuthLoading>
          <Unauthenticated>
            <SignIn />
          </Unauthenticated>
          <Authenticated>
            <Hall />
          </Authenticated>
          <Leaderboard />
        </aside>
      </div>
    </main>
  );
}

function Leaderboard() {
  const top = useQuery(api.scores.top);
  const stats = useQuery(api.scores.stats);
  return (
    <section className="card" aria-labelledby="board-title">
      <h2 id="board-title">Hall of rings</h2>
      {stats && (
        <p className="muted">
          {stats.runs} {stats.runs === 1 ? "run" : "runs"} played, averaging <em>{stats.average}</em>
        </p>
      )}
      {top === undefined ? (
        <p className="muted">Reading the rolls...</p>
      ) : top.length === 0 ? (
        <p className="muted">No runs yet. Be the first.</p>
      ) : (
        <ol className="board">
          {top.map((row) => (
            <li key={row.id}>
              <span className="board-name">{row.username}</span>
              <span className="board-meta">{row.completed ? "cleared" : `level ${row.level}`}</span>
              <em className="board-score">{row.score}</em>
            </li>
          ))}
        </ol>
      )}
    </section>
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
      className="card"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        const result = await signIn({ username });
        if (result.status !== "complete") setError(describeError(result.userError));
      }}
    >
      <h2>Sign your name</h2>
      <label htmlFor="username">Choose a name to keep your scores</label>
      <input
        id="username"
        type="text"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        autoComplete="username webauthn"
        required
      />
      <button type="submit" className="btn">{pending ? "Entering..." : "Enter with a passkey"}</button>
      <p className="muted">New names create an account. Known names sign in.</p>
      {error !== null && <p role="alert" className="error">{error}</p>}
      {autofill.lastError !== null && (
        <p role="alert" className="error">{describeError(autofill.lastError)}</p>
      )}
    </form>
  );
}

function Hall() {
  const me = useQuery(api.users.me);
  const stats = useQuery(api.scores.stats);
  const { signOut } = useAuthActions();
  return (
    <section className="card">
      <p>
        Welcome, <em>{me?.username ?? "..."}</em>.
      </p>
      {stats?.mine ? (
        <p className="muted">
          Best <em>{stats.mine.best}</em>, ranked #{stats.mine.rank} over {stats.mine.runs}{" "}
          {stats.mine.runs === 1 ? "run" : "runs"}.
        </p>
      ) : (
        <p className="muted">Finish a run and it lands in the hall.</p>
      )}
      <button type="button" className="btn btn-quiet" onClick={() => void signOut()}>
        Leave the keep
      </button>
    </section>
  );
}
