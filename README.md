# Afterdark

[![CI](https://github.com/kaizen-builds/afterdark/actions/workflows/ci.yml/badge.svg)](https://github.com/kaizen-builds/afterdark/actions/workflows/ci.yml)
[![Sourcify](https://img.shields.io/badge/Sourcify-15%2F15%20verified-08773f)](#contracts)
[![tests](https://img.shields.io/badge/tests-63%20passing-08773f)](#run-it-yourself)
[![verify](https://img.shields.io/badge/npm%20run%20verify-140%2F140%20checks-08773f)](#check-it-yourself)
[![live](https://img.shields.io/badge/live-BNB%20Chain%20testnet-0a0a0a)](https://afterdark-trade.vercel.app)

**A stop-loss and a take-profit in one order. Both prices stay encrypted, even after it sells.**

> **You go to bed holding 0.5 BTC.** Before you sleep you set two prices: sell if it falls to $47,800, sell if it
> rises to $51,300. On a public blockchain, everyone can read both while you sleep. Someone can push the price down to
> $47,800, take your coins cheap, and let it rise again. With Afterdark, they see that you have an order. They cannot
> see either price, or how much you hold in it.

**People have tried it with a public price.** In March 2025 anyone could see a trader's $521 million Bitcoin short on
Hyperliquid, and the price that would wipe it out. Another trader
[called a group together on X to push Bitcoin there](https://decrypt.co/310220/crypto-traders-hunting-521-million-bitcoin-whale).
It did not work, and the trader [closed with a profit](https://decrypt.co/310477/bitcoin-whale-dumps-521-million-short-melania).
That was a liquidation price, not a stop-loss, but the lesson is the same: a price everyone can read is a target.

The first price is a stop-loss. The second is a take-profit. Afterdark encrypts both prices and the amount in
your browser with [Zama FHE](https://docs.zama.org/protocol). The contract compares them with Chainlink's price while
they stay encrypted. The first check that finds the market at one of them sells the coins, and you receive cUSDC, a
private dollar balance.

We cannot read your order either. The key is split between 13 operators in Zama's network, and you trust them not to
join up.

**[Site](https://afterdark-trade.vercel.app/)** · **[Open the app](https://afterdark-trade.vercel.app/app/)** · [See it sell in about a minute](#see-it-sell-in-about-a-minute) · [Check it yourself](#check-it-yourself) · [Limits](#limits) · [Path to mainnet](#path-to-mainnet)

![The Afterdark app: the market, the ticket and what everyone else sees](docs/app.png)

BNB Chain testnet only. Test money only. Unaudited. It is for traders who want a stop-loss but do not want others to
see it and push the price to it.

## What Afterdark does

- **Both prices in one order, both hidden.** Use only one, and the other is still sent, as an encrypted value that
  never sells. Nobody can tell.
- **The contract decides, blind.** It works out "sell this much, or nothing" on encrypted numbers. Only that one number
  is ever opened. The two prices are never sent for public decryption, not even after the sale.
- **The price is signed by Chainlink's own nodes,** new about once a minute, and the contract checks the signatures.
  [The price](#the-price).
- **You decide who else can read it.** **Share** lets one wallet read all your orders for one coin until a date you pick.
  You can stop it earlier. [Who can read an order](#who-can-read-an-order).
- **Nobody is in charge.** There is no owner, no pause and no upgrade. Anyone can check any order. Only its owner can
  cancel it.

## Measured

| What | Measured |
| --- | --- |
| Check to sale | **7.5 to 10.2 s** over 6 sales on testnet |
| New Chainlink price | about every **66 s** on its main BNB Chain feeds, over 60 readings of BTC and of ETH |
| Signatures needed for a price | **6** of Chainlink's 16 nodes, checked on chain for about 100,000 gas |
| A stranger reading a hidden price or a waiting amount | **refused**, 15 of 15 tries |
| Contracts verified on Sourcify | **15 of 15** |
| Tests | **63**: 35 for the contracts, 28 for the web code |
| `npm run verify`, no key needed | **140 checks**, all passing on 29 Dec 2026 |

## Try it

You never deposit real money.

1. Open [the app](https://afterdark-trade.vercel.app/app/) and connect a wallet.
2. Get a little test BNB for fees if you have none, from the [BNB testnet faucet](https://www.bnbchain.org/en/testnet-faucet).
3. Get free test coins in the app, and hide your sell price.
4. Wait for a check. If BTC falls to your stop-loss, or rises to your take-profit, Afterdark sells your test BTC. There
   is no sell button later.
5. You receive cUSDC. Press **Withdraw** to turn it into plain test USDC, if you want.

Until it sells, **Cancel** gives your test coins back. The one exception is while a check is running, usually a few
seconds.

### See it sell in about a minute

A normal order can wait for hours, because the market has to reach your price. To see a sale now, do steps 1 to 3, with
one change:

1. Set the **Stop-loss** about 1% **above** the market price. The price is already below it, so the order is ready to
   sell. Leave the take-profit as it is.
2. Press **Place hidden order**. Your first order asks your wallet to confirm up to three times.
3. Under **My orders**, press **Check price**. Your wallet asks twice: once to compare the encrypted numbers, once to
   sell.

This shows the whole path, not a real market move. For that, see [the two orders under Proof](#proof).

## Check it yourself

1. Open [the app](https://afterdark-trade.vercel.app/app/), choose **All orders**, and try to read a waiting one. That is all the public gets.
2. Open any sale in [Proof](#proof) on BscScan.
3. Run the check. It reads the contracts, every transaction below and Chainlink's live price from public servers:

```
cd web && npm ci && npm run verify
```

## For the judges

| Question | Where to look |
| --- | --- |
| Does it need FHE? | The contract has to compare two secret prices with a public one and sell the right amount without learning either. [`check` in `Afterdark.sol`](contracts/contracts/Afterdark.sol) |
| What breaks if the data is public? | The protection itself: others could push the price to your stop-loss. [The last column here](#what-is-private-and-what-is-not) |
| Is the Zama SDK really used? | Encryption, private reading and the signed answer all go through it. [Where the Zama SDK is used](#where-the-zama-sdk-is-used) |
| Does it work on BNB Chain? | Three coins, and eight sales on PancakeSwap testnet that you can open. [Proof](#proof) |
| Can the price be faked? | Change one digit and it is refused. [`SignedPrice.sol`](contracts/contracts/SignedPrice.sol) and [its tests](contracts/test/SignedPrice.ts), which use real Chainlink prices |
| Which price decides a sale? | Only Chainlink's signed price. The chart shows Binance's, only to look at. [The price](#the-price) |
| What if the checker goes offline? | Anyone can do its job from the app or a script. It has no special rights, and `check` and `resolve` are open to everyone. Until someone checks, nothing sells and the owner can cancel. [The checker](#the-checker) |
| Does it sell at exactly the price you set? | No. Your price decides when, not how much. A sale under 97% of the market is refused, and the owner can retry or cancel. [Limits](#limits) |
| Who can decrypt an order? | Its owner, and anyone the owner shares it with. [Who can read an order](#who-can-read-an-order) |
| What leaks? | [What is private and what is not](#what-is-private-and-what-is-not) and [Limits](#limits) |

## How it works

```mermaid
flowchart TD
    A["You set two prices<br/>and an amount"] -->|encrypted in your browser| B["Afterdark holds the order<br/>and cannot read it"]
    P["Chainlink signs<br/>the market price"] --> C
    B --> C["Blind check:<br/>is either price reached?"]
    C --> Z["Zama's network<br/>opens one number"]
    Z -->|"0: not yet"| B
    Z -->|"reached: the amount"| S["Sold on PancakeSwap"]
    S --> D["You receive cUSDC,<br/>a private dollar balance"]
    classDef hidden fill:#0a0a0a,stroke:#8c8c8c,color:#ffffff
    classDef open fill:#ffffff,stroke:#8c8c8c,color:#0a0a0a
    class B,C,D hidden
    class A,P,Z,S open
```

Black boxes work with encrypted numbers. If a price is reached, the amount becomes public at the sale. The two prices
never do.

1. **Set your prices.** `place` stores a stop-loss price, a take-profit price and an amount, all encrypted, and
   locks your coins.
2. **It is checked in secret.** Anyone can bring Chainlink's newest signed price and check orders against it. The
   contract computes `select(or(stop reached, profit reached), amount, 0)` on encrypted values.
3. **It sells for you.** Zama's network decrypts that single number. `0` means not yet. Anything else is the amount,
   and `resolve` sells it on PancakeSwap. The owner receives cUSDC,
   a private dollar balance.
4. **You take it out.** `Withdraw` in the app turns cUSDC into plain test USDC in your wallet, in two transactions.
   That amount is public.

Connect a wallet from your browser, or the MetaMask app on your phone. On a computer the app scans a code. On a phone it
opens by itself. This uses [MetaMask Connect](web/public/notice.txt), with its usage tracking turned off, and its files
load only when you ask for it. For any other phone wallet, open the page in the browser inside that wallet.

### Where the Zama SDK is used

| Step | Call | File |
| --- | --- | --- |
| Encrypt the two prices and the amount in the browser | `sdk.encrypt` | [`web/src/app/Ticket.tsx`](web/src/app/Ticket.tsx) |
| Let only the owner read their orders and balance | `sdk.permits.grantPermit`, `sdk.decryption.decryptValues` | [`web/src/app/use.tsx`](web/src/app/use.tsx) |
| Let one other wallet read your orders for one coin, and stop it | `sdk.delegations.delegateDecryption`, `revokeDelegation` | [`web/src/app/Share.tsx`](web/src/app/Share.tsx) |
| Read orders someone shared with you | `sdk.permits.grantDelegationPermit`, `sdk.decryption.delegatedDecryptValues` | [`web/src/app/use.tsx`](web/src/app/use.tsx) |
| Get the signed answer to a check: wait or sell | `sdk.decryption.decryptPublicValues` | [`web/src/app/Orders.tsx`](web/src/app/Orders.tsx) |
| Withdraw cUSDC as plain test USDC, and finish one that was interrupted | `unshieldAll`, `getPendingUnshield`, `resumeUnshield` | [`web/src/app/Orders.tsx`](web/src/app/Orders.tsx) |
| The same steps in the scripts | `@zama-fhe/sdk` for Node | [`web/scripts`](web/scripts) |

The contract uses `@fhevm/solidity` for the comparison and OpenZeppelin's ERC-7984 for private balances.

### What is private and what is not

| | Waiting | After it sells | If it were public while it waits |
| --- | --- | --- | --- |
| Stop-loss price | Encrypted | Encrypted. If it was reached, anyone can tell it was between the last two checks | Someone could push the price down to it and buy your coins cheap |
| Take-profit price | Encrypted | Encrypted. The same applies | Someone could sell just below it, so the price turns back before it reaches you |
| Your amount | Encrypted | Public | Everyone would know how big a sale is coming, and could trade ahead of it |
| Whether you set one price or both | Encrypted | Encrypted | Everyone would know which way to push |
| Which price was reached | | Often easy to guess from the market | |
| Dollars received | | Public | |
| Wallet address, coin, time it was placed | Public | Public | It is public |

The last column is why Afterdark needs encryption. If the prices were public, a hidden order would be a normal order.

Coins are visible when you first move them into the private balance. A small number of users makes guessing easier.

### Who can read an order

| | Everyone | Our checker | You | A wallet you share with |
| --- | --- | --- | --- | --- |
| Stop-loss and take-profit | No | No | Yes | Yes, until the end date |
| Amount, while it waits | No | No | Yes | Yes, until the end date |
| Amount, once a price is reached | Yes | Yes | Yes | Yes |
| Dollars from one sale | Yes | Yes | Yes | Yes |
| Your total cUSDC balance | No | No | Yes | No |
| Your orders for another coin | No | No | Yes | No, unless you share that coin too |
| Wallet, coin, time, and who you shared with | Yes | Yes | Yes | Yes |
| Can cancel the order or move the coins | No | No | Yes, cancel | No |

- **You.** You sign once in your wallet, for free, and Zama opens your own numbers for you.
- **Anyone you share with.** Press **Share** under My orders, enter their wallet address and pick an end date. They open
  your link, sign once and see both prices and the amount. They cannot move your coins or cancel an order.
- **Nobody else,** unless enough of Zama's 13 operators joined up. We have no special access.

Zama gives this permission for a whole contract, not for one order. So a viewer sees **all your orders for that coin, old
and new**, until the end date. Your other coins and your cUSDC balance stay closed to them. Everyone can see that you gave
an address access, but not your numbers. Stopping works for the future only: what someone has already read, they know. The app
remembers in your browser who you shared with. On another device, enter the address again to see it and stop it.

We tried it with two of our own test wallets. The viewer was refused before, and Zama opened the numbers 8 seconds after
the [owner shared them](https://testnet.bscscan.com/tx/0x26ff4579cec0a1200ff7d90e6fa83307c847d0bc917657d9aedd033adcb1ff45). Orders for another coin and the cUSDC balance were refused. After the owner
[stopped sharing](https://testnet.bscscan.com/tx/0x3fceed3138bd3c393ba7a73093c0e3be9e95e8f044f5df1fa3b7e7802b5b1084), the viewer was refused again. Every step is in
[`share-run-btc.json`](contracts/deployments/share-run-btc.json).

## The price

Chainlink updates its testnet feeds rarely, sometimes more than an hour apart. Its main BNB Chain feeds update about
once a minute, and its nodes sign every price. [`SignedPrice.sol`](contracts/contracts/SignedPrice.sol) brings those
prices to testnet:

- Anyone can bring the newest signed price. The app and the checker do it in the same transaction as the check.
- The contract checks that 6 of the 16 nodes signed that exact price for that exact coin, the way Chainlink's own
  contract does.
- It never goes back to an older price. If the testnet feed is newer, that one is used.

The node list was read from prices that Chainlink's own contract accepted
([`chainlink-nodes.mjs`](web/scripts/chainlink-nodes.mjs)). It is fixed. If Chainlink changes its nodes, the testnet
feed takes over until we deploy again. We only read the main network and send nothing there. This is our own bridge for
testnet, not a Chainlink product.

The number that moves every second and the candles in the app are Binance's public prices. Where Binance is blocked, the
same charts are drawn from Chainlink's past prices. They are only shown. They never decide a sale.

## Proof

For each coin we placed three orders, each with a hidden stop-loss and a hidden take-profit. A second wallet
ran the checks, then tried to decrypt the hidden numbers and was refused. All coins and dollars in this table are test
money.

| Coin | No price reached | Stop-loss reached | Take-profit reached | Check to sale |
| --- | --- | --- | --- | --- |
| BTC | [waited](https://testnet.bscscan.com/tx/0x0c178d2c6cf990b63f61f957774aab800531d8572f9d474e3500b4c9f32c8d4e) | [sold 0.5 for $23,015.45](https://testnet.bscscan.com/tx/0x0e31d0a140b38734ffc2198c0aceeb2f613c9b93c92c84293bddf1a694671515) | [sold 0.25 for $11,632.33](https://testnet.bscscan.com/tx/0x0e31a33f6716d35ddef4924dedc4f0f1a35c3e333b92af914af173ad4cb42ebc) | 10 s, 9.8 s |
| BNB | [waited](https://testnet.bscscan.com/tx/0x5c63e80ccd11a6a4bff2d5b8fa09b92ea166d1b9f5512a3224eddcd71c4ff89a) | [sold 0.5 for $225.75](https://testnet.bscscan.com/tx/0x54d8b7f4bb2ff1318887f6ebdaeb41830a3811a22b56fa1bc81e07f0920630a5) | [sold 0.25 for $112.89](https://testnet.bscscan.com/tx/0x73fd9c0cf5d10a33d22e5d37915e41b41df1674a87548eaaf83ab4bbdd275e33) | 10.2 s, 10 s |
| ETH | [waited](https://testnet.bscscan.com/tx/0xcaf860ce3e6f86efc2f7b46429ee51f199a7d7bff4e02fdaa79957f25d46a17f) | [sold 0.5 for $761.22](https://testnet.bscscan.com/tx/0xce74c0e9d5bb306ec9046a1f1051d990ba5089a8aa96332dcf5115b2b3016ff0) | [sold 0.25 for $380.75](https://testnet.bscscan.com/tx/0xb088387b9dc7e0ea6793e62a0b62249d65e1fbfa9378b6b59de18ce1b22fcf95) | 7.5 s, 10.2 s |

The selling orders were set 4% past the market, so one price was already reached when they were placed. They do
not show a real market move. Every step is in [`contracts/deployments`](contracts/deployments).

**Two orders sold on a real market move.** They were our own test orders. They were checked and had to wait, and on
25 Dec 2026 the price rose. The checker sold both in a scheduled run that nobody started by hand:

| Order | Not reached | Sold |
| --- | --- | --- |
| ETH #3 | [24 Dec, 04:48 UTC](https://testnet.bscscan.com/tx/0x3fcd1eb67581234c65fbcee3a228acfdbe5d61972431ef79a64967627d72fe30) | [25 Dec, 09:30 UTC, 2 for $3,175.06](https://testnet.bscscan.com/tx/0xc8dc7b279ca5ef251e0a976a7401efa79f6b40bfef0c52ffd0e4fe8e1586351b) |
| BTC #6 | [25 Dec, 02:31 UTC](https://testnet.bscscan.com/tx/0xcffe53fffc12e55a9da5b00ba91f2a2e045478e4c691586e1934b7c5a4b3536f) | [25 Dec, 09:50 UTC, 0.1 for $5,008.45](https://testnet.bscscan.com/tx/0xde41468b5c3fad224fa8f284d6b6326fbab25dbeacd984d6f274725ff212c78e) |

## The checker

`npm run checker` in `web` checks every waiting order that a new high or low could reach, brings back Zama's answer,
and sells what was reached. It uses only functions anyone may call, so its wallet has no special rights and holds only
test BNB for fees. In one run it [sold the one order that was reached](https://testnet.bscscan.com/tx/0xf0e95974514ac07b6aff54f16e1717ddfcb39c511c7fd7df6527e47939decbdf) 14 seconds after it started, and
left the others waiting.

[`checker.yml`](.github/workflows/checker.yml) runs it on GitHub. Each run looks every half minute for 25 minutes.
In one run it [sold an order for 1 test ETH](https://testnet.bscscan.com/tx/0x1eb8de7fc309aa9cc28321b99949307c9a9115d93df987ad748b36b82ff98023) 16 seconds after the order was
placed. The stop-loss of that order was set above the market on purpose.

**There are long gaps.** The runs are planned twice an hour, but GitHub starts far fewer. From 25 to 29 Dec 2026 it
started 3 to 5 a day, and the longest gap between two runs was 10 and a half hours. If a price is reached in a gap and
nobody presses **Check price**, the order sells late, or not at all if the price goes back. A real product needs several
checkers that never stop: see [Path to mainnet](#path-to-mainnet).

GitHub first started it on schedule on 24 Dec 2026. Zama's test network was not answering then, so that run
sold nothing. The next day a scheduled run made [the first sales nobody helped with](#proof). The sale above came from a run we started by hand.

## Contracts

| Coin | Afterdark | SignedPrice |
| --- | --- | --- |
| BTC | [`0x536ab1d028d067b94daa3ab2cf18acff3a15e179`](https://testnet.bscscan.com/address/0x536ab1d028d067b94daa3ab2cf18acff3a15e179) | [`0x9866d0bae8fc221b1c8af2cc3fc1b3f873a2cfb6`](https://testnet.bscscan.com/address/0x9866d0bae8fc221b1c8af2cc3fc1b3f873a2cfb6) |
| BNB | [`0xdec1a9eb47ab01549158b2e490ba5b9f1a9bcd73`](https://testnet.bscscan.com/address/0xdec1a9eb47ab01549158b2e490ba5b9f1a9bcd73) | [`0x7503ad1241b0babd53392f729611c78d6ca76d91`](https://testnet.bscscan.com/address/0x7503ad1241b0babd53392f729611c78d6ca76d91) |
| ETH | [`0x74562d104a480ece2f44702f1c51732b2a808604`](https://testnet.bscscan.com/address/0x74562d104a480ece2f44702f1c51732b2a808604) | [`0xfbbc28acc42a025f7ec02dcbbae3cbc1747a7c9f`](https://testnet.bscscan.com/address/0xfbbc28acc42a025f7ec02dcbbae3cbc1747a7c9f) |

All 15 contracts are verified on [Sourcify](https://sourcify.dev). The full list is in
[`bsc-testnet.json`](contracts/deployments/bsc-testnet.json).

## Limits

- An order sells only after a check. Between checks, a price can come and go unseen. Our checker can be away for hours:
  [The checker](#the-checker).
- Each order is checked at most once per Chainlink price, so about once a minute at best. A second check before the next
  price is refused.
- A sale can come late, and at a different price than the one you set. It is refused if it would pay less than 97% of
  the newest price the contract has. The owner can retry, or cancel and get the coins back.
- A new price normally comes about once a minute, but the contract accepts one up to 3 hours old. That is loose on purpose, because the testnet backup can be slow.
- Once a check finds your price, the amount becomes public, a few seconds before the sale. A bot could then trade around
  the sale and make the price worse. The contract refuses a sale below 97% of the market price, so the loss is limited, but not zero.
- The test BTC, BNB, ETH and the PancakeSwap pools are ours. The USDC and cUSDC are Zama's test versions. None of it is
  worth anything. A helper contract moves the pool to Chainlink's price before a sale.
- The test pools are small, so the app takes at most 0.6 BTC, 50 BNB or 15 ETH per order. The contract has no such
  limit: a bigger order would be refused at the sale, and its owner could cancel it.
- Zama's network holds the decryption key in pieces, with 13 operators. The contract accepts an answer signed by 7 of
  them. If enough of them worked together they could read an order. You trust them, not us.
- An order cannot be cancelled while a check is waiting for Zama's answer. That is usually seconds. If Zama's network
  stops, as its testnet did for hours on 24 Dec 2026, the order waits until it is back, and there is no time limit in
  the contract. If it never came back, the coins would stay locked.

## Path to mainnet

Nothing here is ready for real money yet. This is what has to change, in order:

| Part | Today, on testnet | On mainnet |
| --- | --- | --- |
| Coins | Test BTC, BNB and ETH that we made | BTCB, WBNB and ETH on BNB Chain, shielded the same way |
| Price | Our bridge brings Chainlink's signed prices over | Chainlink's own mainnet feeds, read directly. No bridge, and a much shorter limit than 3 hours |
| Amount at the sale | Public once a check finds your price, because PancakeSwap is a public exchange | A private way to sell, so the amount is never opened. This needs a new contract, and we have not built it |
| Sale | Our own small pools, moved to the market price by a helper contract | Real PancakeSwap pools and no helper. The contract sells through one direct pair today, so it needs a way to pick a pool with enough money in it |
| Bots at the sale | The 97% floor | A tighter floor and a private route for the sale. That alone is not enough, because the amount can be read a few seconds earlier |
| Checks | One checker of ours, and anyone who presses "Check price" | Several independent checkers, paid a small fee for each check |
| A check that gets no answer | The order waits for Zama, with no time limit | A way for the owner to get out after a set time, without being paid twice if the answer comes late |
| Safety | 63 tests, no audit | An outside audit of the contracts before any real money |

**What it would cost to run.** In our testnet transactions, checking one order used about 390,000 gas, or about 620,000
when it also brought a new Chainlink price. Bringing back the answer and selling used about 882,000. At BNB Chain's
mainnet gas price on 26 Dec 2026, 0.05 gwei, with BNB at about $464, that is about one cent for a check and two cents
for a sale. Zama's own fees are not included. The checker's fee would have to cover this.

The coin, the dollar, the price feed, the exchange and the price age limit are set when the contract is deployed. The
part that hides an order stays the same. The contract has no owner and cannot be upgraded, so mainnet is a new
deployment, not a switch.

Zama [plans its BNB Chain mainnet for 2027](https://www.zama.org/post/zama-developer-program-mainnet-season-6-build-confidential-finance-on-bnb-chain).
Afterdark cannot go live before that.

## Run it yourself

```
cd contracts && npm ci && npx hardhat test     # 35 tests
cd web && npm ci && npm test                   # 28 tests
npm run dev                                    # the site and the app
npm run verify                                 # everything above, checked on chain
```

## Repository

| Path | What is there |
| --- | --- |
| [`contracts/contracts`](contracts/contracts) | `Afterdark.sol`, the order. `SignedPrice.sol`, the price. `test/` holds the test coins and pool |
| [`contracts/test`](contracts/test) | The contract tests |
| [`contracts/deployments`](contracts/deployments) | Every address, every test order, Chainlink's node list |
| [`web/src/site`](web/src/site), [`web/src/app`](web/src/app) | The website and the app |
| [`web/scripts`](web/scripts) | Deploy, test orders, the checker, `verify` |

Built for the BNB Privacy Hackathon, Zama track. [Apache 2.0](LICENSE).
