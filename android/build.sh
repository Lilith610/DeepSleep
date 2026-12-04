#!/bin/sh
GR=/root/.dsh/android-toolchain/gradle-user-home/wrapper/dists/gradle-8.7-bin/bhs2wmbdwecv87pi65oeuq5iu/gradle-8.7
export LANG=C.UTF-8 LC_ALL=C.UTF-8
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-arm64
export ANDROID_HOME=/root/.dsh/android-toolchain/android-sdk
export GRADLE_USER_HOME=/root/.dsh/android-toolchain/gradle-user-home
exec /usr/lib/jvm/java-17-openjdk-arm64/bin/java -Xmx1200m -Dfile.encoding=UTF-8 -Dsun.jnu.encoding=UTF-8 \
  -Dorg.gradle.appname=gradle -classpath "$GR/lib/*" org.gradle.launcher.GradleMain "$@"
