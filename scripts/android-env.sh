#!/usr/bin/env bash
# Point Java, the Android SDK and Gradle at the project-local toolchain in .toolchain/
# so nothing is installed system-wide. Usage: source scripts/android-env.sh
# If you install Android Studio later, you can stop sourcing this file.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")/.." && pwd)"
export JAVA_HOME="$ROOT/.toolchain/jdk/Contents/Home"
export ANDROID_HOME="$ROOT/.toolchain/android-sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export ANDROID_USER_HOME="$ROOT/.toolchain/android-user-home"
export GRADLE_USER_HOME="$ROOT/.toolchain/gradle-home"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"
