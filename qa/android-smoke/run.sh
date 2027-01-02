#!/bin/bash
# android-emulator-runner runs each script line in its own shell, so the
# install, both driver modes, and logcat stay in this one file.
set -euo pipefail
mkdir -p "$SMOKE_OUT/screenshots"
adb install -r -d android/app/build/outputs/apk/debug/app-debug.apk
adb shell pm clear com.yuvalpinchuk.ninelock || true
set +e
node qa/android-smoke/drive.cjs first
first_status=$?
node qa/android-smoke/drive.cjs relaunch
relaunch_status=$?
set -e
adb logcat -d > "$SMOKE_OUT/logcat.txt" || true
if [ "$first_status" -ne 0 ]; then
  exit "$first_status"
fi
exit "$relaunch_status"
