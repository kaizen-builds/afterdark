import { createConfig as createWagmiConfig, fallback, http, type Connector } from "wagmi";
import { injected } from "wagmi/connectors/injected";
import { walletConnect } from "wagmi/connectors/walletConnect";
import { createConfig as createZamaConfig } from "@zama-fhe/react-sdk/wagmi";
import { bscTestnet as fheBscTestnet } from "@zama-fhe/sdk/chains";
import { web } from "@zama-fhe/sdk/web";
import { CHAIN, RPC } from "../lib/chain";

// Wallets on a phone connect through WalletConnect. Its code is large, so it loads only when someone
// asks for it, or when they used it last time. The project id is public. It is not a secret.
const PROJECT = "b68299cc7e7cc55417612e56495edd5b";
const phone = walletConnect({
  projectId: PROJECT, showQrModal: false,
  metadata: { name: "Afterdark", description: "A stop-loss and a take-profit, hidden until it sells. BNB Chain testnet.", url: window.location.origin, icons: [`${window.location.origin}/icon.png`] },
});
const again = (() => { try { return !!localStorage.getItem("wagmi.recentConnectorId")?.includes("walletConnect"); } catch { return false; } })();

// Wallets in the browser announce themselves with their own name and picture, and wagmi lists them.
export const wagmiConfig = createWagmiConfig({
  chains: [CHAIN],
  connectors: again ? [injected(), phone] : [injected()],
  transports: { [CHAIN.id]: fallback([http(RPC), http()]) },
});
let made: Connector | undefined;
/** The WalletConnect connector, set up the first time it is needed. */
export const phoneWallet = (): Connector =>
  (made ??= wagmiConfig.connectors.find((c) => c.id === "walletConnect") ?? wagmiConfig._internal.connectors.setup(phone));

export const zamaConfig = createZamaConfig({ chains: [fheBscTestnet], wagmiConfig, relayers: { [fheBscTestnet.id]: web() } });
