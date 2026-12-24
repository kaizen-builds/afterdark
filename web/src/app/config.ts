import { createConfig as createWagmiConfig, fallback, http, type Connector, type CreateConnectorFn } from "wagmi";
import { injected } from "wagmi/connectors/injected";
import { metaMask } from "wagmi/connectors/metaMask";
import { createConfig as createZamaConfig } from "@zama-fhe/react-sdk/wagmi";
import { bscTestnet as fheBscTestnet } from "@zama-fhe/sdk/chains";
import { web } from "@zama-fhe/sdk/web";
import { numberToHex } from "viem";
import { CHAIN, RPC } from "../lib/chain";

const NAME = "Afterdark", HERE = window.location.origin;
export const onPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
// The MetaMask phone app, over MetaMask's own connection. The extension keeps its own row in the list, so this one
// has no rdns (that is what would replace the extension). On a computer we draw the code ourselves. On a phone
// MetaMask has to open by itself for every request, and showInstallModal would stop that.
// wagmi drops the setting that turns MetaMask's usage tracking off, so we make the client here.
const metaMaskPhone: CreateConnectorFn = (config) => {
  let client: ReturnType<typeof import("@metamask/connect-evm").createEVMClient> | undefined;
  const base = metaMask()(config);
  return {
    ...base, rdns: undefined,
    getInstance() {
      return client ??= import("@metamask/connect-evm").then(({ createEVMClient }) => createEVMClient({
        dapp: { name: NAME, url: HERE, iconUrl: `${HERE}/icon.png` }, api: { supportedNetworks: { [numberToHex(CHAIN.id)]: RPC } },
        ui: { headless: true, preferExtension: onPhone, showInstallModal: !onPhone }, analytics: { enabled: false }, skipAutoAnnounce: true,
        eventHandlers: {
          accountsChanged: base.onAccountsChanged.bind(this), chainChanged: base.onChainChanged.bind(this), connect: base.onConnect!.bind(this),
          disconnect: base.onDisconnect.bind(this), displayUri: base.onDisplayUri.bind(this),
        },
      })).catch((e) => { client = undefined; throw e; });
    },
  } as typeof base;
};
const again = (() => { try { return !!localStorage.getItem("wagmi.recentConnectorId")?.includes("metaMaskSDK"); } catch { return false; } })();

// Wallets in the browser announce themselves with their own name and picture, and wagmi lists them.
export const wagmiConfig = createWagmiConfig({
  chains: [CHAIN],
  connectors: again ? [injected(), metaMaskPhone] : [injected()],
  transports: { [CHAIN.id]: fallback([http(RPC), http()]) },
});
let made: Connector | undefined;
/** The MetaMask phone connector. Its code loads only when someone picks it, or used it last time. */
export const metaMaskApp = (): Connector =>
  (made ??= wagmiConfig.connectors.find((c) => c.id === "metaMaskSDK") ?? wagmiConfig._internal.connectors.setup(metaMaskPhone));

export const zamaConfig = createZamaConfig({ chains: [fheBscTestnet], wagmiConfig, relayers: { [fheBscTestnet.id]: web() } });
