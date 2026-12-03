// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";
import { DCPAnchor } from "../src/DCPAnchor.sol";

contract DCPAnchorTest is Test {
    DCPAnchor anchor;
    address owner = address(this);
    address submitter = address(0xBEEF);
    address outsider = address(0xDEAD);

    function setUp() public {
        anchor = new DCPAnchor();
        anchor.addSubmitter(submitter);
    }

    function test_owner_is_deployer() public {
        assertEq(anchor.owner(), owner);
    }

    function test_authorised_submitter_can_anchor() public {
        bytes32 h = keccak256("bundle-1");
        vm.prank(submitter);
        anchor.anchorBundle(h);
        (bool exists, uint256 ts, address who) = anchor.isAnchored(h);
        assertTrue(exists);
        assertEq(ts, block.timestamp);
        assertEq(who, submitter);
    }

    function test_outsider_cannot_anchor() public {
        bytes32 h = keccak256("bundle-2");
        vm.prank(outsider);
        vm.expectRevert();
        anchor.anchorBundle(h);
    }

    function test_batch_anchoring() public {
        bytes32 root = keccak256("merkle-root");
        vm.prank(submitter);
        anchor.anchorBatch(root, 42);
        (bool exists, uint256 ts, uint256 count, address who) = anchor.isBatchAnchored(root);
        assertTrue(exists);
        assertEq(count, 42);
        assertEq(ts, block.timestamp);
        assertEq(who, submitter);
    }

    function test_pause_blocks_anchoring() public {
        anchor.pause();
        bytes32 h = keccak256("bundle-3");
        vm.prank(submitter);
        vm.expectRevert();
        anchor.anchorBundle(h);
    }

    event OwnershipTransferStarted(address indexed owner, address indexed pendingOwner);
    event OwnerTransferred(address indexed oldOwner, address indexed newOwner);
    event SubmitterRemoved(address indexed submitter);

    function test_ownership_transfer_takes_two_steps_and_drops_the_old_owner_as_submitter() public {
        address newOwner = address(0xCAFE);
        vm.expectEmit(true, true, false, false);
        emit OwnershipTransferStarted(owner, newOwner);
        anchor.transferOwnership(newOwner);
        assertEq(anchor.owner(), owner, "nothing changes before acceptance");
        assertEq(anchor.pendingOwner(), newOwner);

        vm.prank(outsider);
        vm.expectRevert(bytes("DCPAnchor: caller is not pending owner"));
        anchor.acceptOwnership();

        vm.expectEmit(true, false, false, false);
        emit SubmitterRemoved(owner);
        vm.expectEmit(true, true, false, false);
        emit OwnerTransferred(owner, newOwner);
        vm.prank(newOwner);
        anchor.acceptOwnership();
        assertEq(anchor.owner(), newOwner);
        assertEq(anchor.pendingOwner(), address(0));
        assertFalse(anchor.authorizedSubmitters(owner));

        vm.expectRevert(bytes("DCPAnchor: unauthorized submitter"));
        anchor.anchorBundle(keccak256("bundle-4"));
        vm.expectRevert(bytes("DCPAnchor: caller is not owner"));
        anchor.pause();
    }

    function test_the_owner_cannot_name_itself() public {
        vm.expectRevert(bytes("DCPAnchor: already owner"));
        anchor.transferOwnership(owner);
    }

    function test_a_new_owner_that_was_a_submitter_stays_one() public {
        anchor.transferOwnership(submitter);
        vm.prank(submitter);
        anchor.acceptOwnership();
        assertTrue(anchor.authorizedSubmitters(submitter));
        assertFalse(anchor.authorizedSubmitters(owner));
    }

    function test_a_pending_transfer_can_be_cancelled() public {
        address newOwner = address(0xCAFE);
        anchor.transferOwnership(newOwner);
        anchor.transferOwnership(address(0));
        vm.prank(newOwner);
        vm.expectRevert(bytes("DCPAnchor: caller is not pending owner"));
        anchor.acceptOwnership();
        assertEq(anchor.owner(), owner);
    }
}
