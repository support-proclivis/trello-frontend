const TOKEN_KEY = "boardly_token";

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

function requestNetworkError(isWrite) {
  return new Error(isWrite
    ? "Couldn't confirm the change. Check your connection and refresh before retrying."
    : "Couldn't reach the server. Check your connection and try again.");
}

async function readResponse(read, isWrite = false) {
  try {
    return await read();
  } catch (error) {
    if (error instanceof TypeError) throw requestNetworkError(isWrite);
    throw error;
  }
}

async function request(path, options, isWrite = false) {
  if (navigator.onLine === false) throw new Error("You're offline. Check your internet connection and try again.");
  const headers = { ...(options.headers || {}) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (!(options.body instanceof FormData) && options.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  const res = await readResponse(() => fetch(`${__BOARDLY_API_ORIGIN__}${path}`, { ...options, headers }), isWrite);
  if (res.status === 401) {
    setToken(null);
    if (!window.location.pathname.startsWith("/login")) {
      window.location.href = "/login";
    }
    throw new Error("Unauthorized");
  }
  return res;
}

async function responseJson(response, isWrite = false) {
  if (response.status === 204) return {};
  try {
    return await readResponse(() => response.json(), isWrite);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    if (response.ok) throw new Error("The server returned an unexpected response.");
    return {};
  }
}

function responseError(data, fallback) {
  const detail = Array.isArray(data?.detail)
    ? data.detail.map((item) => item.msg).filter(Boolean).join(" ")
    : data?.detail;
  return new Error(typeof detail === "string" && detail ? detail : fallback);
}

export async function api(path, options = {}) {
  const isWrite = ["POST", "PUT", "PATCH", "DELETE"].includes(options.method?.toUpperCase());
  const response = await request(path, options, isWrite);
  const data = await responseJson(response, isWrite);
  if (!response.ok) throw responseError(data, "Request failed. Please try again.");
  return data;
}

export async function apiDownload(path, options = {}) {
  const response = await request(path, options);
  if (!response.ok) throw responseError(await responseJson(response), "Download failed. Please try again.");
  return readResponse(() => response.blob());
}
