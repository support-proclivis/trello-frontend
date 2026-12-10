import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import { ActionFeedbackProvider } from "./components/ActionFeedback.jsx";
import { initializeTheme } from "./theme.js";
import "./styles.css";

initializeTheme();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <ActionFeedbackProvider>
        <App />
      </ActionFeedbackProvider>
    </BrowserRouter>
  </React.StrictMode>
);
