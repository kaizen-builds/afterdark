# Afterdark

A stop-loss nobody can see. Not even us.

The trigger price, the size and the side of your order are encrypted in your browser with
[Zama FHE](https://docs.zama.org/protocol). The contract compares them with the public price without
ever opening them. BNB Chain testnet only, test money only, unaudited.

Work in progress. The contract is live on testnet and one full order has run end to end:
see [`contracts/deployments/order-run.json`](contracts/deployments/order-run.json).

```
cd contracts && npm ci && npx hardhat test
```
