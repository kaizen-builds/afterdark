// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Afterdark, IPriceFeed} from "../Afterdark.sol";

/// @notice Play money for testnet. Anyone can mint it. It is not Bitcoin.
contract TestBTC is ERC20("Test Bitcoin", "tBTC") {
    uint256 public constant MAX_MINT = 1_000e8;

    function decimals() public pure override returns (uint8) {
        return 8;
    }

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
    IPair public immutable pair;
    IMintable public immutable btc; // 8 decimals
    IMintable public immutable usd; // 6 decimals
    IPriceFeed public immutable feed; // 8 decimals
    bool private immutable _btcFirst;

    constructor(IPair pair_, IMintable btc_, IMintable usd_, IPriceFeed feed_) {
        pair = pair_;
        btc = btc_;
        usd = usd_;
        feed = feed_;
        _btcFirst = pair_.token0() == address(btc_);
    }

    function align() public {
        (, int256 p,,,) = feed.latestRoundData();
        uint256 price = uint256(p);
        (uint112 r0, uint112 r1,) = pair.getReserves();
        (uint256 b, uint256 u) = _btcFirst ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        uint256 fair = (b * price) / 1e10; // 8 + 8 - 6 decimals
        if (u < fair) _mint(usd, fair - u, 1_000_000e6);
        else _mint(btc, (u * 1e10) / price - b, 1_000e8);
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

    function _mint(IMintable token, uint256 left, uint256 most) private {
        while (left > 0) {
            uint256 x = left > most ? most : left;
            token.mint(address(pair), x);
            left -= x;
        }
    }
}
