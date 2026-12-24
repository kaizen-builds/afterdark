# Afterdark

**Hide your stop-loss from everyone.**

![Afterdark](web/public/og.png)

A stop-loss sells your coin if the price drops too far. On a public blockchain, others can see it and push the
price down to hit it. Afterdark encrypts your price, your amount and the order type in your browser with
[Zama FHE](https://docs.zama.org/protocol). The contract compares them with the Chainlink price
without opening them.

BNB Chain testnet only. Test money only. Unaudited.

## How it works

1. **Set your price.** `place` stores your price, amount and order type encrypted, and locks your coins.
2. **It is checked in secret.** When Chainlink has a new price, anyone can call `check`. The contract computes
   `select(hit, size, 0)` on encrypted values.
3. **It sells for you.** Zama's network decrypts that single number. `0` means not yet. Anything else is the amount,
   and `resolve` sells it on PancakeSwap. The dollars go back to the owner as a private balance.

The encrypted price itself is never sent for public decryption.

## What is private and what is not

| | Waiting | After it sells |
| --- | --- | --- |
| Your price | Encrypted | Encrypted. Anyone can tell it was between the last two checks |
| Your amount | Encrypted | Public |
| Stop-loss or take-profit | Encrypted | Encrypted, but often easy to guess |
| Dollars received | | Public |
| Address, coin, that an order exists | Public | Public |

Coins are visible when you first move them into the private balance. A small number of users makes guessing easier.

## Contracts on BNB Chain testnet

| Coin | Afterdark |
| --- | --- |
| BTC | [`0xb8435e568dc7d6048f7f795b23bd90b16eaf9b6f`](https://testnet.bscscan.com/address/0xb8435e568dc7d6048f7f795b23bd90b16eaf9b6f) |
| BNB | [`0x44daad848449abbf977ee372001180e4ac4cc120`](https://testnet.bscscan.com/address/0x44daad848449abbf977ee372001180e4ac4cc120) |
| ETH | [`0x2dd9c1dfc887f4faf947fb1d2c24ee45ca8f64ef`](https://testnet.bscscan.com/address/0x2dd9c1dfc887f4faf947fb1d2c24ee45ca8f64ef) |

There is no owner, no pause and no upgrade. The other addresses are in
[`contracts/deployments/bsc-testnet.json`](contracts/deployments/bsc-testnet.json).

## Proof

For each coin we placed two orders. One had to wait and one had to sell. A second wallet ran the checks,
then tried to decrypt the hidden prices and was refused.

| Coin | Had to wait | Had to sell | Check to sale |
| --- | --- | --- | --- |
| BTC | [waited](https://testnet.bscscan.com/tx/0x1a8a890f55208b98aef270150fd93c9b6d4c8a5510f094521f3cc2fef8b49e4b) | [sold 0.5 for $22,908.76](https://testnet.bscscan.com/tx/0x4dc8fea2eea98a2602539582ffc2ef7382620c42ec48e7764a7224deca926250) | 9.1 s |
| BNB | [waited](https://testnet.bscscan.com/tx/0xf89a25775d4c16f5c3fb5046f0b5a2e1b8e6796b0cbba2917304fa12a4ee4217) | [sold 0.5 for $226.31](https://testnet.bscscan.com/tx/0x9b2b9943474f73f8055b525d79157e2fe0c7d56ade2968398b77d2dcbd890961) | 9.2 s |
| ETH | [waited](https://testnet.bscscan.com/tx/0x1fb9911e5c696fc4607fc570806d2062e4851f189ebf7fb99fb9ec42888789db) | [sold 0.5 for $762.82](https://testnet.bscscan.com/tx/0x657f11d57b8d3d0dba3efcc03cfafd75cbddc3829da88e6fdd2096292a25c580) | 9.2 s |

The selling orders had their stop set 4% above the market, so they sold at once. They do not show a real
crash. Every step is in `contracts/deployments/order-run-*.json`.

## Limits

- Checks do not run by themselves. Someone has to press the button, in the app or by script.
- Each order is checked at most once per Chainlink price. On testnet that can be more than an hour apart.
- The test coins and the PancakeSwap pools are ours. A helper contract moves the pool to the Chainlink price before a sale.
- A sale is refused if it would pay less than 97% of the Chainlink price. The owner can retry or cancel and get the coins back.
- Zama's network holds the decryption key in pieces. You trust that network, not us.

## Run it

```
cd contracts && npm ci && npx hardhat test
cd web && npm ci && npm test && npm run dev
```

| Folder | What is in it |
| --- | --- |
| [`contracts/contracts/Afterdark.sol`](contracts/contracts/Afterdark.sol) | The order contract |
| [`contracts/test/Afterdark.ts`](contracts/test/Afterdark.ts) | Its tests |
| [`web/src/site`](web/src/site) | The website |
| [`web/src/app`](web/src/app) | The app |
| [`web/scripts`](web/scripts) | Deployment and the testnet order run |

Built for the BNB Privacy Hackathon, Zama track. Apache 2.0.
