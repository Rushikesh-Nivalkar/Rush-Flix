import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import PhoneSetupPage from "./pages/PhoneSetupPage";
import "./styles/global.css";
import "./styles/tv.css";
import "./styles/phone.css"; // upright phones only (html[data-layout="portrait"])

import { startStableHeight } from "./utils/stableHeight";
import { startLayout } from "./utils/layout";

const isPhoneSetup = new URLSearchParams(window.location.search).get("setup") === "phone";
if (!isPhoneSetup) {
  startStableHeight();
  startLayout();
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {isPhoneSetup ? <PhoneSetupPage /> : <App />}
  </React.StrictMode>,
);
