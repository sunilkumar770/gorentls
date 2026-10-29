#!/usr/bin/env python3
"""
EMPIRICAL ADVERSARIAL STRESS PROBE: hybrid_engine.py
Author: Challenger M4 Sec 1

Tests:
1. Verify get_nvidia_api_key fails closed with RuntimeError when NVIDIA_API_KEY is unset.
2. Verify get_nvidia_api_key returns the key when configured.
3. Verify subprocess execution in execute_dsh_step with command injection payloads fails or treats metacharacters as literals (no subshell execution).
4. Verify no live DGX API key exists in hybrid_engine.py.
"""

import os
import sys
import re
import subprocess
import shutil

def run_tests():
    print("=== Running Python Adversarial Stress Probe for hybrid_engine.py ===")

    # Test 1: Check source file for committed keys
    with open("hybrid_engine.py", "r", encoding="utf-8") as f:
        content = f.read()
    
    assert not re.search(r"nvapi-[A-Za-z0-9_-]{20,}", content), "FAIL: Hardcoded DGX API key pattern present in hybrid_engine.py!"
    print("✓ Test 1 Passed: Committed live NVIDIA DGX API key is completely absent from hybrid_engine.py")

    # Test 2: Import hybrid_engine and test fail-closed behavior on unset key
    orig_key = os.environ.get("NVIDIA_API_KEY")
    if "NVIDIA_API_KEY" in os.environ:
        del os.environ["NVIDIA_API_KEY"]
    
    from hybrid_engine import get_nvidia_api_key, HybridAVODSHEngine

    fail_closed_passed = False
    try:
        get_nvidia_api_key()
    except RuntimeError as e:
        if "[CRITICAL_SECURITY]" in str(e) and "NVIDIA_API_KEY" in str(e):
            fail_closed_passed = True
    assert fail_closed_passed, "FAIL: get_nvidia_api_key did not raise [CRITICAL_SECURITY] RuntimeError when key is unset!"
    print("✓ Test 2 Passed: get_nvidia_api_key strictly fails closed with RuntimeError when NVIDIA_API_KEY is missing")

    # Test 3: Key present behavior
    os.environ["NVIDIA_API_KEY"] = "mock_nvapi_test_key_12345678"
    assert get_nvidia_api_key() == "mock_nvapi_test_key_12345678", "FAIL: get_nvidia_api_key failed to return set key"
    print("✓ Test 3 Passed: get_nvidia_api_key returns configured key")

    # Clean up env
    if orig_key:
        os.environ["NVIDIA_API_KEY"] = orig_key
    elif "NVIDIA_API_KEY" in os.environ:
        del os.environ["NVIDIA_API_KEY"]

    # Test 4: Command injection defense via shell=False
    # When task_prompt begins with "python", hybrid_engine parses it with shlex.split and invokes subprocess.run(..., shell=False)
    engine = HybridAVODSHEngine(os.getcwd())
    
    # We pass an injection payload that would create a canary file if executed through a subshell
    canary_file = "canary_injected.txt"
    if os.path.exists(canary_file):
        os.remove(canary_file)

    injection_prompt = f'python -c "print(1)" & echo INJECTED > {canary_file}'
    try:
        success, output = engine.execute_dsh_step(injection_prompt)
    except Exception as e:
        print(f"Caught expected invocation behavior: {e}")
    
    # Check canary file: if shell=True was used, cmd.exe would evaluate '& echo INJECTED > canary_injected.txt'.
    # With shell=False, the '&' and file redirection are passed as literal arguments to python, never creating canary_injected.txt!
    assert not os.path.exists(canary_file), f"FAIL: Subshell command injection succeeded! Canary file {canary_file} was created!"
    print(f"✓ Test 4 Passed: Subshell injection attempt was neutralized; canary file was NOT created (shell=False verified)")

    # Also test semicolon injection
    canary_file_semi = "canary_semi.txt"
    if os.path.exists(canary_file_semi):
        os.remove(canary_file_semi)
    injection_prompt_semi = f'python -c "print(1)" ; echo INJECTED > {canary_file_semi}'
    try:
        success2, output2 = engine.execute_dsh_step(injection_prompt_semi)
    except Exception as e:
        print(f"Caught expected invocation behavior: {e}")
    assert not os.path.exists(canary_file_semi), f"FAIL: Semicolon injection succeeded! Canary file was created!"
    print(f"✓ Test 5 Passed: Semicolon injection attempt was neutralized; canary file was NOT created")

    print("\nALL PYTHON ADVERSARIAL STRESS PROBES PASSED (5/5)!")

if __name__ == "__main__":
    run_tests()
