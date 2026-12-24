import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ZamaProvider } from "@zama-fhe/react-sdk";
import { WagmiProvider } from "wagmi";
import { App } from "./App";
import { wagmiConfig, zamaConfig } from "./config";
import "./app.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={new QueryClient()}>
        <ZamaProvider config={zamaConfig}><App /></ZamaProvider>
      </QueryClientProvider>
    </WagmiProvider>
  </StrictMode>,
);
