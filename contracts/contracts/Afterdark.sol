// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC20} from "@openzeppelin/contracts/interfaces/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ERC7984ERC20Wrapper} from "@openzeppelin/confidential-contracts/token/ERC7984/extensions/ERC7984ERC20Wrapper.sol";

interface IPriceFeed {
    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80);
}

interface ISwapRouter {
    function swapExactTokensForTokens(uint256, uint256, address[] calldata, address, uint256)
        external
        returns (uint256[] memory);
}

/// @title Afterdark
/// @notice A stop-loss and a take-profit in one order, both hidden. The two
///         prices and the size are encrypted before they leave the browser, and
///         they stay encrypted while the order waits.
///
///         1. place    the owner locks shielded coins behind two hidden prices
///         2. check    anyone compares them with the public price, blind
///         3. resolve  anyone returns Zama's signed answer: "not yet", or the size
///         4. the coins are sold and the owner gets shielded dollars
///
/// @dev How one answer is enough. A check asks the shielded token to unwrap
///      "all of it if either price was hit, else 0". The number Zama opens is
///      therefore 0 for "not yet", or the size of an order that fired. The
///      two prices are never opened, not even after the order fires.
///
///      An owner who wants only one side sends a value that never fires for the
///      other: 0 for the stop-loss, the largest uint64 for the take-profit. It
///      is encrypted like any other, so nobody can tell it is unused.
///
///      There is no owner, no pause and no upgrade. Every step after `place`
///      is open to anyone, so no operator can hold an order back.
///
///      `place` is called directly rather than through a token callback on
///      purpose. In a callback the encrypted inputs would be bound to the token
///      and not to the user, so anyone could copy a stranger's encrypted
///      prices into their own order and be allowed to read it.
contract Afterdark is ZamaBscConfig, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum State {
        None,
        Waiting,
        Checking,
        Unsold, // it fired, but the market refused the sale. Anyone can retry.
        Sold,
        Closed // taken back by its owner
    }

    struct Order {
        address owner;
        State state;
        uint80 roundId; // the price round it was last checked against
        uint64 price; // that price, 8 decimals
        uint64 size; // 0 until it fires, then public
        uint256 proceeds; // dollars received, in the dollar's own units
        euint64 amount;
        euint64 low; // stop-loss: fire at or below. 0 means not used.
        euint64 high; // take-profit: fire at or above. max means not used.
        bytes32 request; // the open unwrap request of the current check
    }

    uint256 public constant MAX_SLIPPAGE_BPS = 300;

    ERC7984ERC20Wrapper public immutable coin; // shielded coin, what is sold
    ERC7984ERC20Wrapper public immutable dollar; // shielded dollar, what comes back
    IPriceFeed public immutable feed; // coin price in dollars, 8 decimals
    ISwapRouter public immutable router;
    uint256 public immutable maxPriceAge;

    uint256 public count;
    mapping(uint256 id => Order) private _orders;
    mapping(address owner => uint256[]) private _ordersOf;

    event Placed(uint256 indexed id, address indexed owner);
    event Checked(uint256 indexed id, uint80 roundId, uint64 price, bytes32 request);
    event NotYet(uint256 indexed id);
    event Fired(uint256 indexed id, uint64 size, uint64 price);
    event SaleRefused(uint256 indexed id);
    event Sold(uint256 indexed id, uint256 proceeds);
    event Closed(uint256 indexed id);

    error BadDecimals();
    error BadPrice();
    error StalePrice(uint256 updatedAt);
    error AlreadyChecked(uint256 id, uint80 roundId);
    error WrongState(uint256 id);
    error NotOwner();

    constructor(
        ERC7984ERC20Wrapper coin_,
        ERC7984ERC20Wrapper dollar_,
        IPriceFeed feed_,
        ISwapRouter router_,
        uint256 maxPriceAge_
    ) {
        if (coin_.decimals() != 6 || dollar_.decimals() != 6) revert BadDecimals();
        coin = coin_;
        dollar = dollar_;
        feed = feed_;
        router = router_;
        maxPriceAge = maxPriceAge_;
        IERC20(coin_.underlying()).forceApprove(address(router_), type(uint256).max);
        IERC20(coin_.underlying()).forceApprove(address(coin_), type(uint256).max);
        IERC20(dollar_.underlying()).forceApprove(address(dollar_), type(uint256).max);
    }

    // ---------------------------------------------------------------- owner

    /// @notice Lock shielded coins behind two hidden prices. Needs
    ///         `coin.setOperator(afterdark, until)` first. If the caller has less
    ///         than `amount`, the order locks 0 and never fires; only the owner
    ///         can see that.
    function place(externalEuint64 amount, externalEuint64 low, externalEuint64 high, bytes calldata proof)
        external
        nonReentrant
        returns (uint256 id)
    {
        id = count++;
        Order storage o = _orders[id];
        o.owner = msg.sender;
        o.state = State.Waiting;

        euint64 asked = FHE.fromExternal(amount, proof);
        FHE.allowTransient(asked, address(coin));
        o.amount = coin.confidentialTransferFrom(msg.sender, address(this), asked);
        o.low = FHE.fromExternal(low, proof);
        o.high = FHE.fromExternal(high, proof);

        FHE.allowThis(o.amount);
        FHE.allowThis(o.low);
        FHE.allowThis(o.high);
        FHE.allow(o.amount, msg.sender);
        FHE.allow(o.low, msg.sender);
        FHE.allow(o.high, msg.sender);

        _ordersOf[msg.sender].push(id);
        emit Placed(id, msg.sender);
    }

    /// @notice Take the coins back, still shielded. During a check, resolve it
    ///         first: the answer may be that the order has fired.
    function close(uint256 id) external nonReentrant {
        Order storage o = _orders[id];
        if (o.owner != msg.sender) revert NotOwner();
        if (o.state == State.Waiting) {
            o.state = State.Closed;
            FHE.allowTransient(o.amount, address(coin));
            coin.confidentialTransfer(msg.sender, o.amount);
        } else if (o.state == State.Unsold) {
            o.state = State.Closed;
            coin.wrap(msg.sender, uint256(o.size) * coin.rate());
        } else {
            revert WrongState(id);
        }
        emit Closed(id);
    }

    // --------------------------------------------------------------- anyone

    /// @notice Compare hidden prices with the public price. The price comes
    ///         from the feed, never from the caller. Each order is checked at
    ///         most once per price round.
    function check(uint256[] calldata ids) external nonReentrant {
        (uint80 roundId, uint64 price) = _price();
        euint64 zero = FHE.asEuint64(0);
        for (uint256 i; i < ids.length; ++i) {
            Order storage o = _orders[ids[i]];
            if (o.state != State.Waiting) revert WrongState(ids[i]);
            if (o.roundId == roundId) revert AlreadyChecked(ids[i], roundId);
            ebool hit = FHE.or(FHE.ge(o.low, price), FHE.le(o.high, price));
            euint64 answer = FHE.select(hit, o.amount, zero);
            FHE.allowTransient(answer, address(coin));
            o.state = State.Checking;
            o.roundId = roundId;
            o.price = price;
            o.request = coin.unwrap(address(this), address(this), answer);
            emit Checked(ids[i], roundId, price, o.request);
        }
    }

    /// @notice Bring back one signed answer. 0 puts the order back to waiting.
    ///         Anything else is the size of an order that fired, and it is sold.
    function resolve(uint256 id, uint64 answer, bytes calldata proof) external nonReentrant {
        Order storage o = _orders[id];
        if (o.state != State.Checking) revert WrongState(id);
        bytes32 request = o.request;
        if (coin.unwrapRequester(request) != address(0)) {
            coin.finalizeUnwrap(request, answer, proof);
        } else {
            // Someone finished the unwrap directly on the token. The coins are
            // already here, so only the answer has to be proven.
            _verify(_one(request), abi.encode(answer), proof);
        }
        if (answer == 0) {
            o.state = State.Waiting;
            emit NotYet(id);
            return;
        }
        o.size = answer;
        o.state = State.Unsold;
        emit Fired(id, answer, o.price);
        _sell(id, o);
    }

    /// @notice Bring back many "not yet" answers under one signature.
    function resolveNotYet(uint256[] calldata ids, bytes calldata proof) external nonReentrant {
        bytes32[] memory requests = new bytes32[](ids.length);
        for (uint256 i; i < ids.length; ++i) {
            Order storage o = _orders[ids[i]];
            if (o.state != State.Checking) revert WrongState(ids[i]);
            requests[i] = o.request;
            o.state = State.Waiting;
            emit NotYet(ids[i]);
        }
        _verify(requests, new bytes(ids.length * 32), proof);
    }

    /// @notice Retry a sale the market refused.
    function sell(uint256 id) external nonReentrant {
        Order storage o = _orders[id];
        if (o.state != State.Unsold) revert WrongState(id);
        _sell(id, o);
    }

    // ---------------------------------------------------------------- views

    function order(uint256 id) external view returns (Order memory) {
        return _orders[id];
    }

    function ordersOf(address owner) external view returns (uint256[] memory) {
        return _ordersOf[owner];
    }

    // ------------------------------------------------------------- internal

    /// @dev The floor uses the price now, not the price at the check: in a fast
    ///      market a stop has to follow the price down, or it never sells.
    function _sell(uint256 id, Order storage o) private {
        (, uint64 price,, bool ok) = _readPrice();
        if (!ok) {
            // A silent feed must not trap the coins: the order stays Unsold,
            // and its owner can take them back.
            emit SaleRefused(id);
            return;
        }
        uint256 fair = (uint256(o.size) * price * dollar.rate()) / 1e8;
        uint256 floor = (fair * (10_000 - MAX_SLIPPAGE_BPS)) / 10_000;
        address[] memory path = new address[](2);
        path[0] = coin.underlying();
        path[1] = dollar.underlying();
        try router.swapExactTokensForTokens(
            uint256(o.size) * coin.rate(), floor, path, address(this), block.timestamp
        ) returns (uint256[] memory out) {
            uint256 got = out[out.length - 1];
            o.state = State.Sold;
            o.proceeds = got;
            dollar.wrap(o.owner, got);
            emit Sold(id, got);
        } catch {
            emit SaleRefused(id);
        }
    }

    function _price() private view returns (uint80 roundId, uint64 price) {
        uint256 at;
        bool ok;
        (roundId, price, at, ok) = _readPrice();
        if (price == 0) revert BadPrice();
        if (!ok) revert StalePrice(at);
    }

    function _readPrice() private view returns (uint80 roundId, uint64 price, uint256 at, bool ok) {
        int256 p;
        (roundId, p,, at,) = feed.latestRoundData();
        // Strictly under max, because max is the take-profit that never fires.
        if (p > 0 && p < int256(uint256(type(uint64).max))) price = uint64(uint256(p));
        ok = price != 0 && at + maxPriceAge >= block.timestamp;
    }

    function _verify(bytes32[] memory handles, bytes memory cleartexts, bytes calldata proof) private {
        FHE.checkSignatures(handles, cleartexts, proof);
    }

    function _one(bytes32 x) private pure returns (bytes32[] memory a) {
        a = new bytes32[](1);
        a[0] = x;
    }
}
