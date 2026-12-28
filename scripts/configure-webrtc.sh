#!/usr/bin/env bash

set -e

set -v

export PATH=$DEPOT_TOOLS:${DEPOT_TOOLS}/python-bin:$PATH

# libwebrtc M98's build scripts import `pkg_resources` (build/mac_toolchain.py,
# which gn runs on every platform through should_use_hermetic_xcode.py). The
# python3 that runs them is the first one on the PATH above: depot_tools'
# bundled interpreter (python-bin/python3) once depot_tools has bootstrapped
# it, the system's otherwise. It is NOT necessarily the system's: on the CI
# runner the system python3 had pkg_resources and `gn gen` still died with
# "ModuleNotFoundError: No module named 'pkg_resources'". So the module is
# checked, and installed when missing, for THIS interpreter, here, where it is
# known. setuptools below 81, because later releases dropped the module. The
# first install is for an interpreter that owns its site-packages (the bundled
# one); the second for a distribution's python3, which refuses that.
echo "python3 for the build scripts: $(command -v python3) ($(python3 --version 2>&1)); depot_tools at $(git -C "$DEPOT_TOOLS" rev-parse --short HEAD 2>/dev/null)"
if ! python3 -c "import pkg_resources" 2>/dev/null; then
  python3 -m pip --version >/dev/null 2>&1 || python3 -m ensurepip
  python3 -m pip install --ignore-installed 'setuptools<81' \
    || python3 -m pip install --user --break-system-packages --ignore-installed 'setuptools<81'
  python3 -c "import pkg_resources"
fi

cd ${SOURCE_DIR}

case "$(uname -s)" in
  Linux*)
    if [ "$TARGET_ARCH" == "arm" ]; then
      vpython3 build/linux/sysroot_scripts/install-sysroot.py --arch=arm
    elif [ "$TARGET_ARCH" == "arm64" ]; then
      vpython3 build/linux/sysroot_scripts/install-sysroot.py --arch=arm64
    else
      vpython3 build/linux/sysroot_scripts/install-sysroot.py --arch=amd64
    fi
esac

# NOTE(mroberts): Running hooks generates this file, but running hooks also
# takes too long in CI; so do this manually.
(cd build/util && vpython3 lastchange.py -o LASTCHANGE)

# On ARM64 Linux, depot_tools bundles an x64-only gn binary at
# buildtools/linux64/gn. The gn.py wrapper tries this path before falling
# back to PATH, causing "Exec format error". Replace it with the native
# ARM64 gn if GN_ARM64_BIN is set (provided by CI workflow).
if [ -n "$GN_ARM64_BIN" ] && [ -f "$GN_ARM64_BIN" ]; then
  echo "Replacing x64 gn with ARM64 binary from $GN_ARM64_BIN"
  chmod u+w buildtools/linux64/gn
  cp "$GN_ARM64_BIN" buildtools/linux64/gn
  chmod +x buildtools/linux64/gn
fi

gn gen ${BINARY_DIR} "--args=${GN_GEN_ARGS}"
