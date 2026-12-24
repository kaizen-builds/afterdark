import { createConfig as createWagmiConfig, fallback, http } from "wagmi";
import { injected } from "wagmi/connectors/injected";
import { createConfig as createZamaConfig } from "@zama-fhe/react-sdk/wagmi";
import { bscTestnet as fheBscTestnet } from "@zama-fhe/sdk/chains";
import { web } from "@zama-fhe/sdk/web";
import { CHAIN, RPC } from "../lib/chain";

export const wagmiConfig = createWagmiConfig({
  chains: [CHAIN],
  connectors: [injected()],
  transports: { [CHAIN.id]: fallback([http(RPC), http()]) },
});
export const zamaConfig = createZamaConfig({ chains: [fheBscTestnet], wagmiConfig, relayers: { [fheBscTestnet.id]: web() } });
