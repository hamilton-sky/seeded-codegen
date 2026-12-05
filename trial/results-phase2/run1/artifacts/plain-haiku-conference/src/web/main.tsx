import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "./App.tsx";
import { ThemeModeProvider } from "./theme.tsx";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  // Mutations here are refused or applied by the server; a retry would repeat a refusal.
  // (retry stays off by default for mutations.)
});

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <ThemeModeProvider>
      <BrowserRouter basename="/ui">
        <App />
      </BrowserRouter>
    </ThemeModeProvider>
  </QueryClientProvider>,
);
