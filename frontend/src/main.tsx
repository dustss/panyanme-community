import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import { AuthProvider } from "./auth/AuthContext";
import { AuthSessionSync } from "./auth/AuthSessionSync";
import { GymProvider } from "./context/GymContext";
import { CosmeticUnlockHost } from "./components/CosmeticUnlockHost";
import { XpToastHost } from "./components/XpToastHost";
import { detectWechatMiniProgram } from "./utils/wechatEnv";
import "./index.css";

void detectWechatMiniProgram();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <AuthSessionSync />
          <GymProvider>
            <XpToastHost />
            <CosmeticUnlockHost />
            <App />
          </GymProvider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>
);
