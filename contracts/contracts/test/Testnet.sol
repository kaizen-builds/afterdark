// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Afterdark, IPriceFeed} from "../Afterdark.sol";
import {ShieldedToken} from "../ShieldedToken.sol";

/// @notice Play money for testnet. Anyone can mint it. It is not the real coin.
contract TestCoin is ERC20 {
    uint256 public constant MAX_MINT = 1_000_000e18;

    constructor(string memory name_, string memory symbol_) ERC20(name_, symbol_) {}

    function mint(address to, uint256 amount) external {
        require(amount <= MAX_MINT, "too much");
        _mint(to, amount);
    }
}

interface IMintable {
    function mint(address to, uint256 amount) external;
}

interface IPair {
    function token0() external view returns (address);
    function getReserves() external view returns (uint112, uint112, uint32);
    function sync() external;
}

/// @title TestMarket
/// @notice Testnet only. On a real network, traders keep a pool in line with the
///         world price. Nobody trades this test pool, so this contract does
///         their job: it adds freshly minted play money until the pool matches
///         the Chainlink price. Anyone can call it.
contract TestMarket {
    uint256 public constant MAX_USD_MINT = 1_000_000e6;

    IPair public immutable pair;
    TestCoin public immutable coin; // 18 decimals
    IMintable public immutable usd; // 6 decimals
    ShieldedToken public immutable shielded;
    IPriceFeed public immutable feed; // 8 decimals
    bool private immutable _coinFirst;

    constructor(IPair pair_, ShieldedToken shielded_, IMintable usd_, IPriceFeed feed_) {
        pair = pair_;
        shielded = shielded_;
        coin = TestCoin(shielded_.underlying());
        usd = usd_;
        feed = feed_;
        _coinFirst = pair_.token0() == address(coin);
        coin.approve(address(shielded_), type(uint256).max);
    }

    /// @notice Free shielded test coins in one transaction.
    function faucet(uint256 amount) external {
        coin.mint(address(this), amount);
        shielded.wrap(msg.sender, amount);
    }

    function align() public {
        (, int256 p,,,) = feed.latestRoundData();
        uint256 price = uint256(p);
        (uint112 r0, uint112 r1,) = pair.getReserves();
        (uint256 c, uint256 u) = _coinFirst ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        uint256 fair = (c * price) / 1e20; // 18 + 8 - 6 decimals
        if (u < fair) {
            for (uint256 left = fair - u; left > 0;) {
                uint256 x = left > MAX_USD_MINT ? MAX_USD_MINT : left;
                usd.mint(address(pair), x);
                left -= x;
            }
        } else {
            // Rounding can put the target just under c when the pool is already lined up.
            uint256 target = (u * 1e20) / price;
            if (target > c) coin.mint(address(pair), target - c);
        }
        pair.sync();
    }

    /// @notice Line up the pool and resolve in one transaction.
    function alignAndResolve(Afterdark app, uint256 id, uint64 answer, bytes calldata proof) external {
        align();
        app.resolve(id, answer, proof);
    }

    function alignAndSell(Afterdark app, uint256 id) external {
        align();
        app.sell(id);
    }
}
