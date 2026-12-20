// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";

/// @notice Test-only ERC-7984 token standing in for cUSDCMock. Anyone can mint; the minted amount is public.
contract ConfidentialTokenMock is ERC7984, ZamaBscConfig {
    constructor() ERC7984("Confidential USD Mock", "cUSDMock", "") {}

    function mint(address to, uint64 amount) external {
        _mint(to, FHE.asEuint64(amount));
    }
}
