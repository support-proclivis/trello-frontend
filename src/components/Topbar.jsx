import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api, setToken } from "../api";
import { sortAlphabetically } from "../sorting.js";
import { getThemePreference, setThemePreference } from "../theme.js";

export default function Topbar({ user, extra }) {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [theme, setTheme] = useState(getThemePreference);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const menuButton = useRef(null);

  useEffect(() => setMenuOpen(false), [pathname]);

  function changeTheme(event) {
    const selectedTheme = event.target.value;
    setTheme(selectedTheme);
    setThemePreference(selectedTheme);
  }

  async function logout() {
    try { await api("/api/auth/logout", { method: "POST" }); } catch {}
    setToken(null);
    nav("/login", { replace: true });
  }
  const initials = ((user?.first_name?.[0] || user?.username?.[0] || "U") + (user?.last_name?.[0] || "")).toUpperCase();
  return (
    <header className="topbar" onKeyDown={(event) => {
      if (event.key === "Escape" && menuOpen) {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    }}>
      <Link to="/" className="brand">
        <div className="logo">B</div>
        Boardly
      </Link>
      <button
        type="button" className="btn ghost topbar-menu" ref={menuButton}
        aria-controls={menuId} aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
      >
        Menu
      </button>
      <div id={menuId} className="top-actions" data-open={menuOpen}>
        {extra}
        <select
          className="search theme-select"
          aria-label="Color theme"
          title="Color theme"
          value={theme}
          onChange={changeTheme}
        >
          {sortAlphabetically([
            { value: "system", label: "System" },
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ], (option) => option.label).map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        <Link className="nav-link" to="/">Boards</Link>
        <Link className="nav-link" to="/profile">{user?.first_name || user?.username}</Link>
        <div className="avatar" title={user?.email}>{initials}</div>
        <button className="btn ghost small" onClick={logout}>Logout</button>
      </div>
    </header>
  );
}
