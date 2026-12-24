// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev Local tests only: stand-ins for Zama's USDCMock, Chainlink and PancakeSwap.
contract MockUSD is ERC20("USD Coin (Mock)", "USDCMock") {
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract MockFeed {
    int256 public price;
    uint256 public at;
    uint80 public round;

    function set(int256 p, uint256 at_) external {
        price = p;
        at = at_;
        ++round;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (round, price, at, at, round);
    }
}

contract MockRouter {
    uint256 public price; // dollars per coin, 8 decimals

    function set(uint256 p) external {
        price = p;
    }

    function swapExactTokensForTokens(uint256 amountIn, uint256 min, address[] calldata path, address to, uint256)
        external
        returns (uint256[] memory out)
    {
        out = new uint256[](2);
        out[0] = amountIn;
        out[1] = (amountIn * price) / 1e20;
        require(out[1] >= min, "INSUFFICIENT_OUTPUT_AMOUNT");
        ERC20(path[0]).transferFrom(msg.sender, address(this), amountIn);
        MockUSD(path[1]).mint(to, out[1]);
    }
}

contract MockPair {
    address public token0;
    address public token1;
    uint112 private _r0;
    uint112 private _r1;

    constructor(address a, address b) {
        (token0, token1) = (a, b);
    }

    function sync() external {
        _r0 = uint112(ERC20(token0).balanceOf(address(this)));
        _r1 = uint112(ERC20(token1).balanceOf(address(this)));
    }

    function getReserves() external view returns (uint112, uint112, uint32) {
        return (_r0, _r1, 0);
    }
}
