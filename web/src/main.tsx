import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { createQueryClient } from "./api";
import { router } from "./router";
import { onApiError } from "./session/sign-in";
import "./styles/index.css";

// The API layer's retry policy for every query and mutation (OP-428), and the
// session's rule that any 401 sends the browser to sign in (OP-433).
const queryClient = createQueryClient({ onError: onApiError });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
