import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import { api, getToken } from "./api";
import Login from "./pages/Login.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import BoardPage from "./pages/BoardPage.jsx";
import Profile from "./pages/Profile.jsx";
import Members from "./pages/Members.jsx";
import InviteAccept from "./pages/InviteAccept.jsx";
import MemberPerformance from "./pages/MemberPerformance.jsx";

function Protected({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const loc = useLocation();

  useEffect(() => {
    if (!getToken()) {
      setReady(true);
      return;
    }
    let active = true;
    setError("");
    api("/api/auth/me")
      .then((result) => { if (active) setUser(result); })
      .catch((failure) => { if (active) setError(failure.message); })
      .finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [loc.pathname, retry]);

  if (!ready) return <div className="page">Loading...</div>;
  if (!getToken()) return <Navigate to="/login" replace />;
  if (!user && error) return (
    <div className="page">
      <p role="alert">{error}</p>
      <button className="btn" onClick={() => { setReady(false); setRetry((count) => count + 1); }}>Try again</button>
    </div>
  );
  return children({ user, setUser });
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/invite/:token" element={<InviteAccept />} />
      <Route
        path="/"
        element={
          <Protected>
            {(ctx) => <Dashboard {...ctx} />}
          </Protected>
        }
      />
      <Route
        path="/board/:id"
        element={
          <Protected>
            {(ctx) => <BoardPage {...ctx} />}
          </Protected>
        }
      />
      <Route
        path="/board/:id/archived"
        element={
          <Protected>
            {(ctx) => <BoardPage key="archived-board" {...ctx} archivedView />}
          </Protected>
        }
      />
      <Route
        path="/profile"
        element={
          <Protected>
            {(ctx) => <Profile {...ctx} />}
          </Protected>
        }
      />
      <Route
        path="/workspaces/:id/members"
        element={
          <Protected>
            {(ctx) => <Members {...ctx} />}
          </Protected>
        }
      />
      <Route
        path="/member-performance"
        element={
          <Protected>
            {(ctx) => <MemberPerformance {...ctx} />}
          </Protected>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
