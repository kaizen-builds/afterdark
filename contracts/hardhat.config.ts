import fhevmPlugin from "@fhevm/hardhat-plugin-v3";
import hardhatToolboxViemPlugin from "@nomicfoundation/hardhat-toolbox-viem";
import { configVariable, defineConfig } from "hardhat/config";

// Based on zama-ai/fhevm-hardhat-template (Hardhat 3 + FHEVM 0.14).
// Local networks get the cleartext/mock FHEVM stack from the plugin;
// bscTestnet talks to the real Zama Protocol deployment on chain 97.
export default defineConfig({
  plugins: [hardhatToolboxViemPlugin, fhevmPlugin],
  solidity: {
    profiles: {
      default: {
        version: "0.8.27",
      },
      production: {
        version: "0.8.27",
        settings: {
          optimizer: {
            enabled: true,
            runs: 200,
          },
        },
      },
    },
  },
  networks: {
    hardhatMainnet: {
      type: "edr-simulated",
      chainType: "l1",
    },
    localhost: {
      type: "http",
      chainType: "l1",
      chainId: 31337,
      url: "http://127.0.0.1:8545",
    },
    bscTestnet: {
      type: "http",
      chainType: "l1",
      chainId: 97,
      // Defaults to a public RPC; override with the BSC_TESTNET_RPC_URL
      // Hardhat config variable. The private key is read from the Hardhat
      // keystore (`npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY`),
      // never from a committed file.
      url: process.env.BSC_TESTNET_RPC_URL ?? "https://data-seed-prebsc-1-s1.bnbchain.org:8545",
      accounts: [configVariable("BSC_TESTNET_PRIVATE_KEY")],
    },
  },
});
