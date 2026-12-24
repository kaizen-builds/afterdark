// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

interface IChainlinkFeed {
    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80);
}

interface IChecks {
    function check(uint256[] calldata ids) external;
}

/// @title SignedPrice
/// @notice Chainlink's main-network price, on testnet. Chainlink posts to its
///         testnet feeds rarely, but to its main BNB Chain feeds about once a
///         minute, and its nodes sign every price. Anyone can bring the latest
///         signed price here. The signatures are checked, so nobody can bring
///         a price Chainlink did not agree on.
///
/// @dev The check is the one Chainlink's own OCR2 aggregator does: `needed`
///      different known nodes signed this exact report for this exact feed.
///      The config digest names the network, the feed and the node set, so a
///      report for another feed never fits.
///
///      The node set is fixed at deployment and there is no owner. If Chainlink
///      changes its nodes, new reports stop fitting and `backup`, Chainlink's
///      own testnet feed, takes over by being the newer of the two.
contract SignedPrice {
    struct Signed {
        bytes32[3] context; // config digest, epoch and round, extra hash
        bytes report; // time, observers, sorted prices, a fee rate we ignore
        bytes32[] rs;
        bytes32[] ss;
        bytes32 vs;
    }

    IChainlinkFeed public immutable backup;
    bytes32 public immutable digest;
    uint256 public immutable needed;
    mapping(address node => uint256) private _bit; // one bit for each known node

    int192 public price;
    uint32 public at; // when Chainlink's nodes agreed on it

    event Posted(int192 price, uint32 at);

    error WrongFeed(bytes32 digest);
    error WrongSignatures();

    constructor(IChainlinkFeed backup_, bytes32 digest_, uint256 needed_, address[] memory nodes) {
        // More than a third of the nodes have to sign, so one honest node always did.
        if (needed_ * 3 <= nodes.length || nodes.length > 32) revert WrongSignatures();
        backup = backup_;
        digest = digest_;
        needed = needed_;
        for (uint256 i; i < nodes.length; ++i) {
            if (nodes[i] == address(0) || _bit[nodes[i]] != 0) revert WrongSignatures();
            _bit[nodes[i]] = 1 << i;
        }
    }

    /// @notice Bring a signed price. One that is not newer changes nothing.
    function post(Signed calldata s) public {
        if (s.context[0] != digest) revert WrongFeed(s.context[0]);
        if (s.rs.length != needed || s.ss.length != needed) revert WrongSignatures();
        bytes32 h = keccak256(abi.encodePacked(keccak256(s.report), s.context));
        uint256 seen;
        for (uint256 i; i < needed; ++i) {
            uint256 bit = _bit[ecrecover(h, uint8(s.vs[i]) + 27, s.rs[i], s.ss[i])];
            if (bit == 0 || seen & bit != 0) revert WrongSignatures();
            seen |= bit;
        }
        (uint32 time,, int192[] memory prices,) = abi.decode(s.report, (uint32, bytes32, int192[], int192));
        if (time <= at) return;
        at = time;
        price = prices[prices.length / 2];
        emit Posted(price, time);
    }

    /// @notice Bring a signed price and check orders against it, in one step.
    function postAndCheck(Signed calldata s, IChecks app, uint256[] calldata ids) external {
        post(s);
        app.check(ids);
    }

    /// @notice The newer of the two Chainlink prices. The time is also the
    ///         round number, so a newer price always has a higher one.
    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        (, int256 p,, uint256 t,) = backup.latestRoundData();
        if (at >= t) (p, t) = (price, at);
        return (uint80(t), p, t, t, uint80(t));
    }
}
